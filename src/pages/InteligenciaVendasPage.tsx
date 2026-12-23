import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
const StockYieldTab = lazy(() => import("@/pages/intelligence/StockYieldTab"));
const DependenceTab = lazy(() => import("@/pages/intelligence/DependenceTab"));
const LeadSourceTab = lazy(() => import("@/pages/intelligence/LeadSourceTab"));
const SeasonClientsTab = lazy(() => import("@/pages/intelligence/SeasonClientsTab"));
const ReopenTab = lazy(() => import("@/pages/intelligence/ReopenTab"));
const FreightEffectTab = lazy(() => import("@/pages/intelligence/FreightEffectTab"));
const SpecialtyTab = lazy(() => import("@/pages/intelligence/SpecialtyTab"));
const PersistenceTab = lazy(() => import("@/pages/intelligence/PersistenceTab"));
const DroppedTab = lazy(() => import("@/pages/intelligence/DroppedTab"));
const OwnerlessTab = lazy(() => import("@/pages/intelligence/OwnerlessTab"));
const SplitOrdersTab = lazy(() => import("@/pages/intelligence/SplitOrdersTab"));
const DispatchTab = lazy(() => import("@/pages/intelligence/DispatchTab"));
const QuotePlanTab = lazy(() => import("@/pages/intelligence/QuotePlanTab"));
const SpeedTab = lazy(() => import("@/pages/intelligence/SpeedTab"));
const TroubleTab = lazy(() => import("@/pages/intelligence/TroubleTab"));
const BulkTab = lazy(() => import("@/pages/intelligence/BulkTab"));
const ReplaceTab = lazy(() => import("@/pages/intelligence/ReplaceTab"));
const NextWeeksTab = lazy(() => import("@/pages/intelligence/NextWeeksTab"));
const CheckupTab = lazy(() => import("@/pages/intelligence/CheckupTab"));
const TendersTab = lazy(() => import("@/pages/intelligence/TendersTab"));
const TrainingTab = lazy(() => import("@/pages/intelligence/TrainingTab"));
const VisitsTab = lazy(() => import("@/pages/intelligence/VisitsTab"));

const TABS: { value: string; group: string; label: string; admin?: boolean; render: () => JSX.Element }[] = [
  { value: "briefing", group: "Hoje", label: "Briefing de hoje", render: () => <BriefingTab /> },
  { value: "anormal", group: "Hoje", label: "Fora do normal", admin: true, render: () => <AnomalyTab /> },
  { value: "pauta", group: "Hoje", label: "Pauta da semana", admin: true, render: () => <AgendaTab /> },
  { value: "recuperacao", group: "Hoje", label: "Recuperação e vendas futuras", render: () => <RecoveryTab /> },
  { value: "previsao", group: "Hoje", label: "Previsão da meta", render: () => <ForecastTab /> },
  { value: "semanas", group: "Hoje", label: "Próximas 4 semanas", render: () => <NextWeeksTab /> },
  { value: "crescimento", group: "Gestão", label: "Crescimento", admin: true, render: () => <GrowthTab /> },
  { value: "dependencia", group: "Gestão", label: "Dependência", admin: true, render: () => <DependenceTab /> },
  { value: "previsao-produtos", group: "Produtos e estoque", label: "Previsão por produto", render: () => <ProductForecastTab /> },
  { value: "lucro", group: "Gestão", label: "Lucro real", admin: true, render: () => <RealProfitTab /> },
  { value: "canais", group: "Gestão", label: "Produto por canal", admin: true, render: () => <ChannelTab /> },
  { value: "caixa", group: "Gestão", label: "Caixa 90 dias", admin: true, render: () => <CashFlowTab /> },
  { value: "dolar", group: "Gestão", label: "Dólar", admin: true, render: () => <DollarTab /> },
  { value: "simulador", group: "Gestão", label: "Simulador", admin: true, render: () => <SimulatorTab /> },
  { value: "teste-preco", group: "Gestão", label: "Teste de preço", admin: true, render: () => <PriceTestTab /> },
  { value: "diario", group: "Gestão", label: "Diário de decisões", admin: true, render: () => <DecisionLogTab /> },
  { value: "demanda", group: "Produtos e estoque", label: "Demanda × estoque", render: () => <DemandStockTab /> },
  { value: "rendimento", group: "Produtos e estoque", label: "Rendimento do estoque", admin: true, render: () => <StockYieldTab /> },
  { value: "parado", group: "Produtos e estoque", label: "Estoque parado", render: () => <IdleStockTab /> },
  { value: "lancamentos", group: "Produtos e estoque", label: "Lançamentos", render: () => <LaunchTab /> },
  { value: "queda", group: "Produtos e estoque", label: "Produtos em queda", render: () => <LosingProductsTab /> },
  { value: "abc", group: "Produtos e estoque", label: "Curva ABC", render: () => <AbcTab /> },
  { value: "juntos", group: "Vender mais", label: "Vendem juntos", render: () => <PairsTab /> },
  { value: "sazonais", group: "Produtos e estoque", label: "Sazonais", render: () => <SeasonTab /> },
  { value: "buscas", group: "Produtos e estoque", label: "Buscas", render: () => <SearchMissesTab /> },
  { value: "horario", group: "Atendimento", label: "Melhor horário e escala", render: () => <ContactTimeTab /> },
  { value: "leads", group: "Vender mais", label: "Leads quentes", render: () => <HotLeadsTab /> },
  { value: "origem", group: "Atendimento", label: "Origem dos contatos", render: () => <LeadSourceTab /> },
  { value: "parecidos", group: "Vender mais", label: "Clientes parecidos", render: () => <LookalikeTab /> },
  { value: "reposicao", group: "Vender mais", label: "Reposição", render: () => <RefillTab /> },
  { value: "visitas", group: "Vender mais", label: "Visitas", render: () => <VisitsTab /> },
  { value: "regiao", group: "Gestão", label: "Nova região", admin: true, render: () => <NewRegionTab /> },
  { value: "indicacao", group: "Vender mais", label: "Indicação e parceiros", render: () => <ReferralTab /> },
  { value: "epoca", group: "Vender mais", label: "Clientes da época", render: () => <SeasonClientsTab /> },
  { value: "reabrir", group: "Vender mais", label: "Orçamentos para reabrir", render: () => <ReopenTab /> },
  { value: "deixou", group: "Vender mais", label: "Deixou de levar", render: () => <DroppedTab /> },
  { value: "picadas", group: "Vender mais", label: "Compras picadas", render: () => <SplitOrdersTab /> },
  { value: "sem-dono", group: "Vender mais", label: "Carteira sem dono", admin: true, render: () => <OwnerlessTab /> },
  { value: "trocar", group: "Vender mais", label: "Hora de trocar", render: () => <ReplaceTab /> },
  { value: "quantidade", group: "Vender mais", label: "Compra em quantidade", render: () => <BulkTab /> },
  { value: "problema", group: "Vender mais", label: "Cliente que teve problema", render: () => <TroubleTab /> },
  { value: "empresas-novas", group: "Vender mais", label: "Empresas recém-abertas", render: () => <NewCompaniesTab /> },
  { value: "licitacoes", group: "Vender mais", label: "Licitações", render: () => <TendersTab /> },
  { value: "conta", group: "Atendimento", label: "Quantos orçamentos fazer", render: () => <QuotePlanTab /> },
  { value: "despacho", group: "Atendimento", label: "Despacho parado", admin: true, render: () => <DispatchTab /> },
  { value: "demora", group: "Atendimento", label: "Demora e venda", admin: true, render: () => <SpeedTab /> },
  { value: "insistir", group: "Atendimento", label: "Quantas vezes insistir", render: () => <PersistenceTab /> },
  { value: "especialistas", group: "Atendimento", label: "Quem vende melhor o quê", admin: true, render: () => <SpecialtyTab /> },
  { value: "frete", group: "Atendimento", label: "Frete e fechamento", render: () => <FreightEffectTab /> },
  { value: "treino", group: "Atendimento", label: "Treino de vendas", render: () => <TrainingTab /> },
  { value: "carrinhos", group: "Vender mais", label: "Carrinhos prioritários", render: () => <CartsPriorityTab /> },
  { value: "naopagos", group: "Vender mais", label: "Pedidos sem pagamento", render: () => <UnpaidOrdersTab /> },
  { value: "conferir", group: "Gestão", label: "Conferir pedidos", admin: true, render: () => <SuspiciousTab /> },
  { value: "retencao", group: "Vender mais", label: "Clientes que voltam", render: () => <RetentionTab /> },
  { value: "funil", group: "Atendimento", label: "Funil e respostas", render: () => <FunnelTab /> },
  { value: "respostas", group: "Atendimento", label: "Respostas que vendem", render: () => <WinningRepliesTab /> },
  { value: "objecoes", group: "Atendimento", label: "Perguntas e objeções", render: () => <ObjectionsTab /> },
  { value: "cancelamentos", group: "Gestão", label: "Cancelamentos", admin: true, render: () => <CancellationsTab /> },
  { value: "margem", group: "Gestão", label: "Margem", admin: true, render: () => <MarginTab /> },
  { value: "descontos", group: "Atendimento", label: "Descontos", render: () => <DiscountTab /> },
  { value: "conferencia", group: "Gestão", label: "Conferir as análises", admin: true, render: () => <CheckupTab /> },
  { value: "qualidade", group: "Gestão", label: "Qualidade dos dados", admin: true, render: () => <DataQualityTab /> },
];

const GROUPS = ["Hoje", "Vender mais", "Atendimento", "Produtos e estoque", "Gestão"];
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Central de inteligência comercial: previsão, demanda × estoque, briefing, carrinhos, funil, descontos. */
export default function InteligenciaVendasPage() {
  const [params] = useSearchParams();
  const { isAdmin } = useAuth();
  const tabs = TABS.filter((t) => isAdmin || !t.admin);
  const asked = params.get("painel");
  const [tab, setTab] = useState(tabs.some((t) => t.value === asked) ? asked! : "briefing");
  const [q, setQ] = useState("");
  // Um atalho pode trocar o painel com a página já aberta.
  useEffect(() => { if (asked && TABS.some((t) => t.value === asked && (isAdmin || !t.admin))) setTab(asked); }, [asked, isAdmin]);
  const group = tabs.find((t) => t.value === tab)?.group ?? GROUPS[0], term = plain(q.trim());
  const found = term ? tabs.filter((t) => plain(`${t.label} ${t.group}`).includes(term)) : [];
  const open = (v: string) => { setTab(v); setQ(""); };
  return (
    <Tabs value={tab} onValueChange={open} className="w-full">
      <div className="space-y-2 px-3 pt-3 sm:px-6">
        <div className="flex gap-2">
          <select aria-label="Escolher análise" className="h-10 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm font-semibold sm:hidden" value={tab} onChange={(e) => open(e.target.value)}>
            {GROUPS.map((g) => <optgroup key={g} label={g}>{tabs.filter((t) => t.group === g).map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}</optgroup>)}
          </select>
          <Input aria-label="Procurar análise" type="search" className="h-10 w-32 shrink-0 sm:w-64" placeholder="Procurar..." value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && found[0]) open(found[0].value); }} />
          <div className="hidden flex-wrap items-center gap-1.5 sm:flex">{GROUPS.filter((g) => tabs.some((t) => t.group === g)).map((g) => <Button key={g} size="sm" variant={g === group && !term ? "default" : "outline"} onClick={() => open(tabs.find((t) => t.group === g)!.value)}>{g}</Button>)}</div>
        </div>
        {term && (found.length ? <div className="flex flex-wrap gap-1.5">{found.map((t) => <Button key={t.value} size="sm" variant="outline" onClick={() => open(t.value)}>{t.label}</Button>)}</div> : <p className="text-xs text-muted-foreground">Nenhuma análise com esse nome.</p>)}
        {!term && <TabsList className="hidden h-auto flex-wrap justify-start sm:flex">
          {tabs.filter((t) => t.group === group).map((t) => <TabsTrigger key={t.value} value={t.value} className="text-xs">{t.label}</TabsTrigger>)}
        </TabsList>}
      </div>
      {tabs.map((t) => (
        <TabsContent key={t.value} value={t.value} className="mt-0">
          {tab === t.value && <Suspense fallback={<Loading />}>{t.render()}</Suspense>}
        </TabsContent>
      ))}
    </Tabs>
  );
}
