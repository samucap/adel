import { describe, expect, it, vi, beforeEach } from "vitest"
import { fetchEvents, type EventResponse } from "./services"

const mockApiFetch = vi.fn()

vi.mock("./api-client", () => ({
  apiFetch: (...args: unknown[]) => mockApiFetch(...args),
}))

const sampleEvent = (id: string): EventResponse => ({
  id,
  title: `Event ${id}`,
  endDate: "2026-12-31T00:00:00Z",
  startTime: "2026-01-01T00:00:00Z",
  liquidityClob: 1000,
  liquidity: 1000,
  totalVolume: 5000,
  displayType: "binary",
  isLive: true,
  statusBadge: "LIVE",
  stats: { volumeUSD: "$5.0k", spreadBP: 10, isWhaleAction: false },
  outcomes: [
    {
      marketId: `m-${id}`,
      label: "Yes",
      probability: 0.6,
      status: "active",
      color: "#22c55e",
      image: "",
      clobTokenIds: '["yes-tok","no-tok"]',
    },
  ],
})

beforeEach(() => {
  mockApiFetch.mockReset()
})

describe("fetchEvents (/api/events-v2 keyset pagination)", () => {
  it("reads the { events, next_cursor } envelope and sets hasMore", async () => {
    mockApiFetch.mockResolvedValueOnce({
      events: [sampleEvent("1"), sampleEvent("2")],
      next_cursor: "cur_abc123",
    })

    const result = await fetchEvents("crypto", undefined, "volume24hr", false, { limit: 50 })

    expect(mockApiFetch).toHaveBeenCalledWith(
      "/events-v2?cat=crypto&order=volume24hr&ascending=false&limit=50",
    )
    expect(result.events).toHaveLength(2)
    expect(result.events[0].id).toBe("1")
    expect(result.nextCursor).toBe("cur_abc123")
    expect(result.hasMore).toBe(true)
  })

  it("sends after_cursor for subsequent pages and sets hasMore=false on the last page", async () => {
    mockApiFetch.mockResolvedValueOnce({
      events: [sampleEvent("3")],
    })

    const result = await fetchEvents("crypto", undefined, undefined, undefined, {
      afterCursor: "cur_abc123",
    })

    expect(mockApiFetch).toHaveBeenCalledWith(
      "/events-v2?cat=crypto&after_cursor=cur_abc123",
    )
    expect(result.events).toHaveLength(1)
    expect(result.nextCursor).toBeUndefined()
    expect(result.hasMore).toBe(false)
  })

  it("sends only supported snake_case filter params and never sends offset/active/spread_max/rewardMin", async () => {
    mockApiFetch.mockResolvedValueOnce({ events: [] })

    await fetchEvents(
      "politics",
      {
        tag_id: "tag-1",
        exclude_tag_id: "tag-9",
        end_date_min: "2026-01-01T00:00:00Z",
        end_date_max: "2026-12-31T00:00:00Z",
        start_date_min: "2025-01-01T00:00:00Z",
        start_date_max: "2026-06-01T00:00:00Z",
        volume_min: 1000,
        volume_max: 50000,
        liquidity_min: 500,
        liquidity_max: 10000,
        closed: "any",
      },
      "volume24hr",
      true,
      { limit: 25 },
    )

    const calledUrl = mockApiFetch.mock.calls[0][0] as string
    const params = new URLSearchParams(calledUrl.split("?")[1])

    expect(params.get("tag_id")).toBe("tag-1")
    expect(params.get("cat")).toBeNull()
    expect(params.get("exclude_tag_id")).toBe("tag-9")
    expect(params.get("volume_min")).toBe("1000")
    expect(params.get("volume_max")).toBe("50000")
    expect(params.get("liquidity_min")).toBe("500")
    expect(params.get("liquidity_max")).toBe("10000")
    expect(params.get("closed")).toBe("any")
    expect(params.get("limit")).toBe("25")
    expect(params.get("offset")).toBeNull()
    expect(params.get("active")).toBeNull()
    expect(params.get("spread_max")).toBeNull()
    expect(params.get("rewardMin")).toBeNull()
  })
})
