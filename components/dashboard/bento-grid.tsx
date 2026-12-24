import { cn } from "@/lib/utils";
import { ReactNode } from "react";

interface BentoGridProps {
    children: ReactNode;
    className?: string;
    /** Number of columns. Defaults to 4 on md+ */
    cols?: 3 | 4 | 6;
}

type BentoSize =
    | "sm"         // 1x1 - small stats/badges (Row 1)
    | "stats-full" // 6x1 - full-width stats error banner (Row 1)
    | "row2"       // 2x1 - row 2 analytics panels (~35% viewport)
    | "row3"       // 3x1 - row 3 wide analytics panels (~35% viewport)
    | "row4"       // 2x1 - row 4 bottom analytics panels (~24% viewport)
    | "base"       // 1x1 - standard panel
    | "md"         // 2x1 - medium horizontal
    | "lg"         // 2x2 - large square
    | "xl"         // 3x2 - extra large
    | "wide"       // 2x1 - wide horizontal
    | "tall";      // 1x2 - tall vertical

interface BentoCardProps {
    children: ReactNode;
    className?: string;
    /** Size preset determining col/row spans */
    size?: BentoSize;
}

const sizeClasses: Record<BentoSize, string> = {
    sm: "col-span-1 h-[104px]",
    "stats-full": "col-span-full h-[104px]",
    row2: "col-span-1 md:col-span-2 h-[35dvh] min-h-[290px] max-h-[420px]",
    row3: "col-span-1 md:col-span-3 h-[35dvh] min-h-[300px] max-h-[420px]",
    row4: "col-span-1 md:col-span-2 h-[24dvh] min-h-[240px] max-h-[320px]",
    base: "col-span-1 row-span-1 min-h-[180px]",
    md: "col-span-1 md:col-span-2 row-span-1 min-h-[200px]",
    lg: "col-span-1 md:col-span-2 row-span-1 md:row-span-2 min-h-[280px]",
    xl: "col-span-1 md:col-span-3 row-span-1 md:row-span-2 min-h-[350px]",
    wide: "col-span-1 md:col-span-2 row-span-1 min-h-[180px]",
    tall: "col-span-1 row-span-1 md:row-span-2 min-h-[350px]",
};

export function BentoGrid({ children, className, cols = 4 }: BentoGridProps) {
    const colClasses = {
        3: "md:grid-cols-3",
        4: "md:grid-cols-4",
        6: "md:grid-cols-6",
    };

    return (
        <div
            className={cn(
                "grid grid-cols-1 gap-3",
                colClasses[cols],
                className
            )}
        >
            {children}
        </div>
    );
}

export function BentoCard({ children, className, size = "base" }: BentoCardProps) {
    return (
        <div className={cn("flex min-h-0 min-w-0 flex-col overflow-hidden", sizeClasses[size], className)}>
            {children}
        </div>
    );
}
