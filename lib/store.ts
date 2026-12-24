import { create } from "zustand"
import { Market, Category } from "@/types/dashboard"
import { CleanEvent } from "@/types"
import { fetchCats, fetchEvents } from "./services"
import { MOCK_CLEAN_EVENTS } from "@/components/market-feed/mock-data"
import { useEventStore } from "@/stores/eventStore"

export interface FilterOptions {
    tag_id?: string
    exclude_tag_id?: string
    // Time remaining / end date bounds
    end_date_min?: string       // ISO date string lower bound
    end_date_max?: string       // ISO date string upper bound
    // Created / start date bounds
    start_date_min?: string     // ISO date string lower bound
    start_date_max?: string     // ISO date string upper bound
    // Volume bounds
    volume_min?: number
    volume_max?: number
    // Liquidity bounds
    liquidity_min?: number
    liquidity_max?: number
    // Status ("true" | "false" | "any"; default false)
    closed?: boolean | "any"
}

interface AppState {
    // Top navigation - list of categories from API
    topNav: Category[]
    topNavLoading: boolean
    topNavError: string | null
    currCat: string

    // Events list & keyset pagination
    events: CleanEvent[]
    eventsLoading: boolean
    loadingMore: boolean
    eventsError: string | null
    nextCursor: string | null
    hasMore: boolean

    // UI State - Filters and Sorting
    sortBy: string
    sortOrder: 'asc' | 'desc'
    filterBy: string
    viewMode: 'grid' | 'table'
    filters: FilterOptions

    // Actions
    setSortBy: (value: string) => void
    setSortOrder: (value: 'asc' | 'desc') => void
    setFilterBy: (value: string) => void
    setViewMode: (value: 'grid' | 'table') => void
    setFilters: (filters: FilterOptions) => void
    clearFilters: () => void
    searchQuery: string
    setSearchQuery: (query: string) => void
    loadCats: () => Promise<void>
    loadEvents: (category?: string) => Promise<void>
    loadMoreEvents: () => Promise<void>

    // Event navigation helper
    navigateToEvent: (eventId: string) => void
}

export const useAppStore = create<AppState>((set, get) => ({
    // Initial state
    topNav: [],
    currCat: "all",
    topNavLoading: false,
    topNavError: null,

    events: [],
    eventsLoading: false,
    loadingMore: false,
    eventsError: null,
    nextCursor: null,
    hasMore: false,

    // UI State
    sortBy: "volume24hr",
    sortOrder: "desc" as const,
    filterBy: "all",
    viewMode: "grid",
    filters: {},

    // Actions
    setSortBy: (value) => set({ sortBy: value }),

    setSortOrder: (value) => set({ sortOrder: value }),

    setFilterBy: (value) => set({ filterBy: value }),

    setViewMode: (value) => set({ viewMode: value }),

    setFilters: (filters) => set({ filters }),
    clearFilters: () => set({ filters: {} }),

    searchQuery: "",
    setSearchQuery: (query: string) => set({ searchQuery: query }),

    loadCats: async () => {
        set({ topNavLoading: true, topNavError: null })
        try {
            const categories = await fetchCats()
            set({ topNav: categories, topNavLoading: false })
        } catch (error) {
            console.error("Failed to load categories:", error)
            set({
                topNav: [],
                topNavLoading: false,
                topNavError: "API connection failed."
            })
        }
    },

    loadEvents: async (category?: string) => {
        // Persist category if provided, otherwise use the stored one
        if (category) {
            set({ currCat: category })
        }
        const activeCat = category || get().currCat
        // Reset cursor state whenever category, filters, or sort change
        set({ eventsLoading: true, eventsError: null, nextCursor: null, hasMore: false })
        try {
            const { filters, sortBy, sortOrder } = get()
            const catParam = activeCat !== "all" ? activeCat : undefined
            const result = await fetchEvents(catParam, filters, sortBy, sortOrder === 'asc')
            set({
                events: result.events,
                nextCursor: result.nextCursor ?? null,
                hasMore: result.hasMore,
                eventsLoading: false,
            })
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : "Failed to load events"
            console.error("Failed to load events:", error)
            set({
                events: MOCK_CLEAN_EVENTS,
                nextCursor: null,
                hasMore: false,
                eventsLoading: false,
                eventsError: errorMsg,
            })
        }
    },

    loadMoreEvents: async () => {
        const { nextCursor, loadingMore, eventsLoading, currCat, filters, sortBy, sortOrder, events } = get()
        if (!nextCursor || loadingMore || eventsLoading) return

        set({ loadingMore: true, eventsError: null })
        try {
            const catParam = currCat !== "all" ? currCat : undefined
            const result = await fetchEvents(catParam, filters, sortBy, sortOrder === 'asc', {
                afterCursor: nextCursor,
            })
            const existingIds = new Set(events.map((e) => e.id))
            const merged = [...events, ...result.events.filter((e) => !existingIds.has(e.id))]
            set({
                events: merged,
                nextCursor: result.nextCursor ?? null,
                hasMore: result.hasMore,
                loadingMore: false,
            })
        } catch (error) {
            const errorMsg = error instanceof Error ? error.message : "Failed to load more events"
            console.error("Failed to load more events:", error)
            set({ loadingMore: false, eventsError: errorMsg })
        }
    },


    // Navigate to event and initialize eventStore
    navigateToEvent: (eventId: string) => {
        const { events } = get()
        const event = events.find(e => e.id === eventId)
        if (event) {
            useEventStore.getState().initializeFromEvent(event)
        }
    },
}))
