import { AlertCircle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface ErrorStateProps {
  title?: string;
  description: string;
  onRetry?: () => void;
  className?: string;
}

export function ErrorState({ title = "Não foi possível carregar", description, onRetry, className }: ErrorStateProps) {
  return (
    <div className={cn("flex min-h-48 flex-col items-center justify-center rounded-xl border border-destructive/25 bg-destructive/5 px-6 py-8 text-center", className)} role="alert">
      <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-destructive/10 text-destructive">
        <AlertCircle className="h-5 w-5" aria-hidden="true" />
      </span>
      <h3 className="text-sm font-semibold text-foreground">{title}</h3>
      <p className="mt-1 max-w-md text-sm leading-6 text-muted-foreground">{description}</p>
      {onRetry && <Button className="mt-4" variant="outline" size="sm" onClick={onRetry}><RefreshCw className="mr-2 h-4 w-4" />Tentar novamente</Button>}
    </div>
  );
}

export default ErrorState;
