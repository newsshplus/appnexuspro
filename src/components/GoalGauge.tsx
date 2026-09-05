import { useMemo } from "react";

interface GoalGaugeProps {
  vendedor: string;
  realizado: number;
  meta: number;
  comissao?: number;
  compact?: boolean;
}

const TIERS = [
  { min: 0, max: 59, label: "Em busca", emoji: "🏃", color: "text-destructive", bg: "bg-destructive", message: "Foco total! Cada venda conta!", shadow: "shadow-red-500/20" },
  { min: 60, max: 79, label: "Start", emoji: "🔥", color: "text-orange-500 dark:text-orange-400", bg: "bg-orange-500", message: "Bom ritmo! Continue assim!", shadow: "shadow-orange-500/20" },
  { min: 80, max: 99, label: "Média", emoji: "⚡", color: "text-primary", bg: "bg-primary", message: "Quase lá! Sprint final!", shadow: "shadow-primary/20" },
  { min: 100, max: 119, label: "Top", emoji: "🏆", color: "text-accent", bg: "bg-accent", message: "META BATIDA! Você é fera!", shadow: "shadow-accent/20" },
  { min: 120, max: Infinity, label: "UltraMega Top", emoji: "🚀", color: "text-accent", bg: "bg-accent", message: "EXTRAORDINÁRIO! Lenda viva!", shadow: "shadow-accent/30" },
];

function getTier(pct: number) {
  return TIERS.find(t => pct >= t.min && pct <= t.max) || TIERS[0];
}

const formatCurrency = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const GoalGaugeBar = ({ pct }: { pct: number }) => {
  const tier = getTier(pct);
  const clampedPct = Math.min(pct, 100);
  
  return (
    <div className="relative w-full">
      {/* Track with tier markers */}
      <div className="relative h-3 rounded-full bg-secondary overflow-hidden">
        {/* Tier markers */}
        <div className="absolute top-0 left-[60%] w-px h-full bg-border z-10 opacity-60" />
        <div className="absolute top-0 left-[80%] w-px h-full bg-border z-10 opacity-60" />
        {/* Fill */}
        <div className={`h-full rounded-full transition-all duration-700 ease-out ${tier.bg}`}
          style={{ width: `${clampedPct}%`, opacity: pct > 100 ? 1 : 0.85 + (pct / 500) }} />
        {/* Glow effect for 100%+ */}
        {pct >= 100 && (
          <div className="absolute inset-0 rounded-full animate-pulse opacity-30 bg-accent" />
        )}
      </div>
      {/* Tier labels below */}
      <div className="relative flex justify-between mt-0.5 text-[8px] font-mono text-muted-foreground/60 select-none px-0.5">
        <span>0%</span>
        <span>60%</span>
        <span>80%</span>
        <span>100%</span>
      </div>
    </div>
  );
};

export const GoalGaugeCard = ({ vendedor, realizado, meta, comissao, compact }: GoalGaugeProps) => {
  const pct = meta > 0 ? Math.round((realizado / meta) * 100) : 0;
  const tier = getTier(pct);
  const falta = Math.max(0, meta - realizado);

  return (
    <div className={`rounded-xl border border-border bg-card p-4 transition-all duration-300 hover:shadow-xl hover:scale-[1.02] hover-lift animate-fade-in-up ${
      pct >= 100 ? "ring-1 ring-accent/30 shadow-accent/20 animate-pulse-glow" : tier.shadow
    }`}>
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-lg">{tier.emoji}</span>
          <div>
            <p className="text-sm font-mono font-bold text-foreground leading-tight">{vendedor}</p>
            <p className={`text-[10px] font-mono font-bold ${tier.color}`}>{tier.label}</p>
          </div>
        </div>
        <div className="text-right">
          <p className={`text-xl font-mono font-bold ${tier.color}`}>{pct}%</p>
        </div>
      </div>

      <GoalGaugeBar pct={pct} />

      <div className="grid grid-cols-3 gap-2 mt-3 text-center">
        <div>
          <p className="text-[9px] font-mono uppercase text-muted-foreground">Meta</p>
          <p className="text-xs font-mono font-bold text-muted-foreground">{formatCurrency(meta)}</p>
        </div>
        <div>
          <p className="text-[9px] font-mono uppercase text-muted-foreground">Realizado</p>
          <p className="text-xs font-mono font-bold text-foreground">{formatCurrency(realizado)}</p>
        </div>
        <div>
          <p className="text-[9px] font-mono uppercase text-muted-foreground">
            {falta > 0 ? "Falta" : "Excedente"}
          </p>
          <p className={`text-xs font-mono font-bold ${falta > 0 ? "text-destructive" : "text-accent"}`}>
            {falta > 0 ? formatCurrency(falta) : `+${formatCurrency(realizado - meta)}`}
          </p>
        </div>
      </div>

      {comissao != null && comissao > 0 && (
        <div className="mt-2 pt-2 border-t border-border/50 flex items-center justify-between">
          <span className="text-[9px] font-mono uppercase text-muted-foreground">Comissão a Pagar</span>
          <span className="text-sm font-mono font-bold text-accent">{formatCurrency(comissao)}</span>
        </div>
      )}

      {!compact && (
        <p className={`text-[10px] font-mono text-center mt-2 ${tier.color} opacity-80`}>
          {tier.message}
        </p>
      )}
    </div>
  );
};

export default GoalGaugeCard;
