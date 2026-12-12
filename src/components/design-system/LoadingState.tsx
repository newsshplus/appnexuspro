import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

interface LoadingStateProps {
  label?: string;
  className?: string;
}

export function LoadingState({ label = "A carregar…", className }: LoadingStateProps) {
  return (
    <div className={cn("flex min-h-40 items-center justify-center gap-3 text-sm text-muted-foreground", className)} role="status" aria-live="polite">
      <LoaderCircle className="h-5 w-5 animate-spin text-primary" aria-hidden="true" />
      <span>{label}</span>
    </div>
  );
}

export default LoadingState;
