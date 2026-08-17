import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { PenTool, Zap, FileText, Sparkles, Shield, MessageSquare } from "lucide-react";
import { HubTabs } from "@/components/hubs/HubTabs";

const EstudioCriativoPage = lazy(() => import("@/pages/EstudioCriativoPage"));
const TitulosViraisPage = lazy(() => import("@/pages/TitulosViraisPage"));
const BlogVendasPage = lazy(() => import("@/pages/BlogVendasPage"));
const CriativosPage = lazy(() => import("@/pages/CriativosPage"));
const ScorePage = lazy(() => import("@/pages/ScorePage"));
const ReclameAquiPage = lazy(() => import("@/pages/ReclameAquiPage"));

export default function IAHub() {
  return (
    <HubTabs
      title="Ferramentas IA"
      description="Estúdio criativo, análise de crédito e inteligência de mercado."
      tabs={[
        { value: "estudio",  label: "Estúdio Criativo", icon: PenTool,        render: () => <EstudioCriativoPage /> },
        { value: "titulos",  label: "Títulos Virais",   icon: Zap,            render: () => <TitulosViraisPage /> },
        { value: "blog",     label: "Blog & eBook",     icon: FileText,       render: () => <BlogVendasPage /> },
        { value: "conteudo", label: "Hub Conteúdo",     icon: Sparkles,       render: () => <CriativosPage /> },
        { value: "score",    label: "Score Crédito",    icon: Shield,         render: () => <ScorePage /> },
        { value: "reclame",  label: "Reclame Aqui",     icon: MessageSquare,  render: () => <ReclameAquiPage /> },
      ]}
    />
  );
}
