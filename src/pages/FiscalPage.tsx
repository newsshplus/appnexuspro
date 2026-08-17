import { useState } from "react";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Receipt, Package, Brain, GitCompareArrows } from "lucide-react";
import NcmAuditor from "@/components/NcmAuditor";
import SimuladorIpi from "@/components/SimuladorIpi";
import AiProcessing from "@/components/AiProcessing";
import ComparadorSkus from "@/components/ComparadorSkus";
import ImportImpactHistory from "@/components/ImportImpactHistory";

const FiscalPage = () => {
  const [tab, setTab] = useState("simulador");

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader
            title="Inteligência Fiscal"
            subtitle="Repositório, auditoria NCM, simulador IPI e classificação IA"
          />
          <Tabs value={tab} onValueChange={setTab} className="mt-4">
             <TabsList className="bg-secondary/50 border border-border flex-wrap h-auto gap-1 p-1">
              <TabsTrigger value="ncm" className="gap-1.5 text-xs font-mono">
                <Receipt className="w-3.5 h-3.5" /> NCM Auditor
              </TabsTrigger>
              <TabsTrigger value="simulador" className="gap-1.5 text-xs font-mono">
                <Package className="w-3.5 h-3.5" /> Simulador IPI
              </TabsTrigger>
              <TabsTrigger value="comparador" className="gap-1.5 text-xs font-mono">
                <GitCompareArrows className="w-3.5 h-3.5" /> Comparador
              </TabsTrigger>
              <TabsTrigger value="classificador" className="gap-1.5 text-xs font-mono">
                <Brain className="w-3.5 h-3.5" /> Classificador IA
              </TabsTrigger>
            </TabsList>
            <TabsContent value="ncm" className="mt-4">
              <NcmAuditor />
            </TabsContent>
            <TabsContent value="simulador" className="mt-4 space-y-4">
              <SimuladorIpi />
              <ImportImpactHistory />
            </TabsContent>
            <TabsContent value="comparador" className="mt-4">
              <ComparadorSkus />
            </TabsContent>
            <TabsContent value="classificador" className="mt-4">
              <AiProcessing />
            </TabsContent>
          </Tabs>
        </AnimatedPage>
      </main>
    </div>
  );
};

export default FiscalPage;
