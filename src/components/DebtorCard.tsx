import { useState } from "react";
import { Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import type { useReceivables } from "@/hooks/useReceivables";
import { notifySeller } from "@/lib/intelligence/passLead";
import { STAGE, dunning, leftOf, payment, titleLine, valueIn, type Debtor, type Log, type Title } from "@/lib/intelligence/receivables";
import { br, many } from "@/lib/intelligence/warranty";
import { brl2 } from "@/pages/intelligence/shared";
import { mailto } from "../../supabase/functions/_shared/recovery";

type Api = ReturnType<typeof useReceivables>;
const said = (e: any) => toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`);
/** Baixa de um título: valor cheio já preenchido, aceita pagamento parcial. */
export function PayTitle({ t, today, api, onDone }: { t: Title; today: string; api: Api; onDone: () => void }) {
  const [v, setV] = useState(leftOf(t).toFixed(2).replace(".", ",")), [day, setDay] = useState(today), [busy, setBusy] = useState(false);
  const save = async () => { const n = valueIn(v); if (!n || n <= 0) return void toast.error("Confira o valor recebido."); if (!day || day > today) return void toast.error("Confira a data do pagamento."); setBusy(true); try { const p = payment(t, n, day); await api.change([t.id], p); toast.success(p.status === "pago" ? "Título pago" : `Recebido ${brl2(n)}. Falta ${brl2(leftOf({ ...t, ...p }))}.`); onDone(); } catch (e) { said(e); } finally { setBusy(false); } };
  return <div className="flex flex-wrap items-end gap-2 rounded-lg border p-2"><label className="space-y-1">Recebido (R$)<Input className="h-9 w-32" inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></label><label className="space-y-1">Em<Input className="h-9 w-40" type="date" max={today} value={day} onChange={(e) => setDay(e.target.value)} /></label><Button size="sm" className="h-9" disabled={busy} onClick={() => void save()}>Dar baixa</Button><Button size="sm" variant="ghost" className="h-9" onClick={onDone}>Cancelar</Button></div>;
}

export default function DebtorCard({ d, today, api, manager }: { d: Debtor; today: string; api: Api; manager: boolean }) {
  const { user, sellerAssignment } = useAuth(), team = useTeam(), [pay, setPay] = useState(""), [when, setWhen] = useState(""), [note, setNote] = useState(""), [more, setMore] = useState(false), [busy, setBusy] = useState(false);
  const mail = dunning(d, sellerAssignment?.seller_name || ""), ids = d.titles.map((t) => t.id), tel = d.phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, ""), late = d.worst > 0;
  const run = async (f: () => Promise<string>) => { setBusy(true); try { toast.success(await f()); } catch (e) { said(e); } finally { setBusy(false); } };
  const who = (id?: string | null) => (!id ? "Sistema" : id === user?.id ? "Você" : team.data?.find(([u]) => u === id)?.[1] || "Outra pessoa");
  const pass = (id: string) => void run(async () => { await api.change(ids, { assigned_to: id }); const ok = await notifySeller(id, user!.id, 1, "Você recebeu um cliente para cobrar. Veja em Vendas > Inteligência > Atendimento > Contas a receber.").catch(() => false); return ok ? "Cobrança passada, com aviso no sino" : "Cobrança passada, mas o aviso no sino falhou"; });
  const save = () => { if (!when && !note.trim()) return void toast.error("Escreva o que foi falado ou a data prometida."); if (when && when < today) return void toast.error("A promessa precisa ser de hoje em diante."); void run(async () => { await api.change(ids, { contacted_on: today, ...(when ? { promise_on: when } : {}), note: note.trim() || "Cobrança feita" }); setWhen(""); setNote(""); return when ? `Promessa anotada para ${br(when)}` : "Contato anotado"; }); };
  const said2 = (e: Log) => [e.new && "título lançado", e.status && `situação: ${e.status}`, e.paid !== undefined && `recebido ao todo: ${brl2(Number(e.paid))}`, e.due && `vencimento: ${br(e.due)}`, e.promise && `prometeu pagar em ${br(e.promise)}`, e.to && `passado para ${who(e.to)}`, e.note].filter(Boolean).join(". ");
  const logs = [...new Map(d.titles.flatMap((t) => t.history).map((h) => [`${h.at.slice(0, 16)}|${h.by}|${said2(h)}`, h])).values()].filter(said2).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);
  return (
    <Card className={`space-y-2 p-3 text-xs ${d.broken || d.worst > 30 ? "border-rose-500/60" : d.worst > 7 ? "border-amber-500/60" : ""}`}>
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><b className="break-words text-sm">{d.name}</b><p className={late ? "text-rose-600" : "text-amber-600"}>{late ? `${many(d.worst, "dia", "dias")} de atraso` : d.worst === 0 ? "Vence hoje" : `Vence em ${many(-d.worst, "dia", "dias")}`}</p></div><div className="shrink-0 text-right"><b className="text-sm">{brl2(late ? d.late : d.titles.reduce((a, t) => a + leftOf(t), 0))}</b>{d.open > d.late && late && <p className="text-muted-foreground">deve {brl2(d.open)} ao todo</p>}</div></div>
      {d.broken ? <p className="font-semibold text-rose-600">Prometeu pagar em {br(d.broken)} e não pagou.</p> : d.promise ? <p>Prometeu pagar em {br(d.promise)}.</p> : <p>{STAGE[d.stage][1]}</p>}
      {d.usual !== null && <p className="text-muted-foreground">Costuma pagar {d.usual > 0 ? `${many(d.usual, "dia", "dias")} depois do vencimento` : "em dia"}.</p>}
      {d.titles.map((t) => <div key={t.id} className="space-y-2 border-t pt-2"><div className="flex items-center justify-between gap-2"><span className="min-w-0 break-words first-letter:uppercase">{titleLine(t)}</span>{manager && pay !== t.id && <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => setPay(t.id)}>Pagou</Button>}</div>{pay === t.id && <PayTitle t={t} today={today} api={api} onDone={() => setPay("")} />}</div>)}
      <div className="flex flex-wrap gap-1.5 border-t pt-2">
        {d.email && <Button asChild size="sm" variant="outline" className="h-9"><a href={mailto(d.email, mail)} onClick={() => void run(async () => { await api.change(ids, { contacted_on: today, note: "E-mail de cobrança aberto" }); return "E-mail aberto para você enviar"; })}><Mail className="mr-1 h-3.5 w-3.5" />E-mail</a></Button>}
        {tel.length >= 10 && <Button asChild size="sm" variant="outline" className="h-9"><a href={`tel:+55${tel}`} onClick={() => setMore(true)}><Phone className="mr-1 h-3.5 w-3.5" />Ligar</a></Button>}
        {!d.email && tel.length < 10 && <span className="self-center text-amber-600">Sem e-mail e sem telefone.</span>}
        <Button size="sm" variant="outline" className="h-9" aria-expanded={more} onClick={() => setMore(!more)}>Anotar</Button>
        {manager && <select aria-label={`Passar cobrança de ${d.name} para`} className="h-9 max-w-[11rem] rounded-md border bg-background px-2" disabled={busy} value="" onChange={(e) => { if (e.target.value) pass(e.target.value); }}><option value="">{d.assigned ? `Com: ${who(d.assigned)}` : "Passar para..."}</option>{team.data?.filter(([u]) => u !== d.assigned).map(([u, n]) => <option key={u} value={u}>{n}</option>)}</select>}
      </div>
      {more && <div className="space-y-2 rounded-lg border p-3"><div className="grid gap-2 sm:grid-cols-[10rem_1fr]"><label className="space-y-1">Prometeu pagar em<Input className="h-9" type="date" min={today} value={when} onChange={(e) => setWhen(e.target.value)} /></label><label className="space-y-1">O que foi falado<Input className="h-9" value={note} onChange={(e) => setNote(e.target.value)} /></label></div><Button size="sm" disabled={busy} onClick={save}>Salvar</Button>{logs.map((h, i) => <p key={i} className="break-words"><span className="text-muted-foreground">{new Date(h.at).toLocaleDateString("pt-BR")}, {who(h.by)}:</span> {said2(h)}</p>)}</div>}
    </Card>);
}
