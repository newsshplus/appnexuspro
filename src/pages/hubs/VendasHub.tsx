import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { FileBarChart, Target, Banknote, ShoppingCart, Send, ShieldCheck, Sparkles } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const RelatoriosPage = lazy(() => import("@/pages/RelatoriosPage"));
const MetasPage = lazy(() => import("@/pages/MetasPage"));
const RelatorioPagamentoPage = lazy(() => import("@/pages/RelatorioPagamentoPage"));
const PdvPropostasPage = lazy(() => import("@/pages/PdvPropostasPage"));
const PdvAprovacoesPage = lazy(() => import("@/pages/PdvAprovacoesPage"));
const InteligenciaVendasPage = lazy(() => import("@/pages/InteligenciaVendasPage"));
const AbandonedCartsPage = lazy(() => import("@/pages/AbandonedCartsPage"));

export default function VendasHub() {
  return (
    <HubTabs
      title="Vendas"
      description="Relatórios, metas, comissão e clientes em um só lugar."
      tabs={[
        { value: "relatorios", label: "Relatórios", description: "Acompanhe resultados e desempenho.", icon: FileBarChart, render: () => <RelatoriosPage /> },
        { value: "metas", label: "Metas", description: "Consulte objectivos e evolução.", icon: Target, render: () => <MetasPage /> },
        { value: "pagamento", label: "Pagamento", description: "Veja comissões e valores a pagar.", icon: Banknote, render: () => <RelatorioPagamentoPage /> },
        { value: "carrinhos", label: "Carrinhos", description: "Recupere oportunidades abandonadas.", icon: ShoppingCart, render: () => <AbandonedCartsPage /> },
        { value: "inteligencia", label: "Inteligência", description: "Explore análises e oportunidades de venda.", icon: Sparkles, render: () => <InteligenciaVendasPage /> },
        { value: "propostas", label: "Propostas PDV", description: "Consulte e acompanhe propostas comerciais.", icon: Send, render: () => <PdvPropostasPage /> },
        { value: "aprovacoes", label: "Aprovações", description: "Analise pedidos que aguardam decisão.", icon: ShieldCheck, render: () => <PdvAprovacoesPage /> },
      ]}
    />
  );
}
