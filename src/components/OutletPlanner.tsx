import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { outletGuests, outletItems, outletText } from "@/lib/intelligence/fieldTools";
import type { IdleRow } from "@/lib/intelligence/idleStock";
import type { Prospect } from "@/lib/intelligence/productMoves";
import { brl, brl2, fetchAll } from "@/pages/intelligence/shared";
import { mailto } from "../../supabase/functions/_shared/recovery";

const MAX = 8, day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
/** Outlet fechado: condição do estoque parado só para quem tem motivo para comprar. Nada é enviado nem muda preço sozinho. */
export default function OutletPlanner({ rows, similar }: { rows: IdleRow[]; similar: ((sku: string, name: string, max?: number) => Prospect[]) | null }) {
  const { isAdmin } = useAuth(), [open, setOpen] = useState(false), [picked, setPicked] = useState<string[]>([]), [pct, setPct] = useState(20), [until, setUntil] = useState(day(7)), [done, setDone] = useState<string[]>([]);
  const priced = useMemo(() => rows.filter((r) => r.price), [rows]);
  const cost = useQuery({ queryKey: ["outlet-cost"], enabled: open && isAdmin, staleTime: 30 * 60_000, retry: false, queryFn: async () => { const l = await fetchAll<any>((a, b) => (supabase as any).from("purchases").select("sku,unit_cost_total_brl,purchase_date").gt("unit_cost_total_brl", 0).order("purchase_date", { ascending: true }).order("id").range(a, b)); return new Map<string, number>(l.map((x) => [String(x.sku || "").trim(), Number(x.unit_cost_total_brl)])); } });
  const chosen = useMemo(() => priced.filter((r) => picked.includes(r.sku)), [priced, picked]), items = useMemo(() => outletItems(chosen, cost.data || new Map(), pct), [chosen, cost.data, pct]);
  const guests = useMemo(() => outletGuests(chosen.map((r) => ({ sku: r.sku, people: [...r.interested.map((p) => ({ name: p.name, phone: p.phone, why: "deixou no carrinho" })), ...(similar ? similar(r.sku, r.name, 15) : []).map((p) => ({ name: p.name, phone: p.phone, email: p.email, total: p.total, why: `comprou ${p.bought}` }))] }))), [chosen, similar]);
  if (!priced.length) return null;
  if (!open) return <Card className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"><span><b className="text-sm">Outlet fechado</b><span className="block text-muted-foreground">Escolha produtos parados e veja quem convidar, com o texto pronto.</span></span><Button size="sm" onClick={() => setOpen(true)}>Montar outlet</Button></Card>;
  const copy = async (t: string, id: string) => { try { await navigator.clipboard.writeText(t); setDone((d) => [...d, id]); toast.success("Convite copiado."); } catch { toast.error("O navegador não deixou copiar."); } };
  const loss = items.filter((i) => i.loss), unknown = isAdmin ? items.filter((i) => i.cost === null).length : 0;
  return (
    <Card className="space-y-3 p-3 text-xs"><div className="flex items-center justify-between gap-2"><h3 className="text-sm font-black">Outlet fechado</h3><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Fechar</Button></div>
      <p>1. Escolha até {MAX} produtos ({picked.length} escolhidos)</p>
      <div className="grid max-h-60 gap-1 overflow-y-auto sm:grid-cols-2">{priced.slice(0, 40).map((r) => <label key={r.sku} className="flex min-h-9 items-start gap-2 rounded-md border p-2"><input type="checkbox" className="mt-0.5" checked={picked.includes(r.sku)} disabled={!picked.includes(r.sku) && picked.length >= MAX} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, r.sku] : p.filter((x) => x !== r.sku)))} /><span className="min-w-0 break-words"><b>{r.name}</b><span className="block text-muted-foreground">{r.qty} em estoque · {brl(r.price!)}</span></span></label>)}</div>
      <div className="flex flex-wrap gap-3"><label className="space-y-1"><span className="block">2. Desconto (%)</span><Input type="number" min={1} max={70} className="h-9 w-24" value={pct} onChange={(e) => setPct(Math.max(0, Math.min(70, Number(e.target.value) || 0)))} /></label><label className="space-y-1"><span className="block">3. Válido até</span><Input type="date" min={day(1)} className="h-9 w-40" value={until} onChange={(e) => setUntil(e.target.value)} /></label></div>
      {items.length > 0 && <div className="divide-y rounded-md border">{items.map((i) => <p key={i.sku} className="flex justify-between gap-2 p-2"><span className="min-w-0 break-words">{i.name}</span><span className="shrink-0 text-right"><s className="text-muted-foreground">{brl2(i.price)}</s> <b className={i.loss ? "text-rose-600" : ""}>{brl2(i.offer)}</b>{i.cost !== null && <span className="block text-muted-foreground">custo {brl2(i.cost)}</span>}</span></p>)}</div>}
      {loss.length > 0 && <p className="font-semibold text-rose-600">{loss.length === 1 ? "1 produto fica" : `${loss.length} produtos ficam`} abaixo do custo com este desconto.</p>}
      {unknown > 0 && <p className="text-amber-600">{unknown === 1 ? "1 produto não tem" : `${unknown} produtos não têm`} custo cadastrado: confira antes de oferecer.</p>}
      {items.length > 0 && <><p>4. Quem convidar ({guests.length})</p>{!guests.length ? <p className="text-muted-foreground">{similar ? "Ninguém com contato comprou algo parecido ou deixou estes produtos no carrinho." : "Procurando clientes..."}</p> : <div className="max-h-96 divide-y overflow-y-auto rounded-md border">{guests.map((g) => { const id = g.phone || g.email, t = outletText(g, items, until); return <div key={id} className="flex flex-wrap items-center justify-between gap-2 p-2"><span className="min-w-0 flex-1 basis-40 break-words"><b>{g.name || g.email}</b><span className="block text-muted-foreground">{g.items.length} {g.items.length === 1 ? "produto" : "produtos"} · {g.items[0].why}</span></span><span className="flex gap-1">{g.email && <a className="inline-flex h-8 items-center rounded-md border px-2" href={mailto(g.email, { subject: "Condição especial para você", body: t })}>E-mail</a>}<Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => void copy(t, id)}>{done.includes(id) ? "Copiado" : "Copiar convite"}</Button></span></div>; })}</div>}</>}
      <p className="text-muted-foreground">O preço do site não muda. Aplique o desconto na proposta do PDV, dentro das regras de aprovação.</p>
    </Card>);
}
