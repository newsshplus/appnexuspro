import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Settings, ShoppingBag, ShieldCheck } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";
import { useAuth } from "@/hooks/useAuth";

const ConfiguracoesPage = lazy(() => import("@/pages/ConfiguracoesPage"));
const EcommerceIntegracaoPage = lazy(() => import("@/pages/EcommerceIntegracaoPage"));
const AdminPage = lazy(() => import("@/pages/AdminPage"));

export default function ContaHub() {
  const { isAdmin } = useAuth();

  return (
    <HubTabs
      title="Conta & Sistema"
      description="Preferências, integrações e configurações da sua conta."
      tabs={[
        { value: "configuracoes", label: "Configurações",         icon: Settings,    render: () => <ConfiguracoesPage /> },
        { value: "integracao",    label: "Integração E-commerce", icon: ShoppingBag, render: () => <EcommerceIntegracaoPage /> },
        { value: "admin",         label: "Administração",         icon: ShieldCheck, hidden: !isAdmin, render: () => <AdminPage /> },
      ]}
    />
  );
}
