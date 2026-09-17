import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Upload, Truck, ShoppingBag } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const ImportHub = lazy(() => import("@/pages/ImportHub"));
const TransportadorasPage = lazy(() => import("@/pages/TransportadorasPage"));
const EcommerceUnified = lazy(() => import("@/pages/ecommerce/EcommerceUnified"));

export default function OperacoesHub() {
  return (
    <HubTabs
      title="Operações"
      description="Estoque, logística, e-commerce e inteligência operacional."
      tabs={[
        { value: "importar",        label: "Importar",         icon: Upload,       render: () => <ImportHub /> },
        { value: "transportadoras", label: "Transportadoras",  icon: Truck,        render: () => <TransportadorasPage /> },
        { value: "ecommerce",       label: "E-commerce",       icon: ShoppingBag,  render: () => <EcommerceUnified /> },
      ]}
    />
  );
}
