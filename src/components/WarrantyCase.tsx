import { useState } from "react";
import { Camera, ChevronDown, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useQuotes";
import { usePhotos, type useWarranty } from "@/hooks/useWarranty";
import { notifySeller } from "@/lib/intelligence/passLead";
import { BLAME, DEFECTS, SOLVED, STATUS, br, daysLeft, isOpen, leftText, mailFor, moneyIn, type Blame, type Case, type Event, type Status } from "@/lib/intelligence/warranty";
import { mailto } from "../../supabase/functions/_shared/recovery";

const field = "h-10 w-full rounded-md border bg-background px-2 text-sm";
const CHARGE = { "": "não cobrado", cobrado: "cobrado", aceito: "aceito", negado: "negado" };

function Detail({ c, today, api }: { c: Case; today: string; api: ReturnType<typeof useWarranty> }) {
  const { user, isAdmin, sellerAssignment } = useAuth(), team = useTeam(), photos = usePhotos(c.photos), [busy, setBusy] = useState(false), [note, setNote] = useState("");
  const [status, setStatus] = useState<Status>(c.status), [solved, setSolved] = useState(c.resolution), [cost, setCost] = useState(Number(c.cost) ? Number(c.cost).toFixed(2).replace(".", ",") : ""), [blame, setBlame] = useState<Blame>(c.blame), [to, setTo] = useState(c.charge_to), [due, setDue] = useState(c.due_on);
  const who = (id?: string | null) => (id === user?.id ? "Você" : team.data?.find(([u]) => u === id)?.[1] || "Outra pessoa"), mail = mailFor(c, sellerAssignment?.seller_name || ""), tel = c.customer_phone.replace(/\D/g, "").replace(/^55(?=\d{10,11}$)/, "");
  const run = async (f: () => Promise<string>) => { setBusy(true); try { toast.success(await f()); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const save = () => {
    const v = moneyIn(cost); if (v === null) return void toast.error("Confira o valor do custo."); if (!due) return void toast.error("Informe o prazo.");
    if (status === "resolvido" && !solved) return void toast.error("Escolha como foi resolvido."); if (status === "recusado" && c.status !== "recusado" && !note.trim()) return void toast.error("Escreva o motivo da recusa na anotação.");
    void run(async () => { const closed = !isOpen({ status }); await api.change(c.id, { status, resolution: solved, cost: v, blame, charge_to: to.trim(), due_on: due, closed_on: closed ? c.closed_on || today : null, note: note.trim() || undefined }); setNote(""); return "Caso atualizado"; });
  };
  const pass = (id: string) => void run(async () => { await api.change(c.id, { assigned_to: id }); const ok = await notifySeller(id, user!.id, 1, `Você recebeu o caso nº ${c.code} em Garantias e defeitos. Veja em Vendas > Inteligência > Atendimento.`).catch(() => false); return ok ? "Caso passado, com aviso no sino" : "Caso passado, mas o aviso no sino falhou"; });
  const line = (e: Event) => [e.status && STATUS[e.status], e.resolution && `solução: ${e.resolution.toLowerCase()}`, e.to && `passado para ${who(e.to)}`, e.charge && `cobrança: ${CHARGE[e.charge]}`, e.due && `prazo: ${br(e.due)}`, e.note].filter(Boolean).join(". ");
  return (
    <div className="space-y-3 border-t pt-3">
      <p>{[c.customer_name || "Sem nome", c.order_number && `pedido ${c.order_number}`, c.sku && `SKU ${c.sku}`, c.bought_on && `comprou em ${br(c.bought_on)}`, c.received_on && `recebeu em ${br(c.received_on)}`].filter(Boolean).join(", ")}</p>{c.detail && <p className="whitespace-pre-wrap break-words">{c.detail}</p>}
      {c.photos.length > 0 && (photos.error ? <p className="text-amber-600">Não foi possível abrir as fotos agora.</p> : <div className="flex flex-wrap gap-2">{photos.data?.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={`Foto ${i + 1} do caso ${c.code}`} className="h-20 w-20 rounded border object-cover" /></a>)}</div>)}
      <div className="flex flex-wrap gap-1.5">
        {c.customer_email && <Button asChild size="sm" variant="outline" className="h-9"><a href={mailto(c.customer_email, mail)}><Mail className="mr-1 h-3.5 w-3.5" />E-mail</a></Button>}
        {tel.length >= 10 && <Button asChild size="sm" variant="outline" className="h-9"><a href={`tel:+55${tel}`}><Phone className="mr-1 h-3.5 w-3.5" />Ligar</a></Button>}
        <label className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-md border px-3 text-sm focus-within:ring-2 focus-within:ring-ring"><Camera className="h-3.5 w-3.5" />Anexar foto<input type="file" accept="image/*" multiple className="sr-only" disabled={busy} onChange={(e) => { const l = [...(e.target.files || [])]; e.target.value = ""; if (l.length) void run(async () => { await api.attach(c, l); return "Foto anexada"; }); }} /></label>
        {isAdmin && <select aria-label="Passar caso para" className="h-9 max-w-[11rem] rounded-md border bg-background px-2" disabled={busy} value="" onChange={(e) => { if (e.target.value) pass(e.target.value); }}><option value="">Com: {who(c.assigned_to)}</option>{team.data?.filter(([u]) => u !== c.assigned_to).map(([u, n]) => <option key={u} value={u}>Passar para {n}</option>)}</select>}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">Situação<select className={field} value={status} onChange={(e) => setStatus(e.target.value as Status)}>{Object.entries(STATUS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="space-y-1">Solução<select className={field} value={solved} onChange={(e) => setSolved(e.target.value)}><option value="">Ainda não definida</option>{SOLVED.map((s) => <option key={s}>{s}</option>)}</select></label>
        <label className="space-y-1">Quem causou<select className={field} value={blame} onChange={(e) => setBlame(e.target.value as Blame)}><option value="">Ainda não sei</option>{Object.entries(BLAME).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select></label>
        {(blame === "fabrica" || blame === "transportadora") && <label className="space-y-1">Nome da {blame === "fabrica" ? "fábrica" : "transportadora"}<Input className="h-10" value={to} onChange={(e) => setTo(e.target.value)} /></label>}
        <label className="space-y-1">Quanto custou (R$)<Input className="h-10" inputMode="decimal" placeholder="Peça, frete e desconto" value={cost} onChange={(e) => setCost(e.target.value)} /></label>
        <label className="space-y-1">Prazo<Input className="h-10" type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <label className="space-y-1 sm:col-span-2">Anotação<Textarea rows={2} placeholder="O que foi feito ou combinado" value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      <Button disabled={busy} onClick={save}>Salvar</Button>
      <div className="space-y-1"><b>Histórico</b>{[...c.history].reverse().map((e, i) => <p key={i} className="break-words"><span className="text-muted-foreground">{new Date(e.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}, {who(e.by)}:</span> {line(e)}</p>)}</div>
    </div>);
}

export default function WarrantyCase({ c, today, api, open, onToggle }: { c: Case; today: string; api: ReturnType<typeof useWarranty>; open: boolean; onToggle: () => void }) {
  const live = isOpen(c), left = daysLeft(c, today);
  return (
    <Card className={`space-y-3 p-3 text-xs ${live && left < 0 ? "border-rose-500/60" : live && left <= 5 ? "border-amber-500/60" : ""}`}>
      <button type="button" aria-expanded={open} className="flex w-full items-start justify-between gap-2 text-left" onClick={onToggle}>
        <span className="min-w-0"><b className="block break-words text-sm">{c.product.split("\n")[0]}</b><span className="block text-muted-foreground">Nº {c.code}, {c.customer_name || "sem nome"}. {DEFECTS[c.defect]?.[0] || "Outro"}{c.photos.length ? `. ${c.photos.length} ${c.photos.length === 1 ? "foto" : "fotos"}` : ""}</span></span>
        <span className="flex shrink-0 items-start gap-1 text-right"><span><b className="block">{STATUS[c.status]}</b><span className={live && left < 0 ? "text-rose-600" : live && left <= 5 ? "text-amber-600" : "text-muted-foreground"}>{live ? leftText(left) : c.closed_on ? br(c.closed_on) : ""}</span></span><ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} /></span>
      </button>{open && <Detail key={c.id} c={c} today={today} api={api} />}
    </Card>);
}
