import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import type { useUnified } from "@/hooks/useTouches";
import { supabase } from "@/integrations/supabase/client";
import type { Unified } from "@/lib/intelligence/contacts";
import { normalizeName } from "@/lib/intelligence/forecast";
import { notifySeller, passLead } from "@/lib/intelligence/passLead";
import { sellerPool } from "../../supabase/functions/_shared/draw";
import type { Lead } from "../../supabase/functions/_shared/recovery";

const DRAW = "sorteio";
export type Row = { u: Unified; id: string; name: string };
/** Passa os primeiros da lista a um vendedor, ou sorteia quem está sem vendedor. Mostra quem recebe e quanto antes de confirmar. */
export default function PassMany({ list, record, title = "Passar vários de uma vez", onPassed }: { list: Unified[]; record: ReturnType<typeof useUnified>["record"]; title?: string; onPassed?: (rows: Row[]) => void }) {
  const { user } = useAuth(), team = useTeam(), [to, setTo] = useState(""), [n, setN] = useState(5), [rows, setRows] = useState<Row[] | null>(null), [busy, setBusy] = useState(false);
  const check = async () => {
    const pick = list.slice(0, n), name = (id: string) => team.data?.find(([u]) => u === id)?.[1] || "";
    if (to !== DRAW) { setRows(pick.map((u) => ({ u, id: to, name: name(to) }))); return; }
    setBusy(true);
    try {
      const pool = (await sellerPool(supabase)).filter(name); if (!pool.length) { toast.error("Não há ninguém para sortear: falta usuário com perfil de vendedor e nome ligado, ou todos estão ausentes."); return; }
      // Quem já tem vendedor na equipe fica com ele. Ordem sorteada, mas dividida por igual: ninguém recebe dois a mais que o outro.
      const own = (u: Unified) => (u.seller ? team.data?.find(([, x]) => normalizeName(x) === normalizeName(u.seller)) : undefined); let k = 0;
      const mixed = pool.map((id) => ({ id, r: Math.random() })).sort((a, b) => a.r - b.r); setRows(pick.map((u) => { const id = own(u)?.[0] ?? mixed[k++ % mixed.length].id; return { u, id, name: name(id) }; }));
    } catch { toast.error("Não foi possível ler a equipe agora."); } finally { setBusy(false); }
  };
  const run = async () => {
    if (!rows || !user) return; setBusy(true); const ok = new Map<string, number>(), bad: string[] = [], passed = new Set<Row>(); let unlogged = 0, quiet = 0;
    for (const row of rows) { const { u, id } = row, m = u.motives[0]; try { await passLead(u.person as unknown as Lead, { user_id: id }, user.id, m.title, u.motives.map((x) => x.why).join(" "), true); ok.set(id, (ok.get(id) || 0) + 1); passed.add(row); } catch { bad.push(u.person.name || "Cliente"); continue; } try { await record(u.person, m.analysis, "repassado", undefined, undefined, m.lead); } catch { unlogged++; } }
    for (const [id, k] of ok) if (!(await notifySeller(id, user.id, k).catch(() => false))) quiet++;
    onPassed?.(rows.filter((r) => passed.has(r))); setBusy(false); setRows(null); const sum = [...ok.values()].reduce((a, b) => a + b, 0);
    if (sum) toast.success(`${sum} ${sum === 1 ? "cliente passado" : "clientes passados"} para ${ok.size === 1 ? rows.find((r) => ok.has(r.id))!.name : `${ok.size} pessoas`}.${quiet ? " Algum aviso no sino não foi enviado." : ""}${unlogged ? ` ${unlogged} podem continuar na lista.` : ""}`);
    if (bad.length) toast.error(`Não foi possível passar: ${bad.join(", ")}.`);
  };
  const by = new Map<string, string[]>(); for (const r of rows || []) by.set(r.name, [...(by.get(r.name) || []), r.u.person.name || "Cliente"]);
  return (
    <Card className="space-y-2 p-3"><b>{title}</b><div className="flex flex-wrap items-center gap-2"><span>Os</span><select aria-label="Quantos clientes" className="h-8 rounded-md border bg-background px-2" value={n} onChange={(e) => { setN(Number(e.target.value)); setRows(null); }}>{[5, 10, 20].map((x) => <option key={x} value={x}>{x}</option>)}</select><span>primeiros para</span><select aria-label="Vendedor" className="h-8 max-w-[11rem] rounded-md border bg-background px-2" value={to} onChange={(e) => { setTo(e.target.value); setRows(null); }}><option value="">escolher...</option><option value={DRAW}>Sortear quem está sem vendedor</option>{(team.data || []).map(([u, name]) => <option key={u} value={u}>{name}</option>)}</select>{!rows && <Button size="sm" className="h-8" disabled={!to || !list.length || busy} onClick={() => void check()}>Conferir</Button>}</div>
      {rows && <div className="space-y-2 rounded-md border border-primary/40 p-2">{[...by].map(([name, l]) => <p key={name} className="break-words"><b>{name}:</b> {l.join(", ")}.</p>)}<p>{rows.length} {rows.length === 1 ? "cliente vai" : "clientes vão"} para a carteira {by.size === 1 ? `de ${rows[0].name}` : "dessas pessoas"} no CRM, com tarefa para hoje no Meu dia. Vendas já feitas, metas e comissão não mudam.</p><div className="flex gap-2"><Button size="sm" disabled={busy} onClick={() => void run()}>{busy ? "Passando..." : by.size === 1 ? `Passar para ${rows[0].name}` : "Passar para a equipe"}</Button><Button size="sm" variant="outline" disabled={busy} onClick={() => setRows(null)}>Cancelar</Button></div></div>}</Card>);
}
