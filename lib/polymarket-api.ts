/* ═══════════════════════════════════════════════════════════════
   Polymarket API Service
   All calls go through Next.js API routes → proxied to Polymarket
   to avoid CORS & rate-limiting on the client.
   ═══════════════════════════════════════════════════════════════ */

import type {
    PricePoint,
    MultiPriceResponse,
    Orderbook,
    TopHoldersResponse,
} from "@/types";

// Direct Polymarket API endpoints (no proxy needed)
const CLOB_API = "https://clob.polymarket.com"
const DATA_API = "https://data-api.polymarket.com"

// ── Helper: safe JSON fetch with timeout ───────────────────────
async function fetchJSON<T>(url: string, init?: RequestInit, timeoutMs: number = 15_000): Promise<T> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);

    const headers: Record<string, string> = {};
    if (init?.body !== undefined) {
        headers["Content-Type"] = "application/json";
    }

    try {
        const res = await fetch(url, {
            ...init,
            signal: controller.signal,
            headers: {
                ...headers,
                ...init?.headers,
            },
        });
        if (!res.ok) {
            throw new Error(`API ${res.status}: ${res.statusText}`);
        }
        return res.json() as Promise<T>;
    } finally {
        clearTimeout(timeout);
    }
}

// ── Price History (Data API v2) ────────────────────────────────
interface V2PriceHistoryRow {
    timestamp: number;
    price: string | number;
    resolution_seconds?: number;
}

interface V2PriceHistoryPage {
    data: V2PriceHistoryRow[] | null;
    pagination?: {
        next_cursor?: string | null;
        has_more?: boolean;
    };
}

const VALID_PRICE_INTERVALS = new Set(["1h", "6h", "1d", "1w", "1m", "max", "all"]);
const MAX_PRICE_HISTORY_PAGES = 5;

export async function fetchPriceHistory(
    tokenId: string,
    interval: string = "1d"
): Promise<PricePoint[]> {
    const normalizedInterval = VALID_PRICE_INTERVALS.has(interval) ? interval : "1d";
    const points: PricePoint[] = [];
    let cursor: string | null | undefined = null;

    for (let page = 0; page < MAX_PRICE_HISTORY_PAGES; page++) {
        const params = new URLSearchParams({
            token_id: tokenId,
            interval: normalizedInterval,
        });
        if (cursor) {
            params.set("cursor", cursor);
        }

        const res = await fetchJSON<V2PriceHistoryPage>(
            `${DATA_API}/v2/prices-history?${params.toString()}`
        );

        const rows = Array.isArray(res.data) ? res.data : [];
        for (const row of rows) {
            const ts = Number(row.timestamp);
            const price = typeof row.price === "number" ? row.price : Number(row.price);
            if (!Number.isFinite(ts) || !Number.isFinite(price)) continue;
            const seconds = ts > 1e12 ? Math.floor(ts / 1000) : Math.floor(ts);
            points.push({ t: seconds, p: price });
        }

        cursor = res.pagination?.next_cursor ?? null;
        if (!cursor || !res.pagination?.has_more) break;
    }

    return points;
}

// ── Batch Orderbooks ─────────────────────────────────────────────
export async function fetchOrderbooks(tokenIds: string[]): Promise<Orderbook[]> {
    const requestBody = tokenIds.map(tokenId => ({ token_id: tokenId }));
    return fetchJSON<Orderbook[]>(`${CLOB_API}/books`, {
        method: "POST",
        body: JSON.stringify(requestBody),
    });
}

// Event descriptions now come from events-v2 subtitle field

// ── Top Holders ──────────────────────────────────────────────────
export async function fetchTopHolders(
    conditionIds: string[],
    limit: number = 20
): Promise<TopHoldersResponse> {
    const marketParam = conditionIds.join(',');
    return fetchJSON<TopHoldersResponse>(`${DATA_API}/holders?market=${marketParam}&limit=${limit}`);
}

// ── Batch fetch token IDs for multiple outcomes ────────────────
export interface TokenIdMapping {
    marketId: string;
    conditionId: string;     // For holders API (0x-prefixed 64-hex)
    clobTokenId: string;     // YES token for prices/orderbooks (0x-prefixed ERC1155)
    clobTokenIdNo?: string;  // NO token for orderbook display (0x-prefixed ERC1155)
    outcomeIndex: number;
    negRisk?: boolean;
}

// ── Gamma API endpoint ──────────────────────
const GAMMA_API = "https://gamma-api.polymarket.com"

// ── Helper: parse JSON string arrays from Gamma API ────────────
function safeParseJsonArray(str: string | undefined | null): string[] {
    if (!str) return [];
    try {
        const parsed = JSON.parse(str);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

export async function fetchTokenIdsForOutcomes(
    outcomes: Array<{ id?: string; marketId?: string }>
): Promise<TokenIdMapping[]> {
    // Create promises for all outcomes (parallel execution)
    const promises = outcomes.map(async (outcome, i) => {
        const marketId = outcome.id || outcome.marketId;

        if (!marketId) {
            throw new Error(`Outcome ${i} has no marketId`);
        }

        try {
            // Call Gamma API through proxy to get the real conditionId and clobTokenIds
            // Use shorter timeout (8s) since we're running in parallel
            const marketData = await fetchJSON<{
                conditionId: string;
                clobTokenIds: string[]; // JSON string array like '["0x...", "0x..."]'
            }>(`${GAMMA_API}/markets/${encodeURIComponent(marketId)}`, undefined, 8000);

            const clobTokenIds = safeParseJsonArray(marketData.clobTokenIds.join(','));
            return {
                marketId,
                conditionId: marketData.conditionId,
                clobTokenId: clobTokenIds[0] || '', // YES token (index 0)
                clobTokenIdNo: clobTokenIds[1] || '', // NO token (index 1)
                outcomeIndex: i,
                negRisk: false, // Default to false; can be updated if negRisk info is available in events-v2
            };
        } catch (error) {
            console.warn(`Failed to fetch token IDs for market ${marketId}:`, error);
            // Fallback: use empty conditionId so downstream consumers skip this entry
            return {
                marketId,
                conditionId: '', // Empty fallback - prevents bad IDs from reaching holders API
                clobTokenId: '', // Empty fallback
                outcomeIndex: i,
                negRisk: false,
            };
        }
    });

    // Wait for all promises to settle (parallel execution)
    const results = await Promise.allSettled(promises);

    // Process results in order (maintaining outcomeIndex order)
    return results.map((result, i) => {
        if (result.status === 'fulfilled') {
            return result.value;
        } else {
            console.warn(`Promise ${i} rejected:`, result.reason);
            // Return fallback for rejected promises
            return {
                marketId: outcomes[i].id || outcomes[i].marketId || '',
                conditionId: '',
                clobTokenId: '',
                outcomeIndex: i,
                negRisk: false,
                clobTokenIdNo: '',
            };
        }
    });
}