import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { FileBarChart, Target, Banknote, ShoppingCart, Package, BarChart3 } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const RelatoriosPage = lazy(() => import("@/pages/RelatoriosPage"));
const MetasPage = lazy(() => import("@/pages/MetasPage"));
const RelatorioPagamentoPage = lazy(() => import("@/pages/RelatorioPagamentoPage"));
const AbandonedCartsPage = lazy(() => import("@/pages/AbandonedCartsPage"));
const CatalogoPage = lazy(() => import("@/pages/CatalogoPage"));
const AnalyticsPage = lazy(() => import("@/pages/AnalyticsPage"));

export { VendasHub };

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
        { value: "clientes",   label: "Catálogo",   icon: Package,      render: () => <CatalogoPage /> },
        { value: "analytics",  label: "Analytics",  icon: BarChart3,    render: () => <AnalyticsPage /> },
      ]}
    />
  );
}
