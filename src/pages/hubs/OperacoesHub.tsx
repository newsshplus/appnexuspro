import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Package, Upload, TrendingUp, Truck, ShoppingBag, Search } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const InventoryDashboard = lazy(() => import("@/pages/InventoryDashboard"));
const ImportHub = lazy(() => import("@/pages/ImportHub"));
const ProductAnalysis = lazy(() => import("@/pages/ProductAnalysis"));
const TransportadorasPage = lazy(() => import("@/pages/TransportadorasPage"));
const EcommerceUnified = lazy(() => import("@/pages/ecommerce/EcommerceUnified"));
const IntranetBuscaPage = lazy(() => import("@/pages/IntranetBuscaPage"));

export default function OperacoesHub() {
  return (
    <HubTabs
      title="Operações"
      description="Estoque, logística, e-commerce e inteligência operacional."
      tabs={[
        { value: "estoque",         label: "Estoque",          icon: Package,      render: () => <InventoryDashboard /> },
        { value: "importar",        label: "Importar",         icon: Upload,       render: () => <ImportHub /> },
        { value: "analise",         label: "Análise Produtos", icon: TrendingUp,   render: () => <ProductAnalysis /> },
        { value: "transportadoras", label: "Transportadoras",  icon: Truck,        render: () => <TransportadorasPage /> },
        { value: "ecommerce",       label: "E-commerce",       icon: ShoppingBag,  render: () => <EcommerceUnified /> },
        { value: "intranet",        label: "Intranet Busca",   icon: Search,       render: () => <IntranetBuscaPage /> },
      ]}
    />
  );
}
