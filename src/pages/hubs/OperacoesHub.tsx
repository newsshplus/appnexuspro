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
        { value: "importar", label: "Importar", description: "Carregue dados e ficheiros para o sistema.", icon: Upload, render: () => <ImportHub /> },
        { value: "compras-china", label: "Compras China", description: "Organize produtos, fornecedores e compras.", icon: Ship, render: () => <ComprasChinaPage /> },
        { value: "transportadoras", label: "Transportadoras", description: "Consulte envios e operações logísticas.", icon: Truck, render: () => <TransportadorasPage /> },
        { value: "ecommerce", label: "E-commerce", description: "Acompanhe a operação da loja online.", icon: ShoppingBag, render: () => <EcommerceUnified /> },
        { value: "catalogo", label: "Catálogo & PDV", description: "Gira produtos, catálogo e ponto de venda.", icon: Package, render: () => <CatalogoPage /> },
      ]}
    />
  );
}
