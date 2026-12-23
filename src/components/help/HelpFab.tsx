import { lazy, Suspense, useState } from "react";
import { useLocation } from "react-router-dom";
import { HelpCircle } from "lucide-react";
import { cn } from "@/lib/utils";

// O manual só é baixado quando alguém pede ajuda.
const HelpCenter = lazy(() => import("./HelpCenter"));

export function HelpFab() {
  const [open, setOpen] = useState(false), [used, setUsed] = useState(false);
  const location = useLocation();

  // Hide on login
  if (location.pathname === "/login") return null;

  return (
    <>
      <button
        onClick={() => { setUsed(true); setOpen(true); }}
        aria-label="Abrir central de ajuda"
        className={cn(
          "fixed bottom-6 right-6 z-40",
          "h-11 w-11 rounded-full",
          "bg-primary text-primary-foreground",
          "shadow-lg shadow-primary/25",
          "flex items-center justify-center",
          "hover:scale-105 hover:shadow-xl transition-all duration-200",
          "border border-primary/20"
        )}
        title="Central de Ajuda"
      >
        <HelpCircle className="w-5 h-5" />
      </button>
      {used && <Suspense fallback={null}><HelpCenter open={open} onOpenChange={setOpen} /></Suspense>}
    </>
  );
}
