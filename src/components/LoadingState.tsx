import { cn } from "@/lib/utils";

interface LoadingStateProps {
  size?: "sm" | "md" | "lg";
  text?: string;
  type?: "spinner" | "dots" | "skeleton" | "pulse";
  className?: string;
}

export function LoadingState({
  size = "md",
  text,
  type = "spinner",
  className
}: LoadingStateProps) {
  const sizeClasses = {
    sm: "w-4 h-4",
    md: "w-8 h-8",
    lg: "w-12 h-12",
  };

  const textClasses = {
    sm: "text-xs",
    md: "text-sm",
    lg: "text-base",
  };

  if (type === "dots") {
    return (
      <div className={cn("flex items-center justify-center gap-2", className)}>
        <div className={cn("flex space-x-1", sizeClasses[size])}>
          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "0ms" }} />
          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "150ms" }} />
          <div className="w-2 h-2 bg-primary rounded-full animate-bounce" style={{ animationDelay: "300ms" }} />
        </div>
        {text && <span className={cn("text-muted-foreground", textClasses[size])}>{text}</span>}
      </div>
    );
  }

  if (type === "skeleton") {
    return (
      <div className={cn("space-y-2", className)}>
        <div className="h-4 bg-muted rounded animate-pulse" />
        <div className="h-4 bg-muted rounded animate-pulse w-3/4" />
        <div className="h-4 bg-muted rounded animate-pulse w-1/2" />
        {text && <p className={cn("text-muted-foreground text-center", textClasses[size])}>{text}</p>}
      </div>
    );
  }

  if (type === "pulse") {
    return (
      <div className={cn("flex items-center justify-center", className)}>
        <div className={cn("bg-primary/20 rounded-full animate-pulse", sizeClasses[size])} />
        {text && <span className={cn("ml-2 text-muted-foreground", textClasses[size])}>{text}</span>}
      </div>
    );
  }

  // Default spinner
  return (
    <div className={cn("flex items-center justify-center", className)}>
      <div className={cn("border-2 border-muted border-t-primary rounded-full animate-spin", sizeClasses[size])} />
      {text && <span className={cn("ml-2 text-muted-foreground", textClasses[size])}>{text}</span>}
    </div>
  );
}

export default LoadingState;