import React from 'react'
import { parseBookSide, type BookSide } from '@/lib/orderbook'

export interface OrderbookUpdate {
  marketId: string
  tokenId: string
  asks: Array<{ price: number; size: number }>
  bids: Array<{ price: number; size: number }>
  timestamp: number
  epoch?: string
  sequence?: number
  lastTradePrice?: number
}

export interface OrderbookDelta {
  marketId: string
  tokenId: string
  price: number
  size: number
  side: BookSide
  timestamp: number
  epoch?: string
  seq?: number
}

export interface PriceUpdate {
  marketId: string
  tokenId: string
  price: number
  change24h: number
  volume24h: number
  timestamp: number
}

export interface TradeUpdate {
  marketId: string
  tokenId: string
  price: number
  size: number
  side: 'buy' | 'sell'
  timestamp: number
}

type WebSocketCallback<T> = (data: T) => void

class PolymarketWebSocketService {
  private ws: WebSocket | null = null
  private reconnectAttempts = 0
  private maxReconnectAttempts = 3
  private reconnectDelay = 2000
  private pingInterval: NodeJS.Timeout | null = null
  private connectionTimeout: NodeJS.Timeout | null = null
  private isConnecting = false

  // Track subscribed asset IDs (token IDs) and how many callers want each one
  private subscribedAssetIds = new Set<string>()
  private assetRefCounts = new Map<string, number>()

  // Cache latest snapshot & last trade per asset so late-mounting listeners don't miss initial dumps
  private latestSnapshots = new Map<string, OrderbookUpdate>()
  private latestTrades = new Map<string, TradeUpdate>()
  private hasConnectedBefore = false
  private hasSentInitialSub = false

  // Callbacks for different update types
  private orderbookCallbacks = new Set<WebSocketCallback<OrderbookUpdate>>()
  private orderbookDeltaCallbacks = new Set<WebSocketCallback<OrderbookDelta>>()
  private priceCallbacks = new Set<WebSocketCallback<PriceUpdate>>()
  private tradeCallbacks = new Set<WebSocketCallback<TradeUpdate>>()
  private reconnectCallbacks = new Set<() => void>()

  // Polymarket WebSocket URL with /ws/market path
  private readonly WS_URL = process.env.NEXT_PUBLIC_POLYMARKET_WS_URL || 'wss://ws-subscriptions-clob.polymarket.com/ws/market'


  connect(): void {
    if (this.ws?.readyState === WebSocket.OPEN || this.isConnecting) {
      return
    }

    // Check if we're in a browser environment
    if (typeof window === 'undefined') {
      //console.warn('WebSocket not available in server environment')
      return
    }

    this.isConnecting = true

    try {
      this.ws = new WebSocket(this.WS_URL)

      // Set connection timeout
      this.connectionTimeout = setTimeout(() => {
        if (this.ws && this.ws.readyState === WebSocket.CONNECTING) {
          //console.warn('WebSocket connection timeout, closing...')
          this.ws.close()
          this.handleConnectionFailure('Connection timeout')
        }
      }, 10000)

      this.ws.onopen = () => {
        const isReconnect = this.hasConnectedBefore
        this.hasConnectedBefore = true
        this.isConnecting = false
        this.reconnectAttempts = 0
        if (this.connectionTimeout) {
          clearTimeout(this.connectionTimeout)
          this.connectionTimeout = null
        }

        if (isReconnect) {
          this.latestSnapshots.clear()
          this.reconnectCallbacks.forEach((cb) => cb())
        }

        // Start PING heartbeat (every 10 seconds as per docs)
        this.startPingHeartbeat()

        // Send initial subscription for all tracked assets
        this.sendInitialSubscription()
      }

      this.ws.onmessage = (event) => {
        if (event.data === 'PONG') {
          // Heartbeat response - ignore
          return
        }

        try {
          const parsed = JSON.parse(event.data)
          // Polymarket WS sends initial orderbook dumps as a JSON array of `book` messages
          const frames = Array.isArray(parsed) ? parsed : [parsed]
          for (const frame of frames) {
            if (frame && typeof frame === 'object') {
              this.handleMessage(frame)
            }
          }
        } catch (error) {
          console.error('Failed to parse WebSocket message:', error)
        }
      }

      this.ws.onclose = (event) => {
        this.isConnecting = false
        this.hasSentInitialSub = false
        this.stopPingHeartbeat()
        if (this.connectionTimeout) {
          clearTimeout(this.connectionTimeout)
          this.connectionTimeout = null
        }

        // Only attempt reconnect if it wasn't a deliberate close
        if (event.code !== 1000) {
          this.attemptReconnect()
        }
      }

      // TOOD need to ensure error in ws handled gracefully
      this.ws.onerror = (error) => {
        this.isConnecting = false
        this.stopPingHeartbeat()
        if (this.connectionTimeout) {
          clearTimeout(this.connectionTimeout)
          this.connectionTimeout = null
        }
        this.handleConnectionFailure('WebSocket error occurred')
      }
    } catch (error) {
      console.error('Failed to create WebSocket connection:', error)
      this.isConnecting = false
      this.handleConnectionFailure('Failed to create WebSocket')
    }
  }

  private startPingHeartbeat(): void {
    this.stopPingHeartbeat() // Clear any existing interval
    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send('PING')
      }
    }, 10000) // 10 seconds as per Polymarket docs
  }

  private stopPingHeartbeat(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval)
      this.pingInterval = null
    }
  }

  private sendInitialSubscription(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return

    if (this.subscribedAssetIds.size > 0) {
      const subscriptionMessage = {
        assets_ids: Array.from(this.subscribedAssetIds),
        type: 'market',
        initial_dump: true,
      }
      this.ws.send(JSON.stringify(subscriptionMessage))
      this.hasSentInitialSub = true
    }
  }

  private handleConnectionFailure(reason: string): void {
    //console.warn(`WebSocket connection failed: ${reason}`)
  }

  private simulateMockUpdates(): void {
    // Simulate periodic price updates
    const priceInterval = setInterval(() => {
      const mockPriceUpdate: PriceUpdate = {
        marketId: 'mock-market',
        tokenId: 'mock-token',
        price: 0.5 + (Math.random() - 0.5) * 0.1, // Random price around 0.5
        change24h: (Math.random() - 0.5) * 0.2,
        volume24h: Math.random() * 10000,
        timestamp: Date.now()
      }

      this.priceCallbacks.forEach(callback => callback(mockPriceUpdate))
    }, 3000) // Update every 3 seconds

    // Simulate occasional trade updates
    const tradeInterval = setInterval(() => {
      if (Math.random() > 0.7) { // 30% chance every 2 seconds
        const mockTradeUpdate: TradeUpdate = {
          marketId: 'mock-market',
          tokenId: 'mock-token',
          price: 0.5 + (Math.random() - 0.5) * 0.1,
          size: Math.random() * 1000,
          side: Math.random() > 0.5 ? 'buy' : 'sell',
          timestamp: Date.now()
        }

        this.tradeCallbacks.forEach(callback => callback(mockTradeUpdate))
      }
    }, 2000)

    // Simulate orderbook updates
    const orderbookInterval = setInterval(() => {
      const mockOrderbookUpdate: OrderbookUpdate = {
        marketId: 'mock-market',
        tokenId: 'mock-token',
        asks: Array.from({ length: 5 }, (_, i) => ({
          price: 0.52 + i * 0.01 + Math.random() * 0.005,
          size: Math.random() * 1000
        })),
        bids: Array.from({ length: 5 }, (_, i) => ({
          price: 0.48 - i * 0.01 - Math.random() * 0.005,
          size: Math.random() * 1000
        })),
        timestamp: Date.now()
      }

      this.orderbookCallbacks.forEach(callback => callback(mockOrderbookUpdate))
    }, 5000) // Update every 5 seconds

    // Store intervals for cleanup (though in mock mode we don't really need to clean up)
    ;(this as any).mockIntervals = [priceInterval, tradeInterval, orderbookInterval]
  }

  disconnect(): void {
    this.isConnecting = false
    this.stopPingHeartbeat()
    if (this.connectionTimeout) {
      clearTimeout(this.connectionTimeout)
      this.connectionTimeout = null
    }
    if (this.ws) {
      this.ws.close(1000, 'Client disconnect') // Clean close
      this.ws = null
    }


    this.subscribedAssetIds.clear()
    this.assetRefCounts.clear()
    this.latestSnapshots.clear()
    this.latestTrades.clear()
    this.hasConnectedBefore = false
    this.hasSentInitialSub = false
  }

  private attemptReconnect(): void {
    if (this.reconnectAttempts >= this.maxReconnectAttempts) {
      return
    }

    this.reconnectAttempts++
    const delay = Math.min(this.reconnectDelay * Math.pow(2, this.reconnectAttempts - 1), 30000) // Cap at 30 seconds

    setTimeout(() => {
      if (!this.isConnecting) { // Don't reconnect if already connecting
        this.connect()
      }
    }, delay)
  }

  private handleMessage(message: any): void {
    // Handle different message types from Polymarket WebSocket based on event_type
    switch (message.event_type) {
      case 'book':
        this.handleOrderbookSnapshot(message)
        break
      case 'price_change':
        this.handlePriceChange(message)
        break
      case 'last_trade_price':
        this.handleTradeExecution(message)
        break
      case 'best_bid_ask':
        this.handleBestBidAsk(message)
        break
      case 'tick_size_change':
        this.handleTickSizeChange(message)
        break
      case 'new_market':
        this.handleNewMarket(message)
        break
      case 'market_resolved':
        this.handleMarketResolved(message)
        break
      default:
        // TODO: need to handle initial message from ws connection, which is
        // possibly why its getting to here
        break
    }
  }

  private handleOrderbookSnapshot(message: any): void {
    const { asset_id, market, bids, asks, timestamp, epoch, sequence, seq, last_trade_price } = message
    const parsedSeq = typeof sequence === 'number'
      ? sequence
      : typeof seq === 'number'
        ? seq
        : Number.isFinite(Number(sequence)) && sequence !== undefined && sequence !== null
          ? Number(sequence)
          : undefined
    const parsedLastTrade = Number.isFinite(Number(last_trade_price)) && last_trade_price !== undefined && last_trade_price !== null
      ? Number(last_trade_price)
      : undefined

    const orderbookUpdate: OrderbookUpdate = {
      marketId: market,
      tokenId: asset_id,
      asks: toLevels(asks),
      bids: toLevels(bids),
      timestamp: parseInt(timestamp) || Date.now(),
      epoch: typeof epoch === 'string' ? epoch : undefined,
      sequence: parsedSeq,
      lastTradePrice: parsedLastTrade,
    }

    if (asset_id) {
      this.latestSnapshots.set(asset_id, orderbookUpdate)
    }

    this.orderbookCallbacks.forEach(callback => callback(orderbookUpdate))
  }

  private handlePriceChange(message: any): void {
    const { market, price_changes, timestamp, epoch: msgEpoch } = message
    if (!Array.isArray(price_changes)) return

    // price_change is a level delta (size 0 removes the price), not a full book.
    price_changes.forEach((change: any) => {
      const side = typeof change?.side === "string" ? parseBookSide(change.side) : null
      const price = parseFloat(change?.price)
      const size = parseFloat(change?.size)
      const changeEpoch = typeof change?.epoch === 'string'
        ? change.epoch
        : typeof msgEpoch === 'string'
          ? msgEpoch
          : undefined
      const changeSeq = typeof change?.seq === 'number'
        ? change.seq
        : Number.isFinite(Number(change?.seq)) && change?.seq !== undefined && change?.seq !== null
          ? Number(change.seq)
          : undefined

      if (side && Number.isFinite(price) && Number.isFinite(size)) {
        const delta: OrderbookDelta = {
          marketId: market,
          tokenId: change.asset_id,
          price,
          size,
          side,
          timestamp: parseInt(timestamp) || Date.now(),
          epoch: changeEpoch,
          seq: changeSeq,
        }
        this.orderbookDeltaCallbacks.forEach(callback => callback(delta))
      }

      const priceUpdate: PriceUpdate = {
        marketId: market,
        tokenId: change.asset_id,
        price,
        change24h: 0, // Not provided in price_change events
        volume24h: 0,  // Not provided in price_change events
        timestamp: parseInt(timestamp) || Date.now()
      }

      this.priceCallbacks.forEach(callback => callback(priceUpdate))
    })
  }

  private handleTradeExecution(message: any): void {
    const { asset_id, market, price, size, side, timestamp } = message
    const parsedPrice = parseFloat(price)
    const parsedSize = parseFloat(size)
    if (!Number.isFinite(parsedPrice)) return

    const tradeUpdate: TradeUpdate = {
      marketId: market,
      tokenId: asset_id,
      price: parsedPrice,
      size: Number.isFinite(parsedSize) ? parsedSize : 0,
      side: typeof side === 'string' && side.toLowerCase() === 'sell' ? 'sell' : 'buy',
      timestamp: parseInt(timestamp) || Date.now()
    }

    if (asset_id) {
      this.latestTrades.set(asset_id, tradeUpdate)
    }

    this.tradeCallbacks.forEach(callback => callback(tradeUpdate))
  }

  private handleBestBidAsk(message: any): void {
    // For now, just log - could be used for more detailed orderbook display
    //console.log('Best bid/ask update:', message)
  }

  private handleTickSizeChange(message: any): void {
    //console.log('Tick size change:', message)
  }

  private handleNewMarket(message: any): void {
    //console.log('New market:', message)
  }

  private handleMarketResolved(message: any): void {
    //console.log('Market resolved:', message)
  }

  private handleOrderbookUpdate(data: OrderbookUpdate): void {
    this.orderbookCallbacks.forEach(callback => callback(data))
  }

  private handlePriceUpdate(data: PriceUpdate): void {
    this.priceCallbacks.forEach(callback => callback(data))
  }

  private handleTradeUpdate(data: TradeUpdate): void {
    this.tradeCallbacks.forEach(callback => callback(data))
  }

  subscribeAssets(tokenIds: string[]): void {
    const newlyAdded: string[] = []
    for (const tokenId of tokenIds) {
      if (!tokenId) continue
      const next = (this.assetRefCounts.get(tokenId) ?? 0) + 1
      this.assetRefCounts.set(tokenId, next)
      this.subscribedAssetIds.add(tokenId)
      if (next === 1) {
        newlyAdded.push(tokenId)
      }
    }

    if (newlyAdded.length === 0) return
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return

    if (!this.hasSentInitialSub) {
      this.sendInitialSubscription()
      return
    }

    this.ws.send(JSON.stringify({
      operation: 'subscribe',
      assets_ids: newlyAdded,
    }))
  }

  unsubscribeAssets(tokenIds: string[]): void {
    const removed: string[] = []
    for (const tokenId of tokenIds) {
      if (!tokenId) continue
      const next = (this.assetRefCounts.get(tokenId) ?? 1) - 1
      if (next > 0) {
        this.assetRefCounts.set(tokenId, next)
        continue
      }
      this.assetRefCounts.delete(tokenId)
      this.subscribedAssetIds.delete(tokenId)
      this.latestSnapshots.delete(tokenId)
      this.latestTrades.delete(tokenId)
      removed.push(tokenId)
    }

    if (removed.length === 0) return
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return

    this.ws.send(JSON.stringify({
      operation: 'unsubscribe',
      assets_ids: removed,
    }))
  }

  subscribeToMarket(marketId: string, tokenId: string): void {
    this.subscribeAssets([tokenId])
  }

  unsubscribeFromMarket(marketId: string, tokenId: string): void {
    this.unsubscribeAssets([tokenId])
  }

  /** Force a fresh book snapshot for a single subscribed asset after a sequence gap. */
  resubscribeAsset(tokenId: string): void {
    if (!tokenId) return
    this.latestSnapshots.delete(tokenId)
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify({ operation: 'unsubscribe', assets_ids: [tokenId] }))
    this.ws.send(JSON.stringify({ operation: 'subscribe', assets_ids: [tokenId] }))
  }

  getLatestSnapshot(tokenId: string): OrderbookUpdate | undefined {
    return this.latestSnapshots.get(tokenId)
  }

  getLatestTrade(tokenId: string): TradeUpdate | undefined {
    return this.latestTrades.get(tokenId)
  }

  onReconnect(callback: () => void): () => void {
    this.reconnectCallbacks.add(callback)
    return () => this.reconnectCallbacks.delete(callback)
  }

  private resubscribeToAll(): void {
    // The initial subscription will be sent in sendInitialSubscription()
    // which uses the tracked subscribedAssetIds set
    //console.log(`🔄 Resubscribing to ${this.subscribedAssetIds.size} assets`)
  }

  // Callback registration methods
  onOrderbookUpdate(callback: WebSocketCallback<OrderbookUpdate>): () => void {
    this.orderbookCallbacks.add(callback)
    return () => this.orderbookCallbacks.delete(callback)
  }

  onOrderbookDelta(callback: WebSocketCallback<OrderbookDelta>): () => void {
    this.orderbookDeltaCallbacks.add(callback)
    return () => this.orderbookDeltaCallbacks.delete(callback)
  }

  onPriceUpdate(callback: WebSocketCallback<PriceUpdate>): () => void {
    this.priceCallbacks.add(callback)
    return () => this.priceCallbacks.delete(callback)
  }

  onTradeUpdate(callback: WebSocketCallback<TradeUpdate>): () => void {
    this.tradeCallbacks.add(callback)
    return () => this.tradeCallbacks.delete(callback)
  }

  // Get connection status
  isConnected(): boolean {
    return this.ws?.readyState === WebSocket.OPEN
  }

  // Get number of subscribed assets
  getSubscribedCount(): number {
    return this.subscribedAssetIds.size
  }
}

function toLevels(levels: any): Array<{ price: number; size: number }> {
  if (!Array.isArray(levels)) return []
  return levels.flatMap((level) => {
    const price = parseFloat(level?.price)
    const size = parseFloat(level?.size)
    if (!Number.isFinite(price) || !Number.isFinite(size)) return []
    return [{ price, size }]
  })
}

// Export singleton instance
export const polymarketWS = new PolymarketWebSocketService()

// React hook for observing WebSocket connection status
export function usePolymarketWebSocket() {
  const [connectionStatus, setConnectionStatus] = React.useState<'connecting' | 'connected' | 'disconnected' | 'failed'>('disconnected')
  const [subscribedCount, setSubscribedCount] = React.useState(0)

  // Update connection status and subscription count
  React.useEffect(() => {
    const updateStatus = () => {
      if (polymarketWS.isConnected()) {
        setConnectionStatus('connected')
      } else {
        setConnectionStatus('disconnected')
      }
      setSubscribedCount(polymarketWS.getSubscribedCount())
    }

    const interval = setInterval(updateStatus, 1000)
    updateStatus()

    return () => clearInterval(interval)
  }, [])

  return {
    isConnected: connectionStatus === 'connected',
    connectionStatus,
    subscribedCount,
    connect: () => {
      setConnectionStatus('connecting')
      polymarketWS.connect()
    },
    disconnect: () => {
      polymarketWS.disconnect()
      setConnectionStatus('disconnected')
    }
  }
}