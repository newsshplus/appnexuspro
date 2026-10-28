import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { FileBarChart, Target, Banknote, ShoppingCart, Send, ShieldCheck } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const RelatoriosPage = lazy(() => import("@/pages/RelatoriosPage"));
const MetasPage = lazy(() => import("@/pages/MetasPage"));
const RelatorioPagamentoPage = lazy(() => import("@/pages/RelatorioPagamentoPage"));
const PdvPropostasPage = lazy(() => import("@/pages/PdvPropostasPage"));
const PdvAprovacoesPage = lazy(() => import("@/pages/PdvAprovacoesPage"));
const AbandonedCartsPage = lazy(() => import("@/pages/AbandonedCartsPage"));

export default function VendasHub() {
  return (
    <HubTabs
      title="Vendas"
      description="Relatórios, metas, comissão e clientes em um só lugar."
      tabs={[
        { value: "relatorios", label: "Relatórios", icon: FileBarChart, render: () => <RelatoriosPage /> },
        { value: "metas",      label: "Metas",      icon: Target,       render: () => <MetasPage /> },
        { value: "pagamento",  label: "Pagamento",  icon: Banknote,     render: () => <RelatorioPagamentoPage /> },
        { value: "carrinhos",  label: "Carrinhos",  icon: ShoppingCart, render: () => <AbandonedCartsPage /> },
        { value: "propostas", label: "Propostas PDV", icon: Send,       render: () => <PdvPropostasPage /> },
        { value: "aprovacoes", label: "Aprovações", icon: ShieldCheck, render: () => <PdvAprovacoesPage /> },
      ]}
    />
  );
}
