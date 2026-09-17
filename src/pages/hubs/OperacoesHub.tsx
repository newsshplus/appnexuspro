import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Package, Upload, Truck, ShoppingBag } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const CatalogoPage = lazy(() => import("@/pages/CatalogoPage"));
const ImportHub = lazy(() => import("@/pages/ImportHub"));
const TransportadorasPage = lazy(() => import("@/pages/TransportadorasPage"));
const EcommerceUnified = lazy(() => import("@/pages/ecommerce/EcommerceUnified"));

export default function OperacoesHub() {
  return (
    <HubTabs
      title="Operações"
      description="Estoque, logística, e-commerce e inteligência operacional."
      tabs={[
        { value: "catalogo",        label: "Catálogo Unificado", icon: Package,      render: () => <CatalogoPage /> },
        { value: "importar",        label: "Importar",         icon: Upload,       render: () => <ImportHub /> },
        { value: "transportadoras", label: "Transportadoras",  icon: Truck,        render: () => <TransportadorasPage /> },
        { value: "ecommerce",       label: "E-commerce",       icon: ShoppingBag,  render: () => <EcommerceUnified /> },
      ]}
    />
  );
}
