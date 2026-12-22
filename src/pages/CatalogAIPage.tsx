import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import MagentoSeoAuditor from "@/components/MagentoSeoAuditor";
import SeoTraffic from "@/components/SeoTraffic";
import { useAuth } from "@/hooks/useAuth";
import CatalogAI from "@/components/CatalogAI";
import { Bot, Search, SearchCheck } from "lucide-react";

export default function CatalogAIPage() {
  const { isAdmin } = useAuth();
  return (
    <div className="space-y-4 p-4 h-full flex flex-col">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">Catálogo e SEO</h1>
        <p className="text-sm text-muted-foreground">
          Gerencie descrições com IA e audite o SEO dos seus produtos no Magento.
        </p>
      </div>

      <Tabs defaultValue="ai" className="flex-1 flex flex-col min-h-0">
        <TabsList className="w-full flex-wrap justify-start border-b rounded-none px-0 bg-transparent mb-4 h-auto">
          <TabsTrigger 
            value="ai" 
            className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4 py-2 gap-2"
          >
            <Bot className="w-4 h-4" />
            Geração com IA
          </TabsTrigger>
          <TabsTrigger 
            value="seo" 
            className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4 py-2 gap-2"
          >
            <Search className="w-4 h-4" />
            Auditoria SEO
          </TabsTrigger>
          {isAdmin && <TabsTrigger
            value="visitas"
            className="data-[state=active]:bg-transparent data-[state=active]:shadow-none data-[state=active]:border-b-2 data-[state=active]:border-primary rounded-none px-4 py-2 gap-2"
          >
            <SearchCheck className="w-4 h-4" />
            Visitas × vendas
          </TabsTrigger>}
        </TabsList>
        
        <TabsContent value="ai" className="flex-1 mt-0 min-h-0">
          <CatalogAI />
        </TabsContent>
        
        <TabsContent value="seo" className="flex-1 mt-0 min-h-0">
          <MagentoSeoAuditor />
        </TabsContent>
        {isAdmin && <TabsContent value="visitas" className="flex-1 mt-0 min-h-0"><SeoTraffic /></TabsContent>}
      </Tabs>
    </div>
  );
}
