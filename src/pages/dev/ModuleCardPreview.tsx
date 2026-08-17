import { useState } from "react";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Users,
  BarChart3,
  Sparkles,
  Truck,
  FileText,
} from "lucide-react";
import { ModuleCard } from "@/components/ui/module-card";

/**
 * Preview isolado do ModuleCard — rota /dev/module-card-preview.
 * NÃO conectado a nenhum fluxo real. Serve apenas para revisão visual.
 */
export default function ModuleCardPreview() {
  const [active, setActive] = useState<string>("vendas");

  const items = [
    { id: "dashboard", icon: LayoutDashboard, title: "Dashboard", description: "Visão geral do dia" },
    { id: "vendas", icon: ShoppingCart, title: "Vendas", description: "Pedidos, NFs e comissões", badge: 12 },
    { id: "catalogo", icon: Package, title: "Catálogo", description: "Produtos e preços" },
    { id: "clientes", icon: Users, title: "Clientes", badge: "novo" },
    { id: "bi", icon: BarChart3, title: "Business Intelligence", description: "Uma descrição bem longa que precisa ser truncada em uma única linha para testar overflow" },
    { id: "ia", icon: Sparkles, title: "Assistente IA", description: "Copilot de vendas", badge: 3 },
    { id: "transp", icon: Truck, title: "Transportadoras" },
    { id: "docs", icon: FileText, title: "Documentos", description: "Notas fiscais e relatórios" },
  ];

  const widths = [
    { label: "Mobile (~380px, 2 cols)", w: "380px", cols: "grid-cols-2" },
    { label: "Tablet (~720px, 3 cols)", w: "720px", cols: "grid-cols-3" },
    { label: "Desktop (~1080px, 4 cols)", w: "1080px", cols: "grid-cols-4" },
    { label: "Wide (~1440px, 6 cols)", w: "1440px", cols: "grid-cols-6" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground p-6 sm:p-10 space-y-10">
      <header className="max-w-5xl mx-auto space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          ModuleCard — Preview
        </h1>
        <p className="text-sm text-muted-foreground">
          Componente isolado para revisão visual. Clique em qualquer card para
          alternar o estado ativo. Rota temporária, não usada em produção.
        </p>
      </header>

      {widths.map((wp) => (
        <section key={wp.w} className="mx-auto space-y-3" style={{ maxWidth: wp.w }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-widest text-muted-foreground font-mono">
              {wp.label}
            </h2>
            <span className="text-[10px] text-muted-foreground font-mono">{wp.w}</span>
          </div>
          <div className="rounded-2xl border border-border/60 bg-card/40 p-3 sm:p-4">
            <div className={`grid gap-2 sm:gap-3 ${wp.cols}`}>
              {items.map((it) => (
                <ModuleCard
                  key={it.id}
                  icon={it.icon}
                  title={it.title}
                  description={it.description}
                  badge={it.badge}
                  active={active === it.id}
                  onSelect={() => setActive(it.id)}
                />
              ))}
            </div>
          </div>
        </section>
      ))}

      <section className="max-w-3xl mx-auto space-y-3">
        <h2 className="text-xs uppercase tracking-widest text-muted-foreground font-mono">
          Variações lado a lado
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <ModuleCard icon={ShoppingCart} title="Somente título" />
          <ModuleCard icon={ShoppingCart} title="Com descrição" description="Linha descritiva curta" />
          <ModuleCard icon={ShoppingCart} title="Com badge numérico" badge={42} />
          <ModuleCard icon={ShoppingCart} title="Ativo + badge" description="Selecionado" badge={7} active />
        </div>
      </section>
    </div>
  );
}
