import { describe, expect, it } from "vitest"
import {
  getCanonicalOutcomeId,
  getTopOutcomeIds,
  parseClobTokenIds,
  sortOutcomesByYesPrice,
} from "./market-outcomes"
import type { Outcome } from "@/types"

const makeOutcome = (overrides: Partial<Outcome>): Outcome => ({
  id: "m1",
  label: "Option A",
  price: 0.5,
  clobTokenIds: '["yes-1","no-1"]',
  ...overrides,
})

describe("parseClobTokenIds", () => {
  it("parses valid tuples and returns empty strings for invalid input", () => {
    expect(parseClobTokenIds('["123","456"]')).toEqual(["123", "456"])
    expect(parseClobTokenIds("not-json")).toEqual(["", ""])
    expect(parseClobTokenIds(undefined)).toEqual(["", ""])
  })
})

describe("getCanonicalOutcomeId", () => {
  it("prefers outcome.id, falls back to YES token id, then index", () => {
    expect(getCanonicalOutcomeId(makeOutcome({ id: "mkt-1" }), 0)).toBe("mkt-1")
    expect(getCanonicalOutcomeId(makeOutcome({ id: "", clobTokenIds: '["yes-99","no-99"]' }), 2)).toBe("yes-99")
    expect(getCanonicalOutcomeId(makeOutcome({ id: "", clobTokenIds: "" }), 3)).toBe("outcome-3")
  })
})

describe("top-3 YES price selection", () => {
  it("sorts without mutating the input array and selects top 3 canonical IDs", () => {
    const outcomes = [
      makeOutcome({ id: "low", price: 0.05 }),
      makeOutcome({ id: "mid", price: 0.25 }),
      makeOutcome({ id: "top1", price: 0.62 }),
      makeOutcome({ id: "top2", price: 0.41 }),
      makeOutcome({ id: "top3", price: 0.30 }),
    ]
    const originalOrder = outcomes.map((o) => o.id)

    const sorted = sortOutcomesByYesPrice(outcomes)
    expect(outcomes.map((o) => o.id)).toEqual(originalOrder)
    expect(sorted.map((o) => o.id)).toEqual(["top1", "top2", "top3", "mid", "low"])

    const top3 = getTopOutcomeIds(outcomes, 3)
    expect(Array.from(top3)).toEqual(["top1", "top2", "top3"])
  })

  it("prioritizes active/unresolved markets over settled (price=1 / closed) markets and handles 2-market events", () => {
    const btcLike = [
      makeOutcome({ id: "hit-75k", price: 1, status: "closed" }),
      makeOutcome({ id: "hit-80k", price: 1, status: "closed" }),
      makeOutcome({ id: "hit-85k", price: 1, status: "closed" }),
      makeOutcome({ id: "hit-100k", price: 0.42, status: "active" }),
      makeOutcome({ id: "hit-120k", price: 0.28, status: "active" }),
      makeOutcome({ id: "hit-150k", price: 0.14, status: "active" }),
    ]
    expect(Array.from(getTopOutcomeIds(btcLike, 3))).toEqual(["hit-100k", "hit-120k", "hit-150k"])

    const twoMarket = [
      makeOutcome({ id: "team-a", price: 0.55 }),
      makeOutcome({ id: "team-b", price: 0.45 }),
    ]
    expect(Array.from(getTopOutcomeIds(twoMarket, 3))).toEqual(["team-a", "team-b"])
  })
})
