import { Suspense, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { useAuth } from "@/hooks/useAuth";
import { Loading } from "@/pages/intelligence/shared";

const BriefingTab = lazy(() => import("@/pages/intelligence/BriefingTab"));
const RecoveryTab = lazy(() => import("@/pages/intelligence/RecoveryTab"));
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
const WinningRepliesTab = lazy(() => import("@/pages/intelligence/WinningRepliesTab"));
const MarginTab = lazy(() => import("@/pages/intelligence/MarginTab"));
const LookalikeTab = lazy(() => import("@/pages/intelligence/LookalikeTab"));
const ReferralTab = lazy(() => import("@/pages/intelligence/ReferralTab"));
const UnpaidOrdersTab = lazy(() => import("@/pages/intelligence/UnpaidOrdersTab"));
const RetentionTab = lazy(() => import("@/pages/intelligence/RetentionTab"));
const IdleStockTab = lazy(() => import("@/pages/intelligence/IdleStockTab"));
const DemandStockTab = lazy(() => import("@/pages/intelligence/DemandStockTab"));

const GrowthTab = lazy(() => import("@/pages/intelligence/GrowthTab"));
const ProductForecastTab = lazy(() => import("@/pages/intelligence/ProductForecastTab"));
const CancellationsTab = lazy(() => import("@/pages/intelligence/CancellationsTab"));
const LosingProductsTab = lazy(() => import("@/pages/intelligence/LosingProductsTab"));
const SimulatorTab = lazy(() => import("@/pages/intelligence/SimulatorTab"));
const DataQualityTab = lazy(() => import("@/pages/intelligence/DataQualityTab"));
const RealProfitTab = lazy(() => import("@/pages/intelligence/RealProfitTab"));
const ChannelTab = lazy(() => import("@/pages/intelligence/ChannelTab"));
const SuspiciousTab = lazy(() => import("@/pages/intelligence/SuspiciousTab"));
const CashFlowTab = lazy(() => import("@/pages/intelligence/CashFlowTab"));
const PriceTestTab = lazy(() => import("@/pages/intelligence/PriceTestTab"));
const DecisionLogTab = lazy(() => import("@/pages/intelligence/DecisionLogTab"));

const AnomalyTab = lazy(() => import("@/pages/intelligence/AnomalyTab"));
const AgendaTab = lazy(() => import("@/pages/intelligence/AgendaTab"));
const DollarTab = lazy(() => import("@/pages/intelligence/DollarTab"));
const LaunchTab = lazy(() => import("@/pages/intelligence/LaunchTab"));

const RefillTab = lazy(() => import("@/pages/intelligence/RefillTab"));
const NewRegionTab = lazy(() => import("@/pages/intelligence/NewRegionTab"));
const NewCompaniesTab = lazy(() => import("@/pages/intelligence/NewCompaniesTab"));
const TendersTab = lazy(() => import("@/pages/intelligence/TendersTab"));
const TrainingTab = lazy(() => import("@/pages/intelligence/TrainingTab"));
const VisitsTab = lazy(() => import("@/pages/intelligence/VisitsTab"));

const TABS: { value: string; label: string; admin?: boolean; render: () => JSX.Element }[] = [
  { value: "briefing", label: "Briefing de hoje", render: () => <BriefingTab /> },
  { value: "anormal", label: "Fora do normal", admin: true, render: () => <AnomalyTab /> },
  { value: "pauta", label: "Pauta da semana", admin: true, render: () => <AgendaTab /> },
  { value: "recuperacao", label: "Recuperação e vendas futuras", render: () => <RecoveryTab /> },
  { value: "previsao", label: "Previsão da meta", render: () => <ForecastTab /> },
  { value: "crescimento", label: "Crescimento", admin: true, render: () => <GrowthTab /> },
  { value: "previsao-produtos", label: "Previsão por produto", render: () => <ProductForecastTab /> },
  { value: "lucro", label: "Lucro real", admin: true, render: () => <RealProfitTab /> },
  { value: "canais", label: "Produto por canal", admin: true, render: () => <ChannelTab /> },
  { value: "caixa", label: "Caixa 90 dias", admin: true, render: () => <CashFlowTab /> },
  { value: "dolar", label: "Dólar", admin: true, render: () => <DollarTab /> },
  { value: "simulador", label: "Simulador", admin: true, render: () => <SimulatorTab /> },
  { value: "teste-preco", label: "Teste de preço", admin: true, render: () => <PriceTestTab /> },
  { value: "diario", label: "Diário de decisões", admin: true, render: () => <DecisionLogTab /> },
  { value: "demanda", label: "Demanda × estoque", render: () => <DemandStockTab /> },
  { value: "parado", label: "Estoque parado", render: () => <IdleStockTab /> },
  { value: "lancamentos", label: "Lançamentos", render: () => <LaunchTab /> },
  { value: "queda", label: "Produtos em queda", render: () => <LosingProductsTab /> },
  { value: "abc", label: "Curva ABC", render: () => <AbcTab /> },
  { value: "juntos", label: "Vendem juntos", render: () => <PairsTab /> },
  { value: "sazonais", label: "Sazonais", render: () => <SeasonTab /> },
  { value: "buscas", label: "Buscas", render: () => <SearchMissesTab /> },
  { value: "horario", label: "Melhor horário", render: () => <ContactTimeTab /> },
  { value: "leads", label: "Leads quentes", render: () => <HotLeadsTab /> },
  { value: "parecidos", label: "Clientes parecidos", render: () => <LookalikeTab /> },
  { value: "reposicao", label: "Reposição", render: () => <RefillTab /> },
  { value: "visitas", label: "Visitas", render: () => <VisitsTab /> },
  { value: "regiao", label: "Nova região", admin: true, render: () => <NewRegionTab /> },
  { value: "indicacao", label: "Indicação e parceiros", render: () => <ReferralTab /> },
  { value: "empresas-novas", label: "Empresas recém-abertas", render: () => <NewCompaniesTab /> },
  { value: "licitacoes", label: "Licitações", render: () => <TendersTab /> },
  { value: "treino", label: "Treino de vendas", render: () => <TrainingTab /> },
  { value: "carrinhos", label: "Carrinhos prioritários", render: () => <CartsPriorityTab /> },
  { value: "naopagos", label: "Pedidos sem pagamento", render: () => <UnpaidOrdersTab /> },
  { value: "conferir", label: "Conferir pedidos", admin: true, render: () => <SuspiciousTab /> },
  { value: "retencao", label: "Clientes que voltam", render: () => <RetentionTab /> },
  { value: "funil", label: "Funil e respostas", render: () => <FunnelTab /> },
  { value: "respostas", label: "Respostas que vendem", render: () => <WinningRepliesTab /> },
  { value: "objecoes", label: "Perguntas e objeções", render: () => <ObjectionsTab /> },
  { value: "cancelamentos", label: "Cancelamentos", admin: true, render: () => <CancellationsTab /> },
  { value: "margem", label: "Margem", admin: true, render: () => <MarginTab /> },
  { value: "descontos", label: "Descontos", render: () => <DiscountTab /> },
  { value: "qualidade", label: "Qualidade dos dados", admin: true, render: () => <DataQualityTab /> },
];

/** Central de inteligência comercial: previsão, demanda × estoque, briefing, carrinhos, funil, descontos. */
export default function InteligenciaVendasPage() {
  const [params] = useSearchParams();
  const { isAdmin } = useAuth();
  const tabs = TABS.filter((t) => isAdmin || !t.admin);
  const asked = params.get("painel");
  const [tab, setTab] = useState(tabs.some((t) => t.value === asked) ? asked! : "briefing");
  return (
    <Tabs value={tab} onValueChange={setTab} className="w-full">
      <div className="px-3 sm:px-6 pt-3">
        <select aria-label="Escolher análise" className="h-10 w-full rounded-md border bg-background px-2 text-sm font-semibold sm:hidden" value={tab} onChange={(e) => setTab(e.target.value)}>
          {tabs.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <TabsList className="hidden h-auto flex-wrap sm:flex">
          {tabs.map((t) => <TabsTrigger key={t.value} value={t.value} className="text-xs">{t.label}</TabsTrigger>)}
        </TabsList>
      </div>
      {tabs.map((t) => (
        <TabsContent key={t.value} value={t.value} className="mt-0">
          {tab === t.value && <Suspense fallback={<Loading />}>{t.render()}</Suspense>}
        </TabsContent>
      ))}
    </Tabs>
  );
}
