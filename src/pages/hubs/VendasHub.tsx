import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Briefcase, CalendarCheck, ContactRound, FileClock, Gauge, TrendingDown, MessageSquare, Phone, UserSearch } from "lucide-react";
import { FileBarChart, Target, Banknote, ShoppingCart, Send, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { HubTabs } from "@/components/hubs/HubTabs";

const RelatoriosPage = lazy(() => import("@/pages/RelatoriosPage"));
const MetasPage = lazy(() => import("@/pages/MetasPage"));
const RelatorioPagamentoPage = lazy(() => import("@/pages/RelatorioPagamentoPage"));
const PdvPropostasPage = lazy(() => import("@/pages/PdvPropostasPage"));
const PdvAprovacoesPage = lazy(() => import("@/pages/PdvAprovacoesPage"));
const InteligenciaVendasPage = lazy(() => import("@/pages/InteligenciaVendasPage"));
const AbandonedCartsPage = lazy(() => import("@/pages/AbandonedCartsPage"));
const WhatsAppInboxPage = lazy(() => import("@/pages/WhatsAppInboxPage"));
const Customer360Panel = lazy(() => import("@/components/Customer360Panel"));
const SellerPerformancePanel = lazy(() => import("@/components/SellerPerformancePanel"));
const ChurnRiskPanel = lazy(() => import("@/components/ChurnRiskPanel"));
const CustomerQualityPanel = lazy(() => import("@/components/CustomerQualityPanel"));
const QuoteChasePanel = lazy(() => import("@/components/QuoteChasePanel"));
const OwnerPanel = lazy(() => import("@/components/OwnerPanel"));
const MyDayPanel = lazy(() => import("@/components/MyDayPanel"));
const TelephonyPage = lazy(() => import("@/pages/TelephonyPage"));

export default function VendasHub() {
  const { isAdmin } = useAuth();
  return (
    <HubTabs
      title="Vendas"
      description="Relatórios, metas, comissão e clientes em um só lugar."
      tabs={[
        { value: "meu-dia", label: "Meu dia", description: "O que está pendente com você agora.", icon: CalendarCheck, render: () => <MyDayPanel /> },
        { value: "painel-dono", label: "Painel do dono", description: "Mês, próximos meses e o que pede decisão, em uma tela.", icon: Briefcase, hidden: !isAdmin, render: () => <OwnerPanel /> },
        { value: "atendimento", label: "Mensagens", description: "Atenda os clientes pelo WhatsApp e outros canais.", icon: MessageSquare, render: () => <WhatsAppInboxPage /> },
        { value: "chamadas", label: "Chamadas", description: "Receba e efectue chamadas dos clientes.", icon: Phone, render: () => <TelephonyPage workspaceOnly /> },
        { value: "cliente-360", label: "Cliente 360", description: "Tudo sobre um cliente em uma tela.", icon: UserSearch, render: () => <Customer360Panel /> },
        { value: "desempenho", label: "Desempenho", description: "Ligações, resposta e leads perdidos por vendedor.", icon: Gauge, hidden: !isAdmin, render: () => <SellerPerformancePanel /> },
        { value: "clientes-risco", label: "Clientes em risco", description: "Clientes que pararam de comprar.", icon: TrendingDown, render: () => <ChurnRiskPanel /> },
        { value: "cadastros", label: "Cadastros", description: "Clientes sem contato, com telefone inválido ou duplicados.", icon: ContactRound, hidden: !isAdmin, render: () => <CustomerQualityPanel /> },
        { value: "cobrar-orcamentos", label: "Cobrar orçamentos", description: "Propostas enviadas e sem pagamento.", icon: FileClock, render: () => <QuoteChasePanel /> },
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
