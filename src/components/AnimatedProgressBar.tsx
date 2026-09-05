import { cn } from "@/lib/utils";

interface AnimatedProgressBarProps {
  value: number;
  max?: number;
  showLabel?: boolean;
  size?: "sm" | "md" | "lg";
  variant?: "default" | "success" | "warning" | "error";
  className?: string;
}

const sizeClasses = {
  sm: "h-1.5",
  md: "h-2.5",
  lg: "h-4",
};

const variantClasses = {
  default: "bg-primary",
  success: "bg-chart-up",
  warning: "bg-yellow-500",
  error: "bg-destructive",
};

export function AnimatedProgressBar({
  value,
  max = 100,
  showLabel = false,
  size = "md",
  variant = "default",
  className
}: AnimatedProgressBarProps) {
  const percentage = Math.min((value / max) * 100, 100);

  return (
    <div className={cn("w-full", className)}>
      {showLabel && (
        <div className="flex justify-between text-xs text-muted-foreground mb-1">
          <span>{value.toLocaleString()}</span>
          <span>{max.toLocaleString()}</span>
        </div>
      )}
      <div className={cn("w-full bg-muted rounded-full overflow-hidden shadow-inner", sizeClasses[size])}>
        <div
          className={cn(
            "h-full rounded-full transition-all duration-1000 ease-out shadow-sm",
            variantClasses[variant]
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
      {showLabel && (
        <div className="text-xs text-muted-foreground mt-1 text-right">
          {percentage.toFixed(1)}%
        </div>
      )}
    </div>
  );
}

export default AnimatedProgressBar;