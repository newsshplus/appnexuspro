import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Settings, ShoppingBag } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const ConfiguracoesPage = lazy(() => import("@/pages/ConfiguracoesPage"));
const EcommerceIntegracaoPage = lazy(() => import("@/pages/EcommerceIntegracaoPage"));

export default function ContaHub() {
  return (
    <HubTabs
      title="Conta & Sistema"
      description="Preferências, integrações e configurações da sua conta."
      tabs={[
        { value: "configuracoes", label: "Configurações",         icon: Settings,    render: () => <ConfiguracoesPage /> },
        { value: "integracao",    label: "Integração E-commerce", icon: ShoppingBag, render: () => <EcommerceIntegracaoPage /> },
      ]}
    />
  );
}
