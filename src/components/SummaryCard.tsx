import { cn } from "@/lib/utils";
import { LucideIcon, TrendingUp, TrendingDown, Minus } from "lucide-react";

interface SummaryCardProps {
  title: string;
  value: number | string;
  change?: number;
  changeLabel?: string;
  icon?: LucideIcon;
  format?: "currency" | "number" | "percentage";
  className?: string;
  trend?: "up" | "down" | "neutral";
}

const formatValue = (value: number | string, format?: string) => {
  if (typeof value === "string") return value;

  switch (format) {
    case "currency":
      return `R$ ${value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    case "percentage":
      return `${value.toFixed(1)}%`;
    case "number":
    default:
      return value.toLocaleString("pt-BR");
  }
};

const trendConfig = {
  up: { icon: TrendingUp, color: "text-chart-up", bg: "bg-chart-up/10" },
  down: { icon: TrendingDown, color: "text-chart-down", bg: "bg-chart-down/10" },
  neutral: { icon: Minus, color: "text-muted-foreground", bg: "bg-muted/50" },
};

export function SummaryCard({
  title,
  value,
  change,
  changeLabel,
  icon: Icon,
  format,
  className,
  trend = "neutral"
}: SummaryCardProps) {
  const config = trendConfig[trend];
  const TrendIcon = config.icon;

  return (
    <div className={cn(
      "rounded-xl border border-border bg-card p-4 transition-all duration-300 hover:shadow-lg hover-lift animate-fade-in-up",
      className
    )}>
      <div className="flex items-start justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{title}</p>
          <p className="text-2xl font-bold text-foreground">
            {formatValue(value, format)}
          </p>
          {change !== undefined && (
            <div className={cn("flex items-center gap-1 text-xs", config.color)}>
              <TrendIcon className="w-3.5 h-3.5" />
              <span className="font-medium">
                {change >= 0 ? "+" : ""}{change.toFixed(1)}%
              </span>
              {changeLabel && <span className="text-muted-foreground">{changeLabel}</span>}
            </div>
          )}
        </div>
        {Icon && (
          <div className={cn("p-2 rounded-lg", config.bg)}>
            <Icon className={cn("w-5 h-5", config.color)} />
          </div>
        )}
      </div>
    </div>
  );
}

export default SummaryCard;