import { Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, Outlet, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";

import { AuthProvider, useAuth } from "@/hooks/useAuth";
import { ThemeProvider } from "@/hooks/useTheme";
import { I18nProvider } from "@/contexts/I18nContext";
import { DataProvider } from "@/contexts/DataContext";
import { SyncProvider } from "@/contexts/SyncContext";
import SyncProgressBar from "@/components/SyncProgressBar";
import AutoSystemSync from "@/components/AutoSystemSync";
import WarRoomPage from "./pages/WarRoomPage";
import LoginPage from "./pages/LoginPage";
import NotFound from "./pages/NotFound";
import { Loader2 } from "lucide-react";
import { useActivityLog } from "@/hooks/useActivityLog";
import ProtectedLayout from "@/components/LayoutWithSidebar";
import { firstAllowedPath } from "@/lib/menu-registry";
import { WebViewManager } from "@/components/WebViewManager";
import { HelpFab } from "@/components/help/HelpFab";
import { ChunkErrorBoundary } from "@/components/ChunkErrorBoundary";
import VendasHub from "./pages/hubs/VendasHub";
import AtendimentoHub from "./pages/hubs/AtendimentoHub";
import OperacoesHub from "./pages/hubs/OperacoesHub";
import IAHub from "./pages/hubs/IAHub";


const FiscalPage = lazy(() => import("./pages/FiscalPage"));
const AdminPage = lazy(() => import("./pages/AdminPage"));
const CustomLinkPage = lazy(() => import("./pages/CustomLinkPage"));
const CatalogAIPage = lazy(() => import("./pages/CatalogAIPage"));
const AIInsightsPage = lazy(() => import("./pages/AIInsightsPage"));
const WhatsAppPage = lazy(() => import("./pages/WhatsAppPage"));
const WhatsAppInboxPage = lazy(() => import("./pages/WhatsAppInboxPage"));
const WhatsAppTeamsPage = lazy(() => import("./pages/WhatsAppTeamsPage"));
const WhatsAppMetricsPage = lazy(() => import("./pages/WhatsAppMetricsPage"));
const WhatsAppChatbotTestPage = lazy(() => import("./pages/WhatsAppChatbotTestPage"));
const AuditToolsPage = lazy(() => import("./pages/AuditToolsPage"));
const NexusIntelligencePage = lazy(() => import("./pages/NexusIntelligencePage"));
const OpportunityCenterPage = lazy(() => import("./pages/OpportunityCenterPage"));
const CrmPage = lazy(() => import("./pages/CrmPage"));
const TelephonyPage = lazy(() => import("./pages/TelephonyPage"));
const Ga4AnalyticsPage = lazy(() => import("./pages/Ga4AnalyticsPage"));

// Dev-only preview (revisão visual isolada)
const ModuleCardPreview = lazy(() => import("./pages/dev/ModuleCardPreview"));
const EcommerceNavPreview = lazy(() => import("./pages/dev/EcommerceNavPreview"));



const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Cache agressivo: dados permanecem "frescos" por 30min e vivos por 2h.
      // Isso evita refetch ao trocar de tela — só busca novamente após 30min,
      // ao clicar em "Atualizar Tudo" ou ao invalidar manualmente.
      staleTime: 30 * 60 * 1000,
      gcTime: 2 * 60 * 60 * 1000,
      refetchOnWindowFocus: false,
      // true: refetch apenas quando stale (permite que "Atualizar Tudo" invalide e a aba atualize ao abrir)
      refetchOnMount: true,
      refetchOnReconnect: false,
      retry: 1,
    },
  },
});

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-8 h-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

const RoutePermissionGate = ({ children }: { children: React.ReactNode }) => {
  const { isAdmin, canAccessPath, accessReady } = useAuth();
  const location = useLocation();

  if (!accessReady) return <RouteLoader />;

  const currentPath = `${location.pathname}${location.search}`;
  const query = new URLSearchParams(location.search);
  const isAdminApproval = location.pathname === "/vendas" && query.get("tab") === "aprovacoes";
  const isAdminTelephonyConfig = location.pathname === "/telefonia" && query.get("mode") === "admin";

  const blocked = (isAdminApproval && !isAdmin) || (isAdminTelephonyConfig && !isAdmin) ||
      !canAccessPath(currentPath);
  if (blocked && (location.pathname === "/" || location.pathname === "/war-room")) {
    // Dashboard bloqueado: leva o utilizador ao primeiro menu que ele pode abrir.
    const fallback = firstAllowedPath(canAccessPath);
    if (fallback) return <Navigate to={fallback} replace />;
  }
  if (blocked) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-2">
          <h1 className="text-lg font-semibold text-foreground">Acesso não autorizado</h1>
          <p className="text-sm text-muted-foreground">
            Esta área não está disponível para o seu perfil. Contacte um administrador se precisar de acesso.
          </p>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};

const withRoutePermission = (page: React.ReactNode) => (
  <RoutePermissionGate>{page}</RoutePermissionGate>
);

const ActivityLogger = ({ children }: { children: React.ReactNode }) => {
  useActivityLog();
  return <>{children}</>;
};

const RouteLoader = () => (
  <div className="min-h-screen bg-background flex items-center justify-center">
    <Loader2 className="w-8 h-8 animate-spin text-primary" />
  </div>
);

const AppRoutes = () => (
  <ActivityLogger>
    
    <Suspense fallback={<RouteLoader />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />

        {/* All protected routes with sidebar */}
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={withRoutePermission(<WarRoomPage />)} />
          <Route path="/war-room" element={withRoutePermission(<WarRoomPage />)} />

          {/* Hubs */}
          <Route path="/vendas" element={withRoutePermission(<VendasHub />)} />
          <Route path="/atendimento" element={withRoutePermission(<AtendimentoHub />)} />
          <Route path="/fiscal" element={withRoutePermission(<FiscalPage />)} />
          <Route path="/operacoes" element={withRoutePermission(<OperacoesHub />)} />
          <Route path="/ia" element={withRoutePermission(<IAHub />)} />
          <Route path="/catalog-ai" element={withRoutePermission(<CatalogAIPage />)} />
          <Route path="/conta" element={<Navigate to="/admin?tab=configuracoes" replace />} />

          <Route path="/admin" element={<AdminPage />} />
          <Route path="/link/:linkId" element={withRoutePermission(<CustomLinkPage />)} />
          <Route path="/ai-insights" element={withRoutePermission(<AIInsightsPage />)} />
          <Route path="/whatsapp" element={withRoutePermission(<WhatsAppPage />)} />
          <Route path="/whatsapp-inbox" element={withRoutePermission(<WhatsAppInboxPage />)} />
          <Route path="/whatsapp-teams" element={withRoutePermission(<WhatsAppTeamsPage />)} />
          <Route path="/whatsapp-metrics" element={withRoutePermission(<WhatsAppMetricsPage />)} />
          <Route path="/whatsapp-chatbot-test" element={withRoutePermission(<WhatsAppChatbotTestPage />)} />
          <Route path="/audit-tools" element={withRoutePermission(<AuditToolsPage />)} />
          <Route path="/nexus-intelligence" element={withRoutePermission(<NexusIntelligencePage />)} />
          <Route path="/opportunities" element={withRoutePermission(<OpportunityCenterPage />)} />
          <Route path="/crm" element={withRoutePermission(<CrmPage />)} />
          <Route path="/telefonia" element={withRoutePermission(<TelephonyPage />)} />
          <Route path="/ga4" element={withRoutePermission(<Ga4AnalyticsPage />)} />

          {/* Dev-only: preview isolado de componentes */}
          <Route path="/dev/module-card-preview" element={<ModuleCardPreview />} />
          <Route path="/dev/ecommerce-nav-preview" element={<EcommerceNavPreview />} />
        </Route>

        {/* Legacy redirects → VendasHub */}
        <Route path="/relatorios"          element={<Navigate to="/vendas?tab=relatorios" replace />} />
        <Route path="/metas"               element={<Navigate to="/vendas?tab=metas" replace />} />
        <Route path="/pagamento"           element={<Navigate to="/vendas?tab=pagamento" replace />} />
        <Route path="/abandoned-carts"     element={<Navigate to="/vendas?tab=carrinhos" replace />} />
        <Route path="/clientes"            element={<Navigate to="/vendas?tab=relatorios" replace />} />

        {/* Legacy redirects → OperacoesHub */}
        <Route path="/inventory"           element={<Navigate to="/operacoes?tab=catalogo" replace />} />
        <Route path="/import"              element={<Navigate to="/operacoes?tab=importar" replace />} />
        <Route path="/analysis"            element={<Navigate to="/operacoes?tab=catalogo" replace />} />
        <Route path="/transportadoras"     element={<Navigate to="/operacoes?tab=transportadoras" replace />} />
        <Route path="/ecommerce-health"    element={<Navigate to="/operacoes?tab=ecommerce&sub=visao" replace />} />
        <Route path="/magento-bi"          element={<Navigate to="/operacoes?tab=ecommerce&sub=auditoria" replace />} />
        <Route path="/intranet-busca"      element={<Navigate to="/operacoes?tab=catalogo" replace />} />

        {/* Legacy redirects → IAHub (deduplicados) */}
        <Route path="/estudio-criativo"    element={<Navigate to="/ia?tab=estudio" replace />} />
        <Route path="/titulos-virais"      element={<Navigate to="/ia?tab=titulos" replace />} />
        <Route path="/blog-vendas"         element={<Navigate to="/ia?tab=blog" replace />} />
        <Route path="/conteudo"            element={<Navigate to="/ia?tab=conteudo" replace />} />
        <Route path="/score"               element={<Navigate to="/ia?tab=score" replace />} />
        <Route path="/reclame-aqui"        element={<Navigate to="/ia?tab=reclame" replace />} />

        {/* Legacy redirects → Painel Admin (tudo unificado) */}
        <Route path="/configuracoes"       element={<Navigate to="/admin?tab=configuracoes" replace />} />
        <Route path="/ecommerce-integracao" element={<Navigate to="/admin?tab=integracao" replace />} />

        {/* Legacy redirects → FiscalPage */}
        <Route path="/repositorio"         element={<Navigate to="/fiscal" replace />} />
        <Route path="/ncm-auditor"         element={<Navigate to="/fiscal" replace />} />
        <Route path="/simulador"           element={<Navigate to="/fiscal" replace />} />
        <Route path="/classificador"       element={<Navigate to="/fiscal" replace />} />

        {/* Legacy redirects → WarRoom */}
        <Route path="/analytics"           element={<Navigate to="/" replace />} />



        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
    <HelpFab />
  </ActivityLogger>

);

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <I18nProvider>
        <DataProvider>
          <SyncProvider>
            <TooltipProvider>
              <ChunkErrorBoundary>
                <Toaster />
                <Sonner />
                <SyncProgressBar />
                <WebViewManager />
                <BrowserRouter>
                  <AuthProvider>
                    <AppRoutes />
                    <AutoSystemSync />
                  </AuthProvider>
                </BrowserRouter>
              </ChunkErrorBoundary>
            </TooltipProvider>
          </SyncProvider>
        </DataProvider>
      </I18nProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
