import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Upload, Truck, ShoppingBag, Package, Ship } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const ImportHub = lazy(() => import("@/pages/ImportHub"));
const TransportadorasPage = lazy(() => import("@/pages/TransportadorasPage"));
const EcommerceUnified = lazy(() => import("@/pages/ecommerce/EcommerceUnified"));
const CatalogoPage = lazy(() => import("@/pages/CatalogoPage"));
const ComprasChinaPage = lazy(() => import("@/pages/ComprasChinaPage"));

export default function OperacoesHub() {
  return (
    <HubTabs
      title="Operações"
      description="Estoque, logística, e-commerce e inteligência operacional."
      tabs={[
        { value: "importar",        label: "Importar",         icon: Upload,       render: () => <ImportHub /> },
        { value: "compras-china",   label: "Compras China",    icon: Ship,         render: () => <ComprasChinaPage /> },
        { value: "transportadoras", label: "Transportadoras",  icon: Truck,        render: () => <TransportadorasPage /> },
        { value: "ecommerce",       label: "E-commerce",       icon: ShoppingBag,  render: () => <EcommerceUnified /> },
        { value: "catalogo",        label: "Catálogo & PDV",   icon: Package,      render: () => <CatalogoPage /> },
      ]}
    />
  );
}
