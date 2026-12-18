import { useSync } from "@/contexts/SyncContext";
import { cn } from "@/lib/utils";
import { RefreshCw, CheckCircle2, XCircle, Loader2 } from "lucide-react";

const SyncProgressBar = () => {
  const { sync } = useSync();

  if (!sync.active) return null;

  const isComplete = sync.progress >= 100;
  const status = sync.itemsProcessed > 0 ? "running" : "starting";

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] pointer-events-none animate-fade-in">
      {/* YouTube-style thin top bar */}
      <div className="h-[3px] w-full bg-transparent">
        <div
          className={cn(
            "h-full transition-all ease-out",
            isComplete ? "bg-chart-up duration-300" : "bg-primary duration-700"
          )}
          style={{ width: `${sync.progress}%` }}
        />
      </div>

      {/* Subtle info pill - top right, doesn't block navigation */}
      <div className="fixed inset-x-0 bottom-20 sm:bottom-auto sm:top-[3px] flex justify-center sm:justify-end px-3 sm:px-4 sm:pt-2 pointer-events-none">
        <div className={cn(
          "bg-card/95 backdrop-blur-md border rounded-full shadow-lg flex items-center gap-2 px-3 py-1.5 max-w-[280px] transition-all duration-300",
          isComplete ? "border-chart-up/30" : "border-primary/30"
        )}>
          {/* Status icon */}
          <div className="shrink-0">
            {isComplete ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-chart-up" />
            ) : (
              <Loader2 className="w-3.5 h-3.5 text-primary animate-spin" />
            )}
          </div>

          {/* Label */}
          <div className="flex-1 min-w-0">
            <p className="text-[10px] font-mono font-medium text-foreground truncate leading-tight">
              {sync.label || "Sincronizando"}
            </p>
            <div className="flex items-center gap-1.5 mt-0.5">
              {/* Mini progress bar */}
              <div className="flex-1 h-1 bg-muted rounded-full overflow-hidden">
                <div
                  className={cn(
                    "h-full rounded-full transition-all ease-out",
                    isComplete ? "bg-chart-up duration-300" : "bg-primary duration-700"
                  )}
                  style={{ width: `${sync.progress}%` }}
                />
              </div>
              <span className={cn(
                "text-[9px] font-mono font-bold shrink-0",
                isComplete ? "text-chart-up" : "text-primary"
              )}>
                {Math.round(sync.progress)}%
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default SyncProgressBar;