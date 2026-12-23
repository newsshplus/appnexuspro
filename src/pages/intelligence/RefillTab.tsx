import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Repeat } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useCrossSell } from "@/hooks/useCrossSell";
import { supabase } from "@/integrations/supabase/client";
import { refillAgreed, refillDue, refillNote, refills, type Refill } from "@/lib/intelligence/lot5";
import { noteCustomer } from "@/lib/intelligence/passLead";
import { Empty, Loading, brl, fetchAll } from "./shared";

const br = (d: string) => d.split("-").reverse().join("/"), NONE = { every: new Map<string, number>(), open: new Map<string, string>() };
/** Clientes que repõem o mesmo produto com ritmo. O vendedor combina o intervalo e a tarefa volta no "Meu dia". */
export default function RefillTab() {
  const { user } = useAuth(), client = useQueryClient(), items = useCrossSell(true), [find, setFind] = useState(""), [days, setDays] = useState<Record<string, string>>({}), [busy, setBusy] = useState(""), [show, setShow] = useState(40);
  const tasks = useQuery({ queryKey: ["refill-tasks"], staleTime: 60_000, retry: false, queryFn: async () => refillAgreed(await fetchAll<any>((a, b) => (supabase as any).from("crm_tasks").select("id,description,status,due_at,created_at").like("description", "Reposição programada |%").order("created_at", { ascending: true }).order("id").range(a, b))) });
  const deal = tasks.data || NONE, all = useMemo(() => refills((items.data?.rows || []) as any, deal.every), [items.data, deal]);
  if (items.isLoading || tasks.isLoading) return <Loading />;
  if (items.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas por produto agora.</Empty></div>;
  const low = find.trim().toLowerCase(), list = all.filter((r) => !low || `${r.name} ${r.product} ${r.sku}`.toLowerCase().includes(low));
  const plan = async (r: Refill) => {
    const every = Number(days[r.id] ?? r.every); if (!user) return; if (!Number.isInteger(every) || every < 7 || every > 365) { toast.error("Informe um intervalo entre 7 e 365 dias."); return; }
    setBusy(r.id); const date = refillDue(r.last, every);
    try { await noteCustomer({ name: r.name, phone: r.phone, email: r.email }, user.id, refillNote(r, every), date); toast.success(`Programado. Aparece no Meu dia em ${br(date)}.`); await client.invalidateQueries({ queryKey: ["refill-tasks"] }); }
    catch (e: any) { toast.error(`Não foi possível programar: ${e?.message || "falha ao gravar"}`); } finally { setBusy(""); }
  };
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div><h2 className="flex items-center gap-2 text-lg font-black"><Repeat className="h-5 w-5 text-primary" /> Reposição programada</h2><p className="text-muted-foreground">Clientes que compram o mesmo produto com ritmo. Combine de quanto em quanto tempo ele quer receber e programe: a tarefa aparece no seu Meu dia 3 dias antes. Nada é enviado sozinho.</p></div>
      {tasks.error && <p className="text-amber-600">Não consegui ler o que já foi programado. Confira no Meu dia antes de programar de novo.</p>}
      <Input aria-label="Buscar cliente ou produto" className="h-9 max-w-xs" placeholder="Buscar cliente ou produto" value={find} onChange={(e) => setFind(e.target.value)} />
      {!list.length ? <Empty>{all.length ? "Nada encontrado com essa busca." : "Nenhum cliente comprou o mesmo produto 3 vezes com intervalo parecido nos últimos 24 meses."}</Empty> : <>
        <p>{list.length} {list.length === 1 ? "reposição possível" : "reposições possíveis"}, somando <b>{brl(list.reduce((a, r) => a + r.value, 0))}</b> no próximo ciclo.</p>
        {list.slice(0, show).map((r) => { const on = deal.open.get(r.id); return <Card key={r.id} className="flex flex-wrap items-end justify-between gap-2 p-3"><div className="min-w-0 flex-1 basis-56 break-words"><b className="text-sm">{r.name}</b><p>{r.product}</p><p className="text-muted-foreground">Comprou {r.times} vezes, {deal.every.has(r.id) ? "combinado" : "em média"} a cada {r.every} dias · última em {br(r.last)} · costuma levar {r.qty} ({brl(r.value)})</p><p className={r.late ? "font-semibold text-amber-600" : "font-semibold"}>{r.late ? `Passou ${r.late} ${r.late === 1 ? "dia" : "dias"} da data` : `Próxima em ${br(r.next)}`}</p></div>
          {on !== undefined ? <span className="font-semibold text-emerald-600">Programado{on && ` para ${br(on)}`}</span> : <div className="flex items-end gap-2"><label>Repetir a cada (dias)<Input type="number" min={7} max={365} className="h-9 w-24" value={days[r.id] ?? r.every} onChange={(e) => setDays((d) => ({ ...d, [r.id]: e.target.value }))} /></label><Button size="sm" disabled={!!busy || !!tasks.error} onClick={() => void plan(r)}>{busy === r.id ? "Salvando..." : "Programar"}</Button></div>}</Card>; })}
        {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 40)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Quando o cliente comprar de novo, conclua a tarefa e programe o próximo ciclo: o intervalo combinado fica guardado.</p>
    </div>);
}
