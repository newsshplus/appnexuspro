import { cn } from "@/lib/utils";

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: {
    label: string;
    onClick: () => void;
    variant?: "default" | "outline" | "ghost";
  };
  className?: string;
  animation?: "fade-in-up" | "scale-in" | "fade-in";
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  animation = "fade-in-up"
}: EmptyStateProps) {
  return (
    <div className={cn(
      "flex flex-col items-center justify-center text-center py-12 px-4 animate-fade-in-up",
      className
    )}>
      {icon && (
        <div className={cn("w-16 h-16 rounded-full bg-muted/50 flex items-center justify-center mx-auto mb-4 opacity-60", {
          "animate-bounce-subtle": animation === "fade-in-up"
        })}>
          {icon}
        </div>
      )}
      <h3 className="text-lg font-semibold text-foreground mb-2">{title}</h3>
      <p className="text-sm text-muted-foreground max-w-xs mx-auto mb-6 leading-relaxed">
        {description}
      </p>
      {action && (
        <button
          onClick={action.onClick}
          className={cn(
            "inline-flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all duration-200 hover-lift",
            action.variant === "outline"
              ? "border border-border bg-transparent hover:bg-secondary"
              : action.variant === "ghost"
                ? "bg-transparent hover:bg-secondary"
                : "bg-primary text-primary-foreground hover:bg-primary/90"
          )}
        >
          {action.label}
        </button>
      )}
    </div>
  );
}

export default EmptyState;