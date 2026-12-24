import React from 'react';
import { Loader2 } from 'lucide-react';
import { useUIStore } from '@/stores/uiStore';
import { Button } from '@/components/ui/button';
import { CleanEvent } from '@/types';
import { EventCard } from './event-card';

interface MarketFeedProps {
    events: CleanEvent[];
    hasMore?: boolean;
    loadingMore?: boolean;
    onLoadMore?: () => void;
}

// Memoized EventCard for performance
const MemoizedEventCard = React.memo(EventCard);

export function MarketFeed({
    events,
    hasMore = false,
    loadingMore = false,
    onLoadMore,
}: MarketFeedProps) {
    const { viewMode } = useUIStore();

    return (
        <div className="flex flex-col gap-3">
            {viewMode === 'grid' ? (
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))] gap-3">
                    {events.map(event => (
                        <MemoizedEventCard key={event.id} event={event} />
                    ))}
                </div>
            ) : (
                //TODO: add data table view
                // table headers: Market (outcome.label|market.groupItemTitle), prices (yes in green/no in red prices),
                // volume (clob), liquidity (clob), start date if now < start date, else timer for time remaining (endDate - now)
                <div className="rounded-lg border border-border bg-card p-4 text-center text-sm text-muted-foreground">
                    Table view temporarily unavailable during migration.
                </div>
            )}

            {events.length === 0 && (
                <div className="py-20 text-center text-sm text-muted-foreground">
                    No markets found for this category.
                </div>
            )}

            {hasMore && onLoadMore && (
                <div className="flex justify-center py-4">
                    <Button
                        type="button"
                        variant="outline"
                        onClick={onLoadMore}
                        disabled={loadingMore}
                        className="min-w-36"
                    >
                        {loadingMore ? (
                            <>
                                <Loader2 className="mr-2 size-4 animate-spin" />
                                Loading...
                            </>
                        ) : (
                            "Load more markets"
                        )}
                    </Button>
                </div>
            )}
        </div>
    );
}

