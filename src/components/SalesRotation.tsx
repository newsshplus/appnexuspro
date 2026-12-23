import { useEffect, useState } from "react";
import { CalendarOff, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { readAuto, readLastSeen, readReach, useRotation } from "@/hooks/useRotation";
import { SEEN_DAYS, awayUntil, brDate, brDay, seenLately, type Away, type Rotation } from "../../supabase/functions/_shared/rotation";

/** Para o gestor: quem está de férias ou folga fica fora do sorteio, e em quanto tempo o carrinho sem contato passa adiante. */
export default function SalesRotation({ team, onClose }: { team: [string, string][]; onClose: () => void }) {
  const { rotation, failed, retry, save } = useRotation(), [days, setDays] = useState("1"), [away, setAway] = useState<Record<string, Partial<Away>>>({}), [busy, setBusy] = useState(false);
  useEffect(() => { if (rotation) { setDays(String(rotation.days)); setAway(Object.fromEntries(Object.entries(rotation.away).filter(([, a]) => a.to >= brDay()))); } }, [rotation]);
  const auto = useQuery({ queryKey: ["sales-auto-status"], staleTime: 60_000, retry: false, queryFn: readAuto });
  const seen = useQuery({ queryKey: ["sales-seen"], staleTime: 60_000, retry: false, queryFn: readLastSeen }).data;
  const ids = team.map(([id]) => id), reach = useQuery({ queryKey: ["draw-reach", ids], staleTime: 60_000, retry: false, queryFn: () => readReach(ids) }).data;
  const gets = (id: string) => { const p = reach?.people[id]; if (!p) return null; if (!p.carts) return "Fora do sorteio: o usuário não tem perfil de vendedor."; if (!reach.inboxes.length) return "Recebe carrinhos."; return p.inboxes.length ? `Recebe carrinhos e conversas (${p.inboxes.join(", ")}).` : "Recebe carrinhos, mas não conversas: sem permissão de envio no WhatsApp."; };
  // O campo de data só avisa a página quando a data está completa; apagar é percebido ao sair dele.
  const put = (id: string, k: keyof Away, v: string) => setAway((s) => ({ ...s, [id]: { ...s[id], [k]: v } }));
  const store = async () => {
    const out: Rotation = { days: Number(days), away: {} };
    for (const [id, a] of Object.entries(away)) {
      if (!a.from && !a.to) continue;
      const name = team.find(([t]) => t === id)?.[1]; if (!name) continue;
      if (!a.from || !a.to) return void toast.error(`Preencha as duas datas de ${name}.`);
      if (a.to < a.from) return void toast.error(`A volta de ${name} está antes da saída.`);
      const c = a.cover && team.some(([t]) => t === a.cover) ? a.cover : "", other = c ? away[c] : undefined;
      if (c && other?.from && other.to && other.from <= a.to && a.from <= other.to) return void toast.error(`${team.find(([t]) => t === c)?.[1]} também estará ausente e não pode cobrir ${name}.`);
      out.away[id] = { from: a.from, to: a.to, ...(c ? { cover: c } : {}) };
    }
    setBusy(true);
    try { await save(out); toast.success("Salvo. Já vale para o próximo sorteio."); onClose(); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); }
  };
  return (
    <Card className="space-y-3 p-3 text-xs">
      <div><h3 className="flex items-center gap-2 text-sm font-black"><CalendarOff className="h-4 w-4 text-primary" /> Férias e sorteio</h3><p className="text-muted-foreground">Quem está ausente não recebe cliente novo por sorteio. Os clientes que já são da pessoa continuam com ela. Quem cobre vê esses clientes em Meu dia durante a ausência, e a venda segue a regra de sempre.</p></div>
      {failed ? <p>Não foi possível ler o que está salvo. <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => void retry()}>Tentar de novo</Button></p> : !rotation ? <Loader2 className="h-4 w-4 animate-spin" /> : <>
        <div className="space-y-2">{team.map(([id, name]) => { const until = awayUntil(rotation, id); return (
          <div key={id} className="grid grid-cols-2 items-center gap-2 border-b pb-2 sm:grid-cols-[1fr_auto_auto]">
            <p className="col-span-2 min-w-0 break-words sm:col-span-1"><b>{name}</b>{until && <span className="text-amber-600"> · ausente até {brDate(until)}</span>}{(away[id]?.from || away[id]?.to) && <button type="button" className="ml-2 underline" onClick={() => setAway(({ [id]: _, ...rest }) => rest)}>Limpar</button>}{gets(id) && <span className={`block ${reach?.people[id]?.carts && (reach.people[id].inboxes.length || !reach.inboxes.length) ? "text-muted-foreground" : "text-amber-600"}`}>{gets(id)}</span>}{seen && <span className={`block ${seenLately(seen, id) ? "text-muted-foreground" : "text-amber-600"}`}>{seen[id] ? `Abriu a lista de clientes em ${brDate(seen[id])}.` : "Ainda não abriu a lista de clientes."}</span>}</p>
            <label className="min-w-0">Primeiro dia<Input type="date" className="h-8 text-xs" value={away[id]?.from || ""} onChange={(e) => put(id, "from", e.target.value)} onBlur={(e) => { if (!e.target.value) put(id, "from", ""); }} /></label>
            <label className="min-w-0">Último dia<Input type="date" className="h-8 text-xs" min={away[id]?.from} value={away[id]?.to || ""} onChange={(e) => put(id, "to", e.target.value)} onBlur={(e) => { if (!e.target.value) put(id, "to", ""); }} /></label>
            {(away[id]?.from || away[id]?.to) && <label className="col-span-2 sm:col-span-3">Quem cobre
              <select className="ml-2 h-8 max-w-full rounded-md border bg-background px-2" value={away[id]?.cover || ""} onChange={(e) => put(id, "cover", e.target.value)}><option value="">Ninguém</option>{team.filter(([t]) => t !== id && reach?.people[t]?.carts !== false).map(([t, n]) => <option key={t} value={t}>{n}</option>)}</select></label>}
          </div>); })}</div>
        <label className="block">Carrinho sorteado e sem contato passa para outra pessoa depois de
          <select className="mt-1 block h-8 rounded-md border bg-background px-2" value={days} onChange={(e) => setDays(e.target.value)}>{["0", "1", "2", "3", "5"].map((d) => <option key={d} value={d}>{d === "0" ? "Não passar" : d === "1" ? "1 dia útil" : `${d} dias úteis`}</option>)}</select></label>
        <p className="text-muted-foreground">Feriado nacional não conta no prazo. Só recebe quem abriu a lista de clientes nos últimos {SEEN_DAYS} dias, e no máximo 10 por rodada; sem ninguém nessa condição, o carrinho fica onde está. Passa por até 3 pessoas; depois disso, você é avisado para decidir. Cliente que já tem vendedor nunca muda.</p>
        {!!reach?.empty.length && <p className="text-amber-600">Sem ninguém para o sorteio no WhatsApp: {reach.empty.join(", ")}. Nessas caixas, a conversa sem atendente vai direto para o bolsão. Dê acesso em WhatsApp e Atendimento {">"} Caixas.</p>}
        {auto.data && <p className={auto.data.status === "ok" ? "text-muted-foreground" : "text-amber-600"}><b>Registro automático e repasse.</b> {auto.data.text}</p>}
        <div className="flex gap-2"><Button size="sm" className="h-8 text-xs" disabled={busy} onClick={() => void store()}>{busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}Salvar</Button><Button size="sm" variant="ghost" className="h-8 text-xs" disabled={busy} onClick={onClose}>Fechar</Button></div>
      </>}
    </Card>);
}
