/* ═══════════════════════════════════════════════════════════════
   TanStack Query Hooks
   Centralized data-fetching hooks with interval-aware freshness,
   per-token caching, and background refetch.
   ═══════════════════════════════════════════════════════════════ */

import { useMemo } from "react";
import { useQuery, useQueries } from "@tanstack/react-query";
import {
    fetchPriceHistory,
    fetchOrderbooks,
    fetchTopHolders,
    type TokenIdMapping,
} from "./polymarket-api";
import { parseClobTokenIds } from "./market-outcomes";
import type { PricePoint, Orderbook, Outcome, TopHoldersResponse } from "@/types";

// ── Interval-Aware Freshness (staleTime) ────────────────────────
export const INTERVAL_STALE_TIME_MS: Record<string, number> = {
    "1h": 60_000,       // 1 min
    "6h": 60_000,       // 1 min
    "1d": 5 * 60_000,   // 5 min
    "1w": 5 * 60_000,   // 5 min
    "1m": 15 * 60_000,  // 15 min
    "max": 15 * 60_000, // 15 min
};

// ── Token ID Resolution for Outcomes ──────────────────────────
export function useMarketTokenIds(outcomes: Outcome[]) {
    return useQuery<TokenIdMapping[]>({
        queryKey: ["tokenIds", outcomes.map((o) => o.id ?? o.clobTokenIds).join(",")],
        queryFn: async () => {
            return outcomes.map((outcome, i) => {
                const [yesId, noId] = parseClobTokenIds(outcome.clobTokenIds);
                return {
                    marketId: outcome.id || "",
                    conditionId: "",
                    clobTokenId: yesId,
                    clobTokenIdNo: noId,
                    outcomeIndex: i,
                };
            });
        },
        staleTime: Infinity,
        enabled: outcomes.length > 0,
    });
}

// ── Single Price History (Data API v2) ────────────────────────
export function usePriceHistory(tokenId: string, interval: string = "1d") {
    const staleTime = INTERVAL_STALE_TIME_MS[interval] ?? 5 * 60_000;
    return useQuery<PricePoint[]>({
        queryKey: ["priceHistory", tokenId, interval],
        queryFn: () => fetchPriceHistory(tokenId, interval),
        staleTime,
        enabled: Boolean(tokenId),
        refetchOnWindowFocus: false,
    });
}

// ── Visible Outcomes Per-Token Price Histories ────────────────
export function useVisiblePriceHistories(
    tokenIds: string[],
    interval: string = "1d"
) {
    const uniqueTokenIds = useMemo(
        () => Array.from(new Set(tokenIds.filter(Boolean))),
        [tokenIds],
    );
    const staleTime = INTERVAL_STALE_TIME_MS[interval] ?? 5 * 60_000;

    const queries = useQueries({
        queries: uniqueTokenIds.map((tokenId) => ({
            queryKey: ["priceHistory", tokenId, interval] as const,
            queryFn: () => fetchPriceHistory(tokenId, interval),
            staleTime,
            enabled: Boolean(tokenId),
            refetchOnWindowFocus: false,
        })),
    });

    const historyByToken = useMemo(() => {
        const map: Record<string, PricePoint[]> = {};
        uniqueTokenIds.forEach((tokenId, i) => {
            const data = queries[i]?.data;
            if (data) {
                map[tokenId] = data;
            }
        });
        return map;
    }, [uniqueTokenIds, queries]);

    const fetchingTokenIds = useMemo(() => {
        const set = new Set<string>();
        uniqueTokenIds.forEach((tokenId, i) => {
            if (queries[i]?.isFetching) {
                set.add(tokenId);
            }
        });
        return set;
    }, [uniqueTokenIds, queries]);

    const isLoadingAny = queries.some((q) => q.isPending);
    const isFetchingAny = queries.some((q) => q.isFetching);

    return {
        historyByToken,
        fetchingTokenIds,
        isLoadingAny,
        isFetchingAny,
    };
}

// ── Batch Orderbooks ────────────────────────────────────────────
export function useOrderbooks(tokenIds: string[]) {
    return useQuery<Orderbook[]>({
        queryKey: ["batchOrderbooks", [...tokenIds].sort().join(",")],
        queryFn: () => fetchOrderbooks(tokenIds),
        staleTime: 10_000, // 10s — orderbooks move fast
        enabled: tokenIds.length > 0,
        refetchInterval: 10_000,
    });
}

// ── Top Holders ─────────────────────────────────────────────────
export function useTopHolders(conditionIds: string[], limit: number = 20) {
    return useQuery<TopHoldersResponse>({
        queryKey: ["topHolders", [...conditionIds].sort().join(","), limit],
        queryFn: () => fetchTopHolders(conditionIds, limit),
        staleTime: 5 * 60 * 1000, // 5 minutes
        enabled: conditionIds.length > 0,
    });
}
