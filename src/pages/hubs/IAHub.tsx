import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { PenTool, Zap, FileText, Sparkles, Shield, MessageSquare, Search } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const EstudioCriativoPage = lazy(() => import("@/pages/EstudioCriativoPage"));
const TitulosViraisPage = lazy(() => import("@/pages/TitulosViraisPage"));
const BlogVendasPage = lazy(() => import("@/pages/BlogVendasPage"));
const CriativosPage = lazy(() => import("@/pages/CriativosPage"));
const ScorePage = lazy(() => import("@/pages/ScorePage"));
const ReclameAquiPage = lazy(() => import("@/pages/ReclameAquiPage"));
const CatalogAIPage = lazy(() => import("@/pages/CatalogAIPage"));

export default function IAHub() {
  return (
    <HubTabs
      title="Ferramentas IA"
      description="Estúdio criativo, análise de crédito e inteligência de mercado."
      tabs={[
        { value: "estudio", label: "Estúdio Criativo", description: "Crie peças e conceitos visuais.", icon: PenTool, render: () => <EstudioCriativoPage /> },
        { value: "titulos", label: "Títulos Virais", description: "Gere ideias de títulos e chamadas.", icon: Zap, render: () => <TitulosViraisPage /> },
        { value: "blog", label: "Blog & eBook", description: "Produza artigos e conteúdos longos.", icon: FileText, render: () => <BlogVendasPage /> },
        { value: "conteudo", label: "Hub Conteúdo", description: "Organize e desenvolva conteúdos.", icon: Sparkles, render: () => <CriativosPage /> },
        { value: "score", label: "Score Crédito", description: "Consulte análises de risco de crédito.", icon: Shield, render: () => <ScorePage /> },
        { value: "reclame", label: "Reclame Aqui", description: "Acompanhe reclamações e respostas.", icon: MessageSquare, render: () => <ReclameAquiPage /> },
        { value: "seo", label: "Auditoria SEO", description: "Avalie a presença e optimização SEO.", icon: Search, render: () => <CatalogAIPage /> },
      ]}
    />
  );
}
