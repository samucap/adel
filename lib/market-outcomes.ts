import type { Outcome } from "@/types"

/** Safely parse Polymarket's JSON-encoded clobTokenIds tuple: [yesTokenId, noTokenId]. */
export function parseClobTokenIds(raw: string | undefined | null): [string, string] {
  if (!raw) return ["", ""]
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return ["", ""]
    return [
      typeof parsed[0] === "string" ? parsed[0] : "",
      typeof parsed[1] === "string" ? parsed[1] : "",
    ]
  } catch {
    return ["", ""]
  }
}

/** Single canonical outcome ID shared by eventStore, chart pills, series, and EventMarketsPanel. */
export function getCanonicalOutcomeId(outcome: Outcome, index: number): string {
  if (outcome.id) return outcome.id
  const [yesTokenId] = parseClobTokenIds(outcome.clobTokenIds)
  return yesTokenId || `outcome-${index}`
}

/** True when an outcome is still live/tradable (not closed and not settled at 0 or 1). */
export function isActiveUnresolvedOutcome(outcome: Outcome): boolean {
  const status = outcome.status?.toLowerCase()
  if (status === "closed" || status === "resolved" || status === "settled") {
    return false
  }
  const price = outcome.price ?? 0
  return price > 0 && price < 1
}

/**
 * Non-mutating sort of outcomes:
 * 1. Active/unresolved outcomes (0 < price < 1 and not closed) come first, sorted by highest YES price.
 * 2. Resolved/closed outcomes (price === 1 or 0, or status === "closed") follow, sorted by highest YES price.
 */
export function sortOutcomesByYesPrice(outcomes: Outcome[]): Outcome[] {
  return [...outcomes].sort((a, b) => {
    const aActive = isActiveUnresolvedOutcome(a) ? 1 : 0
    const bActive = isActiveUnresolvedOutcome(b) ? 1 : 0
    if (aActive !== bActive) return bActive - aActive
    return (b.price || 0) - (a.price || 0)
  })
}

/**
 * Return the canonical IDs of up to `count` (default 3) top outcomes.
 * Prioritizes active/unresolved outcomes over settled (price=1 / closed) ones,
 * and gracefully returns all available outcomes when fewer than `count` exist (e.g. 2-market events).
 */
export function getTopOutcomeIds(outcomes: Outcome[], count: number = 3): Set<string> {
  const indexed = outcomes.map((outcome, index) => ({
    outcome,
    canonicalId: getCanonicalOutcomeId(outcome, index),
  }))
  indexed.sort((a, b) => {
    const aActive = isActiveUnresolvedOutcome(a.outcome) ? 1 : 0
    const bActive = isActiveUnresolvedOutcome(b.outcome) ? 1 : 0
    if (aActive !== bActive) return bActive - aActive
    return (b.outcome.price || 0) - (a.outcome.price || 0)
  })
  return new Set(
    indexed
      .slice(0, Math.min(count, indexed.length))
      .map((entry) => entry.canonicalId)
      .filter(Boolean),
  )
}
