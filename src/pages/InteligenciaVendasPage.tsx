import { Suspense, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Loading } from "@/pages/intelligence/shared";

const ForecastTab = lazy(() => import("@/pages/intelligence/ForecastTab"));
const DemandStockTab = lazy(() => import("@/pages/intelligence/DemandStockTab"));

const TABS = [
  { value: "previsao", label: "Previsão da meta", render: () => <ForecastTab /> },
  { value: "demanda", label: "Demanda × estoque", render: () => <DemandStockTab /> },
];

/** Central de inteligência comercial: previsão, demanda × estoque, briefing, carrinhos, funil, descontos. */
export default function InteligenciaVendasPage() {
  const [tab, setTab] = useState("previsao");
  return (
    <Tabs value={tab} onValueChange={setTab} className="w-full">
      <div className="px-3 sm:px-6 pt-3">
        <TabsList className="flex flex-wrap h-auto">
          {TABS.map((t) => <TabsTrigger key={t.value} value={t.value} className="text-xs">{t.label}</TabsTrigger>)}
        </TabsList>
      </div>
      {TABS.map((t) => (
        <TabsContent key={t.value} value={t.value} className="mt-0">
          {tab === t.value && <Suspense fallback={<Loading />}>{t.render()}</Suspense>}
        </TabsContent>
      ))}
    </Tabs>
  );
}
