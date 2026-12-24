import { Category } from "@/types/dashboard"
import { CleanEvent, Outcome, LayoutType } from "@/types"
import type { FilterOptions } from "./store"
import { apiFetch } from "./api-client"

/**
 * Fetch top navigation categories
 */
export async function fetchCats(): Promise<Category[]> {
    return apiFetch<Category[]>("/top-nav")
}

// Market details are now available from events-v2 response, no need for separate API calls

/**
 * API response item shape from /events-v2 (matches orion2.0 V2Event)
 */
export interface EventResponse {
    endDate: string;
    startTime: string;
    liquidityClob: number;
    liquidity: number;
    id: string;
    title: string;
    subtitle?: string;
    image?: string;
    originalImage?: string;
    totalVolume: number;
    displayType: 'binary' | 'group' | 'sports' | 'sports_group';
    isLive: boolean;
    statusBadge: string;
    negRisk?: boolean;
    stats: {
        volumeUSD: string;
        spreadBP: number;
        isWhaleAction: boolean;
    };
    outcomes: Array<{
        marketId: string;
        label: string;
        probability: number;
        price?: number;
        bestBid?: number;
        bestAsk?: number;
        liquidity?: number;
        volume24hr?: number;
        status: string;
        color: string;
        image: string;
        sportsMarketType?: string;
        clobTokenIds: string;
    }>;
    displayData?: {
        type: string;
        participants: Array<{
            name: string;
            imageUrl: string;
            color?: string;
            role: 'home' | 'away' | 'player_1' | 'player_2';
        }>;
        compositeImage?: string;
    };
}

/** Keyset-paginated response envelope from GET /api/events-v2 */
export interface EventsV2Response {
    events: EventResponse[];
    next_cursor?: string;
}

export interface FetchEventsResult {
    events: CleanEvent[];
    nextCursor?: string;
    hasMore: boolean;
}

export interface FetchEventsOptions {
    afterCursor?: string;
    limit?: number;
}

function mapEventResponse(event: EventResponse): CleanEvent {
    let layout: LayoutType;
    if (event.displayType === 'sports') {
        layout = 'SPORTS';
    } else if (event.displayType === 'sports_group') {
        layout = 'SPORTS_GROUP';
    } else if (event.displayType === 'binary') {
        layout = 'BINARY';
    } else {
        layout = 'POLL'; // 'group' maps to POLL
    }

    const outcomes: Outcome[] | undefined = event.outcomes?.length
        ? event.outcomes.map((o) => ({
            id: o.marketId,
            label: o.label,
            price: o.probability,
            image: o.image || undefined,
            color: o.color || undefined,
            sportsMarketType: o.sportsMarketType,
            status: o.status,
            isWinner: undefined,
            clobTokenIds: o.clobTokenIds,
        }))
        : undefined;

    const participants = event.displayData?.participants?.map(p => ({
        name: p.name,
        imageUrl: p.imageUrl,
        color: p.color,
        role: p.role,
    }));

    return {
        id: event.id,
        title: event.title,
        ticker: `EVT-${event.id}`,
        layout,
        isLive: event.isLive,
        image: event.image,
        description: event.subtitle,
        statusBadge: event.statusBadge,
        stats: {
            volumeUSD: event.stats?.volumeUSD || "0",
            spreadBP: event.stats?.spreadBP,
            isWhaleAction: event.stats?.isWhaleAction,
        },
        volume24hrClob: event.totalVolume || 0,
        liquidityClob: event.liquidityClob || 0,
        liquidity: event.liquidity || 0,
        negRisk: event.negRisk,
        displayData: {
            outcomes,
            participants,
        },
        endDate: event.endDate,
        startTime: event.startTime,
        startDate: event.startTime,
    };
}

/**
 * Fetch keyset-paginated events from GET /api/events-v2.
 * Uses `after_cursor` for pagination and only sends supported Gamma keyset query params.
 */
export async function fetchEvents(
    category?: string,
    filters?: FilterOptions,
    order?: string,
    ascending?: boolean,
    options?: FetchEventsOptions,
): Promise<FetchEventsResult> {
    const params = new URLSearchParams()

    if (filters?.tag_id) {
        params.set("tag_id", filters.tag_id)
    } else if (category) {
        params.set("cat", category)
    }

    if (order) params.set("order", order)
    if (ascending !== undefined) params.set("ascending", String(ascending))

    if (options?.limit !== undefined) {
        const clamped = Math.min(100, Math.max(1, Math.floor(options.limit)))
        params.set("limit", String(clamped))
    }

    if (options?.afterCursor) {
        params.set("after_cursor", options.afterCursor)
    }

    if (filters) {
        if (filters.end_date_min) params.set("end_date_min", filters.end_date_min)
        if (filters.end_date_max) params.set("end_date_max", filters.end_date_max)
        if (filters.start_date_min) params.set("start_date_min", filters.start_date_min)
        if (filters.start_date_max) params.set("start_date_max", filters.start_date_max)
        if (filters.volume_min !== undefined) params.set("volume_min", String(filters.volume_min))
        if (filters.volume_max !== undefined) params.set("volume_max", String(filters.volume_max))
        if (filters.liquidity_min !== undefined) params.set("liquidity_min", String(filters.liquidity_min))
        if (filters.liquidity_max !== undefined) params.set("liquidity_max", String(filters.liquidity_max))
        if (filters.closed !== undefined) params.set("closed", String(filters.closed))
        if (filters.exclude_tag_id) params.set("exclude_tag_id", filters.exclude_tag_id)
    }

    const qs = params.toString()
    const data = await apiFetch<EventsV2Response>(`/events-v2${qs ? `?${qs}` : ''}`)
    const rawEvents = Array.isArray(data?.events) ? data.events : []
    const nextCursor = data?.next_cursor || undefined

    return {
        events: rawEvents.map(mapEventResponse),
        nextCursor,
        hasMore: Boolean(nextCursor),
    }
}
