import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface MetricCardProps {
  label: string;
  value: ReactNode;
  supportingText?: string;
  icon?: LucideIcon;
  trend?: { label: string; positive?: boolean };
  className?: string;
}

export function MetricCard({ label, value, supportingText, icon: Icon, trend, className }: MetricCardProps) {
  return (
    <section className={cn("min-w-0 rounded-xl border border-border bg-card p-4 shadow-sm sm:p-5", className)} aria-label={label}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-medium text-muted-foreground">{label}</p>
        {Icon && <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary text-primary"><Icon className="h-4 w-4" aria-hidden="true" /></span>}
      </div>
      <div className="mt-3 flex flex-wrap items-baseline gap-2">
        <p className="min-w-0 break-words text-2xl font-semibold tracking-tight text-card-foreground tabular-nums">{value}</p>
        {trend && <span className={cn("text-xs font-medium", trend.positive === false ? "text-destructive" : "text-emerald-500")}>{trend.label}</span>}
      </div>
      {supportingText && <p className="mt-1.5 text-xs leading-5 text-muted-foreground">{supportingText}</p>}
    </section>
  );
}

export default MetricCard;
