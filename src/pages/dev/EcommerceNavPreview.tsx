import { useState } from "react";
import {
  BarChart3,
  ShoppingCart,
  Users,
  Package,
  TrendingUp,
  Gauge,
} from "lucide-react";
import { ModuleCard } from "@/components/ui/module-card";

/**
 * Preview isolado das duas opções de layout para a navegação de
 * EcommerceUnified (6 sub-abas). Rota: /dev/ecommerce-nav-preview
 *
 * Opção A — Scroll horizontal (linha única, fade-edges-x).
 * Opção B — Grid em 2 linhas (3 cols no tablet, 6 no desktop).
 */

const SUBS = [
  { value: "visao",        label: "Visão Geral",        icon: Gauge },
  { value: "auditoria",    label: "Auditoria",          icon: BarChart3 },
  { value: "checkout",     label: "Checkout Health",    icon: ShoppingCart },
  { value: "clientes",     label: "Clientes RFM",       icon: Users },
  { value: "estoque",      label: "Estoque Preditivo",  icon: Package },
  { value: "concorrentes", label: "Monitor de Preços",  icon: TrendingUp },
] as const;

export default function EcommerceNavPreview() {
  const [active, setActive] = useState<string>("visao");

  const widths = [
    { label: "Mobile (~380px)", w: "380px" },
    { label: "Tablet (~720px)", w: "720px" },
    { label: "Desktop (~1280px)", w: "1280px" },
  ];

  return (
    <div className="min-h-screen bg-background text-foreground p-6 sm:p-10 space-y-12">
      <header className="max-w-5xl mx-auto space-y-2">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">
          E-commerce · Navegação — Preview
        </h1>
        <p className="text-sm text-muted-foreground">
          Duas opções para as 6 sub-abas. Clique em qualquer card para alternar
          o ativo. Escolha uma para aplicar em <code>EcommerceUnified.tsx</code>.
        </p>
      </header>

      {widths.map((wp) => (
        <section key={wp.w} className="mx-auto space-y-6" style={{ maxWidth: wp.w }}>
          <div className="flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-widest text-muted-foreground font-mono">
              {wp.label}
            </h2>
            <span className="text-[10px] text-muted-foreground font-mono">{wp.w}</span>
          </div>

          {/* Opção A — scroll horizontal */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-widest text-primary">
              Opção A — Scroll horizontal (linha única)
            </h3>
            <div className="rounded-2xl border border-border/60 bg-card/40 p-3">
              <div className="relative fade-edges-x">
                <div className="flex gap-2 overflow-x-auto scrollbar-hide snap-x snap-mandatory pb-1">
                  {SUBS.map((s) => (
                    <div
                      key={s.value}
                      className="snap-start shrink-0 w-[190px] sm:w-[200px]"
                    >
                      <ModuleCard
                        icon={s.icon}
                        title={s.label}
                        active={active === s.value}
                        onSelect={() => setActive(s.value)}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Opção B — grid em 2 linhas */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-mono uppercase tracking-widest text-primary">
              Opção B — Grid 2 linhas (2 · 3 · 6 colunas)
            </h3>
            <div className="rounded-2xl border border-border/60 bg-card/40 p-3">
              <div className="grid gap-2 grid-cols-2 sm:grid-cols-3 xl:grid-cols-6">
                {SUBS.map((s) => (
                  <ModuleCard
                    key={s.value}
                    icon={s.icon}
                    title={s.label}
                    active={active === s.value}
                    onSelect={() => setActive(s.value)}
                  />
                ))}
              </div>
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
