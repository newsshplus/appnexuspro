import { AnimatedCard } from "./AnimatedComponents";

interface SellerPerformanceCardsProps {
  data: any[];
  goals?: any[];
}

export const SellerPerformanceCards = ({ data, goals = [] }: SellerPerformanceCardsProps) => {
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
      <AnimatedCard delay={0.1} className="p-6 border border-border bg-card rounded-lg flex flex-col items-center justify-center min-h-[120px] text-center">
        <p className="text-xs font-mono text-muted-foreground uppercase tracking-widest mb-2">
          Módulo de Vendedores
        </p>
        <p className="text-[10px] text-muted-foreground/70">
          Resumo de performance e atingimento de metas em atualização.
        </p>
      </AnimatedCard>
    </div>
  );
};
