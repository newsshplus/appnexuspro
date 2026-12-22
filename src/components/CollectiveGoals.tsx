import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Users, Plus, Save, Trash2, Loader2, Search } from "lucide-react";

export type TierMode = "pct" | "valor";

export interface CollectiveGoal {
  id?: string;
  nome: string;
  canal: string;
  mes: number;
  ano: number;
  meta_valor: number;
  tier_mode: TierMode;
  tier_start: number;
  tier_media: number;
  tier_top: number;
  tier_bonus: number;
  membros: string[];
}

interface Props {
  mes: number;
  ano: number;
  canais: string[];
  vendedores: string[];
  isAdmin: boolean;
  /** Realized amount per seller for the selected month (already filtered by status/period) */
  realizadoPorVendedor: Record<string, number>;
  /** Realized amount per seller per canal */
  realizadoPorVendedorCanal: Record<string, number>;
}

const fmt = (v: number) => `R$ ${v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Converts a tier threshold into an absolute R$ value based on the chosen mode. */
export const tierToValue = (tier: number, meta: number, mode: TierMode) =>
  mode === "valor" ? tier : (meta * tier) / 100;

export const tierLabelFor = (realizado: number, meta: number, g: Pick<CollectiveGoal, "tier_mode" | "tier_start" | "tier_media" | "tier_top" | "tier_bonus">) => {
  const mode = g.tier_mode;
  const b = tierToValue(g.tier_bonus, meta, mode);
  const t = tierToValue(g.tier_top, meta, mode);
  const m = tierToValue(g.tier_media, meta, mode);
  const s = tierToValue(g.tier_start, meta, mode);
  if (g.tier_bonus > 0 && realizado >= b) return { label: "🚀 Bônus", color: "text-purple-500" };
  if (g.tier_top > 0 && realizado >= t) return { label: "🏆 Top", color: "text-accent" };
  if (g.tier_media > 0 && realizado >= m) return { label: "⚡ Média", color: "text-primary" };
  if (g.tier_start > 0 && realizado >= s) return { label: "🔥 Start", color: "text-yellow-500" };
  return { label: "🏃 Abaixo", color: "text-destructive" };
};

export default function CollectiveGoals({
  mes, ano, canais, vendedores, isAdmin, realizadoPorVendedor, realizadoPorVendedorCanal,
}: Props) {
  const [rows, setRows] = useState<CollectiveGoal[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  // form state
  const [nome, setNome] = useState("");
  const [canal, setCanal] = useState("");
  const [metaValor, setMetaValor] = useState("");
  const [tierMode, setTierMode] = useState<TierMode>("pct");
  const [tStart, setTStart] = useState("");
  const [tMedia, setTMedia] = useState("");
  const [tTop, setTTop] = useState("");
  const [tBonus, setTBonus] = useState("");
  const [membros, setMembros] = useState<string[]>([]);
  const [busca, setBusca] = useState("");

  const load = useCallback(async () => {
    setLoading(startLoading());
    const { data, error } = await (supabase as any)
      .from("collective_goals")
      .select("*")
      .eq("mes", mes)
      .eq("ano", ano)
      .order("nome");
    setLoading(false);
    if (error) {
      toast({ title: "Erro ao carregar metas coletivas", description: error.message, variant: "destructive" });
      return;
    }
    setRows((data || []) as CollectiveGoal[]);
  }, [mes, ano]);

  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);

  const filtrados = useMemo(() => {
    if (!busca) return vendedores;
    const q = busca.toLowerCase();
    return vendedores.filter(v => v.toLowerCase().includes(q));
  }, [vendedores, busca]);

  const realizadoDe = useCallback((g: CollectiveGoal) => {
    return g.membros.reduce((sum, v) => {
      const val = g.canal ? (realizadoPorVendedorCanal[`${v}__${g.canal}`] || 0) : (realizadoPorVendedor[v] || 0);
      return sum + val;
    }, 0);
  }, [realizadoPorVendedor, realizadoPorVendedorCanal]);

  const toggleMembro = (v: string) => {
    setMembros(prev => prev.includes(v) ? prev.filter(x => x !== v) : [...prev, v]);
  };

  const save = async () => {
    if (!isAdmin) return;
    if (!nome.trim()) {
      toast({ title: "Informe o nome do setor/equipe", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      const { error } = await (supabase as any).from("collective_goals").upsert({
        nome: nome.trim(),
        canal: canal || "",
        mes, ano,
        meta_valor: parseFloat(metaValor) || 0,
        tier_mode: tierMode,
        tier_start: parseFloat(tStart) || 0,
        tier_media: parseFloat(tMedia) || 0,
        tier_top: parseFloat(tTop) || 0,
        tier_bonus: parseFloat(tBonus) || 0,
        membros,
      }, { onConflict: "nome,canal,mes,ano" });
      if (error) throw error;
      toast({ title: "Meta coletiva salva" });
      setNome(""); setCanal(""); setMetaValor(""); setTStart(""); setTMedia(""); setTTop(""); setTBonus(""); setMembros([]);
      void load();
    } catch (e: any) {
      toast({ title: "Erro ao salvar", description: e.message, variant: "destructive" });
    } finally { setSaving(false); }
  };

  const remove = async (g: CollectiveGoal) => {
    if (!isAdmin || !g.id) return;
    const { error } = await (supabase as any).from("collective_goals").delete().eq("id", g.id);
    if (error) {
      toast({ title: "Erro ao excluir", description: error.message, variant: "destructive" });
      return;
    }
    void load();
  };

  const suffix = tierMode === "pct" ? "%" : "R$";

  return (
    <div className="space-y-5">
      <h3 className="text-sm font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
        <Users className="w-4 h-4 text-primary" /> Metas Coletivas — Setor / Equipe
      </h3>

      {isAdmin && (
        <div className="rounded-lg border border-border bg-secondary/20 p-4 space-y-4">
          <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-end gap-3">
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1.5">Setor / Equipe</label>
              <input value={nome} onChange={e => setNome(e.target.value)} placeholder="Ex: Televendas"
                className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[180px]" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1.5">Canal</label>
              <select value={canal} onChange={e => setCanal(e.target.value)}
                className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[140px]">
                <option value="">Todos</option>
                {canais.filter(c => c !== "Interna").map(c => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1.5">Meta Coletiva (R$)</label>
              <input type="number" value={metaValor} onChange={e => setMetaValor(e.target.value)} placeholder="R$"
                className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[150px]" />
            </div>
            <div>
              <label className="text-xs font-mono text-muted-foreground block mb-1.5">Formato das Faixas</label>
              <select value={tierMode} onChange={e => setTierMode(e.target.value as TierMode)}
                className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground min-w-[130px]">
                <option value="pct">% da meta</option>
                <option value="valor">Valor (R$)</option>
              </select>
            </div>
            {[
              { label: "Start", val: tStart, set: setTStart, ph: tierMode === "pct" ? "60" : "100000" },
              { label: "Média", val: tMedia, set: setTMedia, ph: tierMode === "pct" ? "80" : "150000" },
              { label: "Top", val: tTop, set: setTTop, ph: tierMode === "pct" ? "100" : "200000" },
              { label: "Bônus", val: tBonus, set: setTBonus, ph: tierMode === "pct" ? "120" : "250000" },
            ].map(f => (
              <div key={f.label}>
                <label className="text-xs font-mono text-muted-foreground block mb-1.5">{suffix} {f.label}</label>
                <input type="number" step="0.01" value={f.val} onChange={e => f.set(e.target.value)} placeholder={f.ph}
                  className="px-3 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-[110px]" />
              </div>
            ))}
            <Button onClick={save} disabled={saving} className="gap-2 font-mono">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Salvar
            </Button>
          </div>

          <div>
            <label className="text-xs font-mono text-muted-foreground block mb-1.5">
              Colaboradores do setor ({membros.length} selecionado(s))
            </label>
            <div className="relative mb-2 max-w-[280px]">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input value={busca} onChange={e => setBusca(e.target.value)} placeholder="Pesquisar colaborador..."
                className="pl-10 pr-3 py-2 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground w-full" />
            </div>
            <div className="max-h-[180px] overflow-y-auto flex flex-wrap gap-2 p-2 rounded-lg border border-border bg-card">
              {filtrados.length === 0 && (
                <span className="text-xs font-mono text-muted-foreground">Nenhum colaborador encontrado.</span>
              )}
              {filtrados.map(v => {
                const on = membros.includes(v);
                return (
                  <button key={v} type="button" onClick={() => toggleMembro(v)}
                    className={`px-2.5 py-1 rounded-md text-xs font-mono border transition-colors ${
                      on ? "bg-primary text-primary-foreground border-primary" : "bg-secondary text-foreground border-border hover:bg-secondary/70"
                    }`}>
                    {v}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex items-center gap-2 text-xs font-mono text-muted-foreground">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Carregando…
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted-foreground font-mono text-center py-6">Nenhuma meta coletiva cadastrada para este período.</p>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {rows.map(g => {
            const realizado = realizadoDe(g);
            const pct = g.meta_valor > 0 ? Math.round((realizado / g.meta_valor) * 100) : 0;
            const tier = tierLabelFor(realizado, g.meta_valor, g);
            const showVal = (t: number) => g.tier_mode === "pct" ? `${t}%` : fmt(t);
            return (
              <div key={g.id} className="rounded-xl border border-border bg-card p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-mono font-bold text-foreground">{g.nome}</p>
                    <p className="text-[11px] font-mono text-muted-foreground">
                      {g.canal || "Todos os canais"} · {g.membros.length} colaborador(es)
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-mono font-bold ${tier.color}`}>{tier.label}</span>
                    {isAdmin && (
                      <button onClick={() => remove(g)} className="p-1.5 rounded-md hover:bg-destructive/10 text-destructive">
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-2.5 rounded-full bg-secondary overflow-hidden">
                  <div className="h-full rounded-full bg-primary transition-all duration-700"
                    style={{ width: `${Math.min(100, pct)}%` }} />
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div>
                    <p className="text-[9px] font-mono uppercase text-muted-foreground">Meta</p>
                    <p className="text-xs font-mono font-bold text-muted-foreground">{fmt(g.meta_valor)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-mono uppercase text-muted-foreground">Realizado</p>
                    <p className="text-xs font-mono font-bold text-foreground">{fmt(realizado)}</p>
                  </div>
                  <div>
                    <p className="text-[9px] font-mono uppercase text-muted-foreground">{realizado >= g.meta_valor ? "Excedente" : "Falta"}</p>
                    <p className={`text-xs font-mono font-bold ${realizado >= g.meta_valor ? "text-accent" : "text-destructive"}`}>
                      {fmt(Math.abs(g.meta_valor - realizado))}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-4 gap-2 text-center pt-2 border-t border-border/50">
                  <div><p className="text-[9px] font-mono uppercase text-muted-foreground">Start</p><p className="text-xs font-mono text-yellow-600">{showVal(g.tier_start)}</p></div>
                  <div><p className="text-[9px] font-mono uppercase text-muted-foreground">Média</p><p className="text-xs font-mono text-primary">{showVal(g.tier_media)}</p></div>
                  <div><p className="text-[9px] font-mono uppercase text-muted-foreground">Top</p><p className="text-xs font-mono text-accent">{showVal(g.tier_top)}</p></div>
                  <div><p className="text-[9px] font-mono uppercase text-muted-foreground">Bônus</p><p className="text-xs font-mono text-purple-500">{showVal(g.tier_bonus)}</p></div>
                </div>

                {g.membros.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {g.membros.map(m => (
                      <span key={m} className="px-2 py-0.5 rounded bg-secondary text-[10px] font-mono text-muted-foreground">{m}</span>
                    ))}
                  </div>
                )}
                <p className="text-[10px] font-mono text-muted-foreground">
                  Progresso: <span className="text-primary font-bold">{pct}%</span> da meta coletiva
                  {g.tier_mode === "valor" ? " · faixas em R$" : " · faixas em %"}
                </p>
              </div>
            );
          })}
        </div>
      )}

      {!isAdmin && (
        <p className="text-[10px] font-mono text-muted-foreground">Somente administradores podem criar ou editar metas coletivas.</p>
      )}
    </div>
  );
}
