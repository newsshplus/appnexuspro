import { Suspense, useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Loading } from "@/pages/intelligence/shared";

const BriefingTab = lazy(() => import("@/pages/intelligence/BriefingTab"));
const ForecastTab = lazy(() => import("@/pages/intelligence/ForecastTab"));
const CartsPriorityTab = lazy(() => import("@/pages/intelligence/CartsPriorityTab"));
const FunnelTab = lazy(() => import("@/pages/intelligence/FunnelTab"));
const DiscountTab = lazy(() => import("@/pages/intelligence/DiscountTab"));
const AbcTab = lazy(() => import("@/pages/intelligence/AbcTab"));
const HotLeadsTab = lazy(() => import("@/pages/intelligence/HotLeadsTab"));
const ObjectionsTab = lazy(() => import("@/pages/intelligence/ObjectionsTab"));
const PairsTab = lazy(() => import("@/pages/intelligence/PairsTab"));
const SeasonTab = lazy(() => import("@/pages/intelligence/SeasonTab"));
const ContactTimeTab = lazy(() => import("@/pages/intelligence/ContactTimeTab"));
const SearchMissesTab = lazy(() => import("@/pages/intelligence/SearchMissesTab"));
const DemandStockTab = lazy(() => import("@/pages/intelligence/DemandStockTab"));

const TABS = [
  { value: "briefing", label: "Briefing de hoje", render: () => <BriefingTab /> },
  { value: "previsao", label: "Previsão da meta", render: () => <ForecastTab /> },
  { value: "demanda", label: "Demanda × estoque", render: () => <DemandStockTab /> },
  { value: "abc", label: "Curva ABC", render: () => <AbcTab /> },
  { value: "juntos", label: "Vendem juntos", render: () => <PairsTab /> },
  { value: "sazonais", label: "Sazonais", render: () => <SeasonTab /> },
  { value: "buscas", label: "Buscas sem resultado", render: () => <SearchMissesTab /> },
  { value: "horario", label: "Melhor horário", render: () => <ContactTimeTab /> },
  { value: "leads", label: "Leads quentes", render: () => <HotLeadsTab /> },
  { value: "carrinhos", label: "Carrinhos prioritários", render: () => <CartsPriorityTab /> },
  { value: "funil", label: "Funil e respostas", render: () => <FunnelTab /> },
  { value: "objecoes", label: "Perguntas e objeções", render: () => <ObjectionsTab /> },
  { value: "descontos", label: "Descontos", render: () => <DiscountTab /> },
];

/** Central de inteligência comercial: previsão, demanda × estoque, briefing, carrinhos, funil, descontos. */
export default function InteligenciaVendasPage() {
  const [tab, setTab] = useState("briefing");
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
