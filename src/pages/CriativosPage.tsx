import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PenTool, Palette, Mic, Video, Film } from "lucide-react";
import AppSidebar from "@/components/AppSidebar";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Suspense } from "react";
import { lazyWithRetry as lazy } from "@/lib/lazy-with-retry";
import { Loader2 } from "lucide-react";

const ContentCreatorContent = lazy(() => import("@/components/criativos/ContentCreatorContent"));
const CreativeStudioContent = lazy(() => import("@/components/criativos/CreativeStudioContent"));
const EstudioCopy = lazy(() => import("@/components/EstudioCopy"));
const EstudioViral = lazy(() => import("@/components/EstudioViral"));
const FabricaVideos = lazy(() => import("@/components/FabricaVideos"));

const TabLoader = () => (
  <div className="flex items-center justify-center py-12">
    <Loader2 className="w-6 h-6 animate-spin text-primary" />
  </div>
);

const tabs = [
  { value: "conteudo", label: "Conteúdo", icon: PenTool },
  { value: "estudio", label: "Estúdio", icon: Palette },
  { value: "copy", label: "Copy & Voz", icon: Mic },
  { value: "viral", label: "Viral", icon: Video },
  { value: "videos", label: "Vídeos", icon: Film },
];

const CriativosPage = () => {
  const [activeTab, setActiveTab] = useState("conteudo");

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <DashboardHeader
          title="Estúdio Criativo"
          subtitle="Hub completo de criação de conteúdo com IA"
        />

        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-5 mb-6">
            {tabs.map(({ value, label, icon: Icon }) => (
              <TabsTrigger key={value} value={value} className="flex items-center gap-1.5 text-xs sm:text-sm">
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="conteudo">
            <Suspense fallback={<TabLoader />}>
              <ContentCreatorContent />
            </Suspense>
          </TabsContent>

          <TabsContent value="estudio">
            <Suspense fallback={<TabLoader />}>
              <CreativeStudioContent />
            </Suspense>
          </TabsContent>

          <TabsContent value="copy">
            <Suspense fallback={<TabLoader />}>
              <EstudioCopy />
            </Suspense>
          </TabsContent>

          <TabsContent value="viral">
            <Suspense fallback={<TabLoader />}>
              <EstudioViral />
            </Suspense>
          </TabsContent>

          <TabsContent value="videos">
            <Suspense fallback={<TabLoader />}>
              <FabricaVideos />
            </Suspense>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  );
};

export default CriativosPage;
