export interface BookLevel {
  price: number
  size: number
}

export interface Book {
  bids: BookLevel[]
  asks: BookLevel[]
  epoch?: string | null
  lastSeq?: number | null
  lastTradePrice?: number | null
  needsResync?: boolean
  lastUpdated?: { side: BookSide; price: number; nonce: number } | null
}

export type BookSide = "bid" | "ask"

export interface BookDelta {
  price: number
  size: number
  side: BookSide
  epoch?: string | null
  seq?: number | null
}

type RawLevel = { price: string | number; size: string | number }

function parseOptionalNumber(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null
  const num = typeof value === "number" ? value : Number(value)
  return Number.isFinite(num) ? num : null
}

function collect(levels: RawLevel[]): BookLevel[] {
  const byPrice = new Map<number, BookLevel>()
  for (const raw of levels) {
    const price = typeof raw.price === "number" ? raw.price : Number(raw.price)
    const size = typeof raw.size === "number" ? raw.size : Number(raw.size)
    if (!Number.isFinite(price) || !Number.isFinite(size)) continue
    if (size <= 0) byPrice.delete(price)
    else byPrice.set(price, { price, size })
  }
  return [...byPrice.values()]
}

function sortSide(levels: BookLevel[], side: BookSide): BookLevel[] {
  const next = levels.slice()
  next.sort((a, b) => (side === "ask" ? a.price - b.price : b.price - a.price))
  return next
}

/**
 * Asks ascending (best/lowest first), bids descending (best/highest first).
 * Size 0 is dropped. Tracks epoch/sequence & lastTradePrice for local sync.
 */
export function applySnapshot(
  raw: {
    bids?: RawLevel[] | null
    asks?: RawLevel[] | null
    epoch?: string | null
    sequence?: number | string | null
    last_trade_price?: string | number | null
    lastTradePrice?: number | null
  },
  prev?: Book | null,
): Book {
  const incomingEpoch = raw.epoch ?? null
  const incomingSeq = parseOptionalNumber(raw.sequence)

  // Ignore an older snapshot within the same publisher epoch
  if (
    prev &&
    !prev.needsResync &&
    incomingEpoch !== null &&
    prev.epoch === incomingEpoch &&
    incomingSeq !== null &&
    prev.lastSeq != null &&
    incomingSeq < prev.lastSeq
  ) {
    return prev
  }

  const incomingLastTrade =
    parseOptionalNumber(raw.lastTradePrice) ??
    parseOptionalNumber(raw.last_trade_price)

  return {
    bids: sortSide(collect(raw.bids ?? []), "bid"),
    asks: sortSide(collect(raw.asks ?? []), "ask"),
    epoch: incomingEpoch,
    lastSeq: incomingSeq,
    lastTradePrice: incomingLastTrade ?? prev?.lastTradePrice ?? null,
    needsResync: false,
    lastUpdated: null,
  }
}

function withLevel(levels: BookLevel[], price: number, size: number, side: BookSide): BookLevel[] {
  const index = levels.findIndex((level) => level.price === price)
  if (size <= 0) {
    if (index === -1) return levels
    return levels.filter((_, i) => i !== index)
  }
  if (index !== -1 && levels[index].size === size) return levels
  const next = levels.slice()
  const level = { price, size }
  if (index === -1) {
    const insertAt = next.findIndex((existing) =>
      side === "ask" ? existing.price > price : existing.price < price
    )
    next.splice(insertAt === -1 ? next.length : insertAt, 0, level)
    return next
  }
  next[index] = level
  return next
}

/**
 * Update one price level per Polymarket's local orderbook sync rules.
 * Size 0 removes the level. Untouched levels keep their object identity.
 * Sequence gaps or epoch restarts mark `needsResync: true` and ignore deltas until a fresh snapshot arrives.
 */
export function applyDelta(book: Book, delta: BookDelta): Book {
  if (book.needsResync) return book
  if (delta.side !== "bid" && delta.side !== "ask") return book
  if (!Number.isFinite(delta.price) || !Number.isFinite(delta.size)) return book

  const deltaEpoch = delta.epoch ?? null
  const deltaSeq = parseOptionalNumber(delta.seq)

  // Publisher restarted sequence under a new epoch
  if (book.epoch != null && deltaEpoch != null && deltaEpoch !== book.epoch) {
    return { ...book, needsResync: true }
  }

  if (deltaSeq !== null) {
    if (book.lastSeq != null) {
      if (deltaSeq <= book.lastSeq) return book
      if (deltaSeq > book.lastSeq + 1) {
        return { ...book, needsResync: true }
      }
    }
  } else if (book.lastSeq != null) {
    // Sequence numbers disappeared mid-stream -> resync
    return { ...book, needsResync: true }
  }

  const nextEpoch = deltaEpoch ?? book.epoch ?? null
  const nextSeq = deltaSeq ?? book.lastSeq ?? null
  const nextNonce = (book.lastUpdated?.nonce ?? 0) + 1

  if (delta.side === "bid") {
    const bids = withLevel(book.bids, delta.price, delta.size, "bid")
    if (bids === book.bids && nextSeq === (book.lastSeq ?? null) && nextEpoch === (book.epoch ?? null)) {
      return book
    }
    return {
      ...book,
      bids,
      epoch: nextEpoch,
      lastSeq: nextSeq,
      lastUpdated: bids !== book.bids ? { side: "bid", price: delta.price, nonce: nextNonce } : book.lastUpdated ?? null,
    }
  }

  const asks = withLevel(book.asks, delta.price, delta.size, "ask")
  if (asks === book.asks && nextSeq === (book.lastSeq ?? null) && nextEpoch === (book.epoch ?? null)) {
    return book
  }
  return {
    ...book,
    asks,
    epoch: nextEpoch,
    lastSeq: nextSeq,
    lastUpdated: asks !== book.asks ? { side: "ask", price: delta.price, nonce: nextNonce } : book.lastUpdated ?? null,
  }
}

/** Update last trade price immutably. */
export function applyTradePrice(book: Book, price: number): Book {
  if (!Number.isFinite(price) || book.lastTradePrice === price) return book
  return { ...book, lastTradePrice: price }
}

export function parseBookSide(side: string): BookSide | null {
  const value = side.toLowerCase()
  if (value === "buy" || value === "bid") return "bid"
  if (value === "sell" || value === "ask") return "ask"
  return null
}
