import { Suspense, useMemo } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { useSearchParams } from "react-router-dom";
import {
  BarChart3, ShoppingCart, Users, Package, TrendingUp, Gauge, Loader2,
  AlertTriangle
} from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import { BreadcrumbNav } from "@/components/BreadcrumbNav";

const EcommerceDashboard = lazy(() => import("@/components/EcommerceDashboard"));
const AdvancedBIPage = lazy(() => import("@/pages/AdvancedBIPage"));

const SUBS = [
  { value: "auditoria",    label: "Auditoria",          icon: BarChart3 },
  { value: "ruptura",      label: "Auditoria Ruptura",  icon: AlertTriangle },
  { value: "visao",        label: "Visão Geral",        icon: Gauge },
  { value: "checkout",     label: "Checkout Health",    icon: ShoppingCart },
  { value: "clientes",     label: "Clientes RFM",       icon: Users },
  { value: "estoque",      label: "Estoque Preditivo",  icon: Package },
  { value: "concorrentes", label: "Monitor de Preços",  icon: TrendingUp },
] as const;

type SubValue = typeof SUBS[number]["value"];

export default function EcommerceUnified() {
  const [searchParams, setSearchParams] = useSearchParams();
  const requested = (searchParams.get("sub") as SubValue) || "auditoria";
  const current: SubValue = SUBS.find(s => s.value === requested)?.value ?? "auditoria";

  const setSub = (value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("sub", value);
    setSearchParams(next, { replace: true });
  };

  const content = useMemo(() => {
    if (current === "auditoria") return <EcommerceDashboard initialTab="health" />;
    if (current === "ruptura") return <EcommerceDashboard initialTab="ruptura" />;
    if (current === "visao") return <EcommerceDashboard initialTab="overview" />;
    // remaining subs are handled by AdvancedBIPage internal tabs
    return <AdvancedBIPage key={current} />;
  }, [current]);

  return (
    <div className="px-3 sm:px-4 md:px-8 pb-8">
      <div className="mb-3 sm:mb-4">
        <BreadcrumbNav
          className="mb-1"
          items={[
            { label: "Operações", href: "/operacoes" },
            { label: "E-commerce" },
            { label: SUBS.find((s) => s.value === current)?.label ?? "" },
          ]}
        />
        <h2 className="text-base sm:text-lg font-semibold tracking-tight text-foreground">E-commerce (Magento)</h2>
        <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5">
          Painel unificado — visão geral IA, auditoria, checkout, clientes, estoque, preços e relatórios.
        </p>
      </div>

      <Tabs value={current} onValueChange={setSub} className="w-full">
        <div className="relative fade-edges-x mb-4">
          <TabsList className="h-9 bg-muted/40 p-1 rounded-lg overflow-x-auto scrollbar-hide flex w-full lg:w-auto snap-x snap-mandatory">
            {SUBS.map(s => {
              const Icon = s.icon;
              return (
                <TabsTrigger
                  key={s.value}
                  value={s.value}
                  className={cn(
                    "text-[11.5px] sm:text-[12px] font-medium px-2.5 h-7 rounded-md whitespace-nowrap snap-start shrink-0",
                    "data-[state=active]:bg-background data-[state=active]:shadow-sm"
                  )}
                >
                  <Icon className="w-3.5 h-3.5 mr-1.5 shrink-0" />
                  {s.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </div>
      </Tabs>


      <div key={current} className="animate-in fade-in-50 duration-200">
        <Suspense fallback={
          <div className="flex items-center justify-center py-24">
            <Loader2 className="w-6 h-6 animate-spin text-primary" />
          </div>
        }>
          {content}
        </Suspense>
      </div>
    </div>
  );
}
