import { useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { NotebookPen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useCrossSell } from "@/hooks/useCrossSell";
import { usePortfolio } from "@/hooks/useRecovery";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { entryResult, type Effect, type Entry, type Scope } from "@/lib/intelligence/measure";
import { Empty, Loading, brl, pct } from "./shared";

const NONE: Entry[] = [], SCOPE: Record<Scope, string> = { loja: "Loja toda", canal: "Um canal", vendedor: "Um vendedor", produto: "Um produto" }, br = (s: string) => s.split("-").reverse().join("/");
const say = (r: Effect) => (r.low > 1 ? ["Funcionou", "text-emerald-600"] : r.high < 1 ? ["Piorou", "text-rose-600"] : ["Sem diferença clara", "text-amber-600"]);

/** Diário de decisões: o que foi decidido, quando e o que aconteceu com a venda em 30 e 60 dias. */
export default function DecisionLogTab() {
  const cfg = useSavedConfig("diario_decisoes", NONE), { rows, loading, error } = usePortfolio(), items = useCrossSell(true), from = useLocation().state as { title?: string; why?: string; value?: number } | null;
  const blank = { title: "", why: "", date: new Date().toLocaleDateString("sv-SE"), scope: "loja" as Scope, target: "", expected: "" }, [f, setF] = useState({ ...blank, title: from?.title || "", why: from?.why || "", expected: from?.value ? String(Math.round(from.value)) : "" });
  const lastSale = useMemo(() => (rows || []).reduce((a, r) => (r.date > a ? r.date : a), ""), [rows]), lastItem = items.data?.rows[0]?.data_pedido.slice(0, 10) || "";
  const options = useMemo(() => { const m = new Map<string, [string, number]>(); if (f.scope === "produto") for (const r of items.data?.rows || []) { const k = String(r.sku || "").trim(); if (!k) continue; const g = m.get(k) ?? [`${r.descricao || k} (${k})`, 0]; g[1]++; m.set(k, g); } else if (f.scope !== "loja") for (const r of (rows || []) as any[]) { const k = (f.scope === "canal" ? r.channel : r.seller) || ""; if (!k) continue; const g = m.get(k) ?? [k, 0]; g[1]++; m.set(k, g); } return [...m].sort((a, b) => b[1][1] - a[1][1]).slice(0, 300); }, [f.scope, rows, items.data]);
  const results = useMemo(() => new Map(cfg.value.map((e) => { const last = e.scope === "produto" ? lastItem : lastSale; return [e.id, last ? [30, 60].map((d) => entryResult(e, d, (rows || []) as any, items.data?.rows || [], last)) : [null, null]] as const; })), [cfg.value, rows, items.data, lastSale, lastItem]);
  const save = async (change: (l: Entry[]) => Entry[], msg: string) => { try { await cfg.save(change); toast.success(msg); return true; } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); return false; } };
  if (cfg.loading || loading) return <Loading />;
  if (error) return <Empty>Não foi possível ler as vendas agora.</Empty>;
  const expected = Number(f.expected.replace(/\./g, "").replace(",", "."));
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div><h2 className="flex items-center gap-2 text-lg font-black"><NotebookPen className="h-5 w-5 text-primary" /> Diário de decisões</h2><p className="text-xs text-muted-foreground">Registre o que foi decidido. O sistema compara a venda depois com a de antes e desconta o movimento do resto da loja; para a loja toda, desconta a época do ano.</p></div>
      {cfg.failed && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler o diário salvo. Atualize a página antes de registrar.</Card>}
      <Card className="space-y-3 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">Nova decisão</h3>
        <label className="block">O que foi decidido<Input className="h-9" maxLength={160} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
        <label className="block">Por quê (sem nome de cliente)<Textarea rows={2} maxLength={600} value={f.why} onChange={(e) => setF({ ...f, why: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><label>Começou em<Input type="date" className="h-9" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></label><label>Onde medir<select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={f.scope} onChange={(e) => setF({ ...f, scope: e.target.value as Scope, target: "" })}>{Object.entries(SCOPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {f.scope !== "loja" && <label className="col-span-2">Qual<select className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}><option value="">Escolha</option>{options.map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>}
          <label>Ganho esperado (R$, opcional)<Input inputMode="decimal" className="h-9" value={f.expected} onChange={(e) => setF({ ...f, expected: e.target.value })} /></label></div>
        <Button size="sm" disabled={!cfg.ready || !f.title.trim() || !f.date || (f.scope !== "loja" && !f.target)} onClick={() => void save((l) => [{ id: crypto.randomUUID(), title: f.title.trim(), why: f.why.trim(), date: f.date, scope: f.scope, target: f.target, expected: expected > 0 ? expected : null }, ...l], "Decisão registrada.").then((ok) => ok && setF(blank))}>Registrar</Button></Card>
      {!cfg.value.length && !cfg.failed && <Empty>Nenhuma decisão registrada ainda.</Empty>}
      {cfg.value.map((e) => <Card key={e.id} className="space-y-2 p-3 text-xs sm:p-4">
        <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words text-sm font-black">{e.title}</h3><p className="text-muted-foreground">{br(e.date)} · {SCOPE[e.scope]}{e.target ? `: ${e.target}` : ""}{e.expected ? ` · esperado ${brl(e.expected)}` : ""}</p>{e.why && <p className="break-words">{e.why}</p>}</div><Button size="sm" variant="ghost" onClick={() => window.confirm("Apagar esta decisão do diário?") && void save((l) => l.filter((x) => x.id !== e.id), "Decisão apagada.")}>Apagar</Button></div>
        <div className="grid gap-2 sm:grid-cols-2">{[30, 60].map((d, i) => { const r = results.get(e.id)?.[i]; if (i && r && r.days <= 30) return null; return <div key={d} className="rounded-md border p-2">{!r ? <><b>{d} dias</b><p className="text-muted-foreground">Ainda sem dados para medir.</p></> : <><b>{r.days < d ? `Parcial: ${r.days} de ${d} dias` : `Em ${d} dias`}</b><p className={`text-sm font-bold ${say(r)[1]}`}>{r.days < 14 ? "Cedo para concluir" : say(r)[0]}</p><p>{r.effect >= 0 ? "+" : "−"}{brl(Math.abs(r.effect))} contra o esperado ({r.ratio >= 1 ? "+" : "−"}{pct(Math.abs(r.ratio - 1) * 100)}).</p><p className="text-muted-foreground">Vendeu {brl(r.after)}; antes {brl(r.before)}; o esperado era {brl(r.expected)}.{r.corrected ? "" : " Sem comparação do movimento geral ou da época do ano."}</p></>}</div>; })}</div></Card>)}
      <p className="text-xs text-muted-foreground">Mostra o que mudou junto com a decisão, e não prova que foi só por causa dela. Duas mudanças no mesmo lugar e na mesma época se misturam.</p>
    </div>);
}
