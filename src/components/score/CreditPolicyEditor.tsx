import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { DEFAULT_POLICY_CONFIG, mergePolicyConfig, type PolicyConfig } from "../../../supabase/functions/_shared/credit-policy";

type HistoryRow = { id: string; changed_by_email: string | null; config: PolicyConfig; note: string | null; created_at: string };

const FIELDS: { key: string; label: string; get: (c: PolicyConfig) => number; set: (c: PolicyConfig, v: number) => PolicyConfig }[] = [
  { key: "min", label: "Piso do faturamento a prazo (R$)", get: (c) => c.minFaturamento, set: (c, v) => ({ ...c, minFaturamento: v }) },
  { key: "three", label: "Até quanto vale o prazo de 3 parcelas (R$)", get: (c) => c.maxValueThreeInstallments, set: (c, v) => ({ ...c, maxValueThreeInstallments: v }) },
  { key: "high", label: "Máx. de parcelas acima disso", get: (c) => c.maxInstallmentsHigh, set: (c, v) => ({ ...c, maxInstallmentsHigh: v }) },
  { key: "entry", label: "Entrada mínima para risco moderado (%)", get: (c) => c.minEntryPctModerate, set: (c, v) => ({ ...c, minEntryPctModerate: v }) },
  { key: "b1", label: "Score mínimo: risco muito baixo", get: (c) => c.bands.muitoBaixo, set: (c, v) => ({ ...c, bands: { ...c.bands, muitoBaixo: v } }) },
  { key: "b2", label: "Score mínimo: risco baixo", get: (c) => c.bands.baixo, set: (c, v) => ({ ...c, bands: { ...c.bands, baixo: v } }) },
  { key: "b3", label: "Score mínimo: risco moderado", get: (c) => c.bands.moderado, set: (c, v) => ({ ...c, bands: { ...c.bands, moderado: v } }) },
  { key: "b4", label: "Score mínimo: risco elevado", get: (c) => c.bands.elevado, set: (c, v) => ({ ...c, bands: { ...c.bands, elevado: v } }) },
];

/** Editor da política numérica do motor de regras (somente admin). Cada alteração fica no histórico. */
export default function CreditPolicyEditor() {
  const { isAdmin, user } = useAuth();
  const [cfg, setCfg] = useState<PolicyConfig>(DEFAULT_POLICY_CONFIG);
  const [note, setNote] = useState("");
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const { data } = await supabase.from("system_settings").select("value").eq("key", "credit_policy_config").maybeSingle();
    try { setCfg(mergePolicyConfig(data?.value ? JSON.parse(data.value) : null)); } catch { setCfg(DEFAULT_POLICY_CONFIG); }
    const { data: h } = await (supabase as any).from("credit_policy_history").select("id, changed_by_email, config, note, created_at").order("created_at", { ascending: false }).limit(10);
    setHistory((h || []) as HistoryRow[]);
  };
  useEffect(() => { if (isAdmin) void load(); }, [isAdmin]);

  if (!isAdmin) return null;

  const save = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const { data: prev } = await supabase.from("system_settings").select("value").eq("key", "credit_policy_config").maybeSingle();
      const { error } = await supabase.from("system_settings").upsert({ key: "credit_policy_config", value: JSON.stringify(cfg) }, { onConflict: "key" });
      if (error) throw error;
      let previous: unknown = null;
      try { previous = prev?.value ? JSON.parse(prev.value) : null; } catch { /* sem anterior */ }
      const { error: hErr } = await (supabase as any).from("credit_policy_history").insert({ changed_by: user.id, changed_by_email: user.email, config: cfg, previous_config: previous, note: note.trim() || null });
      if (hErr) throw hErr;
      setNote("");
      toast.success("Política de crédito salva e registrada no histórico.");
      await load();
    } catch (e: any) {
      toast.error(`Não foi possível salvar: ${e?.message || e}`);
    } finally { setSaving(false); }
  };

  return (
    <div className="rounded-md border border-border p-3">
      <label className="text-xs font-mono text-muted-foreground mb-2 block uppercase">Score de Crédito: Motor de regras (valores da política)</label>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <label key={f.key} className="text-xs">
            <span className="mb-1 block text-muted-foreground">{f.label}</span>
            <input type="number" value={f.get(cfg)} onChange={(e) => setCfg(f.set(cfg, Number(e.target.value)))}
              className="w-full h-9 px-3 bg-secondary border border-border rounded-md text-sm" />
          </label>
        ))}
      </div>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Motivo da alteração (fica no histórico)"
        className="mt-3 w-full h-9 px-3 bg-secondary border border-border rounded-md text-sm" />
      <div className="mt-3 flex gap-2">
        <button type="button" onClick={save} disabled={saving} className="h-9 rounded-md bg-primary px-4 text-sm text-primary-foreground disabled:opacity-50">Salvar política</button>
        <button type="button" onClick={() => setCfg(DEFAULT_POLICY_CONFIG)} className="h-9 rounded-md border border-border px-3 text-sm">Restaurar padrão</button>
      </div>
      <p className="mt-2 text-[10px] text-muted-foreground">A IA nunca decide acima do teto calculado com estes valores.</p>
      {history.length > 0 && (
        <ul className="mt-3 space-y-1 text-[11px] text-muted-foreground">
          {history.map((h) => (
            <li key={h.id}>{new Date(h.created_at).toLocaleString("pt-BR")} · {h.changed_by_email || "—"}{h.note ? ` · ${h.note}` : ""} · piso R$ {h.config.minFaturamento}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
