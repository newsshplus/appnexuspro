import { useSearchParams } from "react-router-dom";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Receipt, Package, Brain, GitCompareArrows, FolderOpen, Shield } from "lucide-react";
import NcmAuditor from "@/components/NcmAuditor";
import SimuladorIpi from "@/components/SimuladorIpi";
import AiProcessing from "@/components/AiProcessing";
import ComparadorSkus from "@/components/ComparadorSkus";
import ImportImpactHistory from "@/components/ImportImpactHistory";
import RepositorioFiscal from "@/components/RepositorioFiscal";
import CompliancePage from "@/pages/CompliancePage";

const FiscalPage = () => {
  const [params, setParams] = useSearchParams();
  const asked = params.get("tab"), tab = asked && ["ncm", "comparador", "classificador", "repositorio", "compliance"].includes(asked) ? asked : "simulador";
  const setTab = (v: string) => setParams({ tab: v }, { replace: true });

  return (
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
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
            <TabsTrigger value="repositorio" className="gap-1.5 text-xs font-mono">
              <FolderOpen className="w-3.5 h-3.5" /> Repositório
            </TabsTrigger>
            <TabsTrigger value="compliance" className="gap-1.5 text-xs font-mono">
              <Shield className="w-3.5 h-3.5" /> Compliance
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
          <TabsContent value="repositorio" className="mt-4">
            <RepositorioFiscal />
          </TabsContent>
          <TabsContent value="compliance" className="mt-4">
            <CompliancePage />
          </TabsContent>
        </Tabs>
      </AnimatedPage>
    </div>
  );
};

export default FiscalPage;
