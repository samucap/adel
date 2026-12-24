import { create } from "zustand";
import { subscribeWithSelector } from "zustand/middleware";
import { CleanEvent } from "@/types";
import { Category } from "@/types/dashboard";
import { fetchCats, fetchEvents } from "@/lib/services";
import { MOCK_CLEAN_EVENTS } from "@/components/market-feed/mock-data";
import { useEventStore } from "@/stores/eventStore";

export interface MarketState {
  topNav: Category[];
  topNavLoading: boolean;
  topNavError: string | null;
  currCat: string;
  events: CleanEvent[];
  eventsLoading: boolean;
  loadingMore: boolean;
  eventsError: string | null;
  nextCursor: string | null;
  hasMore: boolean;
  loadCats: () => Promise<void>;
  loadEvents: (category?: string) => Promise<void>;
  loadMoreEvents: () => Promise<void>;
  navigateToEvent: (eventId: string) => void;
}

// Initialize the store with subscribeWithSelector middleware for efficient selector subscriptions
export const useMarketStore = create<MarketState>()(subscribeWithSelector((set, get) => ({
  topNav: [],
  topNavLoading: false,
  topNavError: null,
  currCat: "all",
  events: [],
  eventsLoading: false,
  loadingMore: false,
  eventsError: null,
  nextCursor: null,
  hasMore: false,
  loadCats: async () => {
    set({ topNavLoading: true, topNavError: null });
    try {
      const categories = await fetchCats();
      set({ topNav: categories, topNavLoading: false });
    } catch (error) {
      console.error("Failed to load categories:", error);
      set({ topNav: [], topNavLoading: false, topNavError: "API connection failed." });
    }
  },
  loadEvents: async (category?: string) => {
    if (category) set({ currCat: category });
    const activeCat = category || get().currCat;
    // Reset keyset cursor whenever category/query changes
    set({ eventsLoading: true, eventsError: null, nextCursor: null, hasMore: false });
    try {
      const catParam = activeCat !== "all" ? activeCat : undefined;
      const result = await fetchEvents(catParam);
      set({
        events: result.events,
        nextCursor: result.nextCursor ?? null,
        hasMore: result.hasMore,
        eventsLoading: false,
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Failed to load events";
      console.error("Failed to load events:", error);
      set({
        events: MOCK_CLEAN_EVENTS,
        nextCursor: null,
        hasMore: false,
        eventsLoading: false,
        eventsError: errorMsg,
      });
    }
  },
  loadMoreEvents: async () => {
    const { nextCursor, loadingMore, eventsLoading, currCat, events } = get();
    if (!nextCursor || loadingMore || eventsLoading) return;

    set({ loadingMore: true, eventsError: null });
    try {
      const catParam = currCat !== "all" ? currCat : undefined;
      const result = await fetchEvents(catParam, undefined, undefined, undefined, {
        afterCursor: nextCursor,
      });
      const existingIds = new Set(events.map((e) => e.id));
      const merged = [...events, ...result.events.filter((e) => !existingIds.has(e.id))];
      set({
        events: merged,
        nextCursor: result.nextCursor ?? null,
        hasMore: result.hasMore,
        loadingMore: false,
      });
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : "Failed to load more events";
      console.error("Failed to load more events:", error);
      set({ loadingMore: false, eventsError: errorMsg });
    }
  },
  navigateToEvent: (eventId: string) => {
    const { events } = get();
    const event = events.find((e) => e.id === eventId);
    if (event) {
      useEventStore.getState().initializeFromEvent(event);
    }
  },
})));
