import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { Costs } from "@/lib/intelligence/realProfit";

const txt = (v: number | null | undefined) => (v == null ? "" : String(v).replace(".", ",")), val = (s: string) => { const n = Number(s.trim().replace(",", ".")); return s.trim() === "" || !Number.isFinite(n) || n < 0 ? null : n; };
/** Taxas e impostos informados pelo dono. Campo vazio fica como "não informado". */
export default function CostSettings({ costs, groups, ready, onSave }: { costs: Costs; groups: string[]; ready: boolean; onSave: (c: Costs) => Promise<void> }) {
  const [f, setF] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { setF({ tax: txt(costs.tax), commission: txt(costs.commission), packing: txt(costs.packing), ...Object.fromEntries(Object.entries(costs.fees).flatMap(([k, v]) => [[`${k}|p`, txt(v.pct)], [`${k}|f`, txt(v.fixed)]])) }); }, [costs]);
  const field = (k: string, label: string) => <label className="text-xs">{label}<Input inputMode="decimal" className="h-9" value={f[k] ?? ""} placeholder="não informado" onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  const save = async () => { setBusy(true); try { await onSave({ tax: val(f.tax || ""), commission: val(f.commission || ""), packing: val(f.packing || ""), fees: { ...costs.fees, ...Object.fromEntries(groups.map((g) => [g, { pct: val(f[`${g}|p`] || ""), fixed: val(f[`${g}|f`] || "") }])) } }); toast.success("Custos salvos."); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } finally { setBusy(false); } };
  return (
    <Card className="space-y-3 p-3 sm:p-4"><div><h3 className="text-sm font-black">Seus custos</h3><p className="text-xs text-muted-foreground">Peça o imposto médio à contabilidade. A comissão aqui é uma média só para esta conta: não muda o que é pago aos vendedores.</p></div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">{field("tax", "Imposto sobre a venda (%)")}{field("commission", "Comissão média (%)")}{field("packing", "Embalagem por pedido (R$)")}</div>
      {groups.map((g) => <div key={g} className="grid grid-cols-2 gap-3">{field(`${g}|p`, `Taxa ${g} (%)`)}{field(`${g}|f`, "Fixo por pedido (R$)")}</div>)}
      <Button size="sm" disabled={!ready || busy} onClick={() => void save()}>Salvar custos</Button></Card>);
}
