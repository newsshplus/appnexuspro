import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Smartphone, BarChart3, BellRing, Star, FlaskConical, Globe, Phone, Settings2, Users } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";
import { useAuth } from "@/hooks/useAuth";

const WhatsAppInboxesManager = lazy(() => import("@/components/WhatsAppInboxesManager"));
const WhatsAppTeamsPage = lazy(() => import("@/pages/WhatsAppTeamsPage"));
const WhatsAppChatbotTestPage = lazy(() => import("@/pages/WhatsAppChatbotTestPage"));
const WhatsAppMetricsPage = lazy(() => import("@/pages/WhatsAppMetricsPage"));
const SiteChatSettings = lazy(() => import("@/components/SiteChatSettings"));
const ProductWaitlistPanel = lazy(() => import("@/components/ProductWaitlistPanel"));
const DailyDigestSettings = lazy(() => import("@/components/DailyDigestSettings"));
const CustomerAppSettings = lazy(() => import("@/components/CustomerAppSettings"));
const PostsalePanel = lazy(() => import("@/components/PostsalePanel"));
const TelephonyPage = lazy(() => import("@/pages/TelephonyPage"));

/** Unifica a configuração do atendimento (caixas, equipas, simulador, métricas e telefonia) num só menu. */
export default function AtendimentoHub() {
  const { isAdmin, isSuperAdmin } = useAuth();
  return (
    <HubTabs
      title="WhatsApp e Atendimento"
      description="Caixas, equipas e filas, chatbot, métricas e telefonia."
      tabs={[
        { value: "metricas", label: "Métricas", description: "Desempenho do atendimento.", icon: BarChart3, render: () => <WhatsAppMetricsPage /> },
        { value: "caixas", label: "Caixas", description: "Caixas de entrada, chatbot, follow-up e disparos.", icon: Settings2, hidden: !isSuperAdmin, render: () => <WhatsAppInboxesManager /> },
        { value: "equipas", label: "Equipas e Filas", description: "Setores, atendentes e prazos do bolsão.", icon: Users, hidden: !isAdmin, render: () => <WhatsAppTeamsPage /> },
        { value: "simulador", label: "Simulador", description: "Teste o chatbot sem enviar mensagens.", icon: FlaskConical, hidden: !isAdmin, render: () => <WhatsAppChatbotTestPage /> },
        { value: "lista-espera", label: "Lista de espera", description: "Clientes esperando produto sem estoque.", icon: BellRing, render: () => <ProductWaitlistPanel /> },
        { value: "resumo-diario", label: "Resumo diário", description: "Resumo do gestor no WhatsApp e chamadas perdidas.", icon: BellRing, hidden: !isAdmin, render: () => <DailyDigestSettings /> },
        { value: "pos-venda", label: "Pós-venda", description: "Notas e comentários dos clientes.", icon: Star, hidden: !isAdmin, render: () => <PostsalePanel /> },
        { value: "app-cliente", label: "App do cliente", description: "Aplicativo da loja: pedidos, compras e notificações.", icon: Smartphone, hidden: !isAdmin, render: () => <CustomerAppSettings /> },
        { value: "chat-site", label: "Chat do site", description: "Chat de vendas com IA para o site Magento.", icon: Globe, hidden: !isAdmin, render: () => <SiteChatSettings /> },
        { value: "telefonia", label: "Telefonia SIP", description: "Linhas SIP dos vendedores.", icon: Phone, hidden: !isAdmin, render: () => <TelephonyPage adminConfig /> },
      ]}
    />
  );
}
