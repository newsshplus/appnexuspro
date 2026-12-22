
import TransportadorasModule from "@/components/TransportadorasModule";
import FreightOvercharge from "@/components/FreightOvercharge";
import { AnimatedPage } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";

const TransportadorasPage = () => (
    <div className="p-3 sm:p-6 lg:p-8">
      <AnimatedPage>
        <DashboardHeader title="Transportadoras" subtitle="Gestão de Fretes, Cotações e Auditoria de Custos Logísticos" />
        <FreightOvercharge />
        <TransportadorasModule />
      </AnimatedPage>
    </div>
);

export default TransportadorasPage;
