import AppSidebar from "@/components/AppSidebar";
import TransportadorasModule from "@/components/TransportadorasModule";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";

const TransportadorasPage = () => (
  <div className="flex min-h-screen bg-background">
    <AppSidebar />
    <main className="flex-1 p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        <DashboardHeader title="Transportadoras" subtitle="Gestão de Fretes, Cotações e Auditoria de Custos Logísticos" />
        <TransportadorasModule />
      </AnimatedPage>
    </main>
  </div>
);

export default TransportadorasPage;
