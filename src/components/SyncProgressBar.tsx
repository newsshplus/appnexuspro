import { useSync } from "@/contexts/SyncContext";
import { cn } from "@/lib/utils";

const SyncProgressBar = () => {
  const { sync } = useSync();

  if (!sync.active) return null;

  return (
    <div className="fixed top-0 left-0 right-0 z-[100] pointer-events-none">
      {/* YouTube-style thin top bar */}
      <div className="h-[3px] w-full bg-transparent">
        <div
          className={cn(
            "h-full bg-primary transition-all ease-out",
            sync.progress < 100 ? "duration-700" : "duration-300 opacity-0"
          )}
          style={{ width: `${sync.progress}%` }}
        />
      </div>
      {/* Subtle info pill */}
      {sync.progress < 100 && (
        <div className="flex justify-center lg:justify-end px-2 sm:px-4 pt-[18px] lg:pt-1 pointer-events-auto">
          <div className="bg-card/95 backdrop-blur-sm border border-border rounded-md px-2.5 py-1 shadow-md flex items-center gap-2 max-w-[92vw]">
            <div className="w-1.5 h-1.5 rounded-full bg-primary animate-pulse shrink-0" />
            <span className="text-[10px] font-mono text-muted-foreground truncate">
              {sync.label}
              {sync.itemsProcessed > 0 && ` · ${sync.itemsProcessed.toLocaleString()} itens`}
              {` · ${Math.round(sync.progress)}%`}
            </span>
          </div>
        </div>
      )}

    </div>
  );
};

export default SyncProgressBar;
