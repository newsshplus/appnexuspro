import { cn } from "@/lib/utils";

interface SmartTooltipProps {
  content: string;
  children: React.ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  className?: string;
}

export function SmartTooltip({
  content,
  children,
  position = "top",
  className
}: SmartTooltipProps) {
  const positionClasses = {
    top: "bottom-full left-1/2 -translate-x-1/2 mb-2",
    bottom: "top-full left-1/2 -translate-x-1/2 mt-2",
    left: "right-full top-1/2 -translate-y-1/2 mr-2",
    right: "left-full top-1/2 -translate-y-1/2 ml-2",
  };

  return (
    <div className={cn("relative inline-block group", className)}>
      {children}
      <div className={cn(
        "absolute z-50 px-3 py-2 text-xs bg-foreground text-background rounded-lg shadow-lg",
        "opacity-0 invisible group-hover:opacity-100 group-hover:visible",
        "transition-all duration-200 pointer-events-none whitespace-nowrap",
        positionClasses[position]
      )}>
        {content}
      </div>
    </div>
  );
}

export default SmartTooltip;