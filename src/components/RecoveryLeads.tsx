import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Copy, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePairs } from "@/hooks/useRecovery";
import { useDeadlines } from "@/hooks/useRotation";
import { leadNews, newsText, type CartNews } from "@/lib/intelligence/cartProducts";
import { catalogQuery } from "@/lib/intelligence/queries";
import CustomerNote from "@/components/CustomerNote";
import { passLead } from "@/lib/intelligence/passLead";
import { useAuth } from "@/hooks/useAuth";
import { brl } from "@/pages/intelligence/shared";
import { REASONS, emailFor, mailto, offerFor, type How, type Lead, type Reason, type Source } from "../../supabase/functions/_shared/recovery";

export const SOURCE_LABEL: Record<Source, string> = { carrinho: "Carrinho parado", nao_pago: "Pedido sem pagamento", orcamento: "Orçamento parado", ritmo: "Hora de recomprar", segunda: "Segunda compra" };
const chance = (p: number) => (p < 0.01 ? "menos de 1%" : `${Math.round(p * 100)}%`);

/** Por que este cliente está na lista, com o número que sustenta a chance. */
export function reason(l: Lead): string {
  const days = `${l.since} dia${l.since === 1 ? "" : "s"}`;
  if (l.source === "ritmo") return `Compra a cada ${Math.round(l.rhythm || 0)} dias em média e está há ${days} sem comprar.`;
  if (l.source === "segunda") return `Comprou uma vez, há ${days}, e ainda não voltou.`;
  return `${l.source === "nao_pago" ? `Pedido ${l.what}` : l.what || (l.source === "carrinho" ? "Carrinho" : "Orçamento")}, ${l.since === 0 ? "de hoje" : `há ${days}`}.${l.orders ? ` Já comprou ${l.orders} vez${l.orders > 1 ? "es" : ""}.` : " Ainda não é cliente."}`;
}

function LeadNews({ news: n }: { news?: CartNews }) {
  if (!n) return null;
  return <>
    {!!n.back.length && <p className="break-words text-emerald-600"><b>Voltou ao estoque:</b> {n.back.join(", ")}. Já está no e-mail.</p>}
    {!!n.drops.length && <p className="break-words text-emerald-600"><b>Ficou mais barato:</b> {n.drops.map((d) => `${d.name}, de ${brl(d.was)} por ${brl(d.now)}`).join("; ")}. Já está no e-mail.</p>}
    {!!n.out.length && <p className="break-words text-amber-600"><b>Sem estoque no site:</b> {n.out.join(", ")}.</p>}
  </>;
}

/** Clientes para recuperar: e-mail que o vendedor revisa e envia do próprio e-mail, ligação ou sem interesse. Nada sai sozinho. */
export default function RecoveryLeads({ leads, register, showSeller, sellers = [] }: { leads: Lead[]; register: (l: Lead, how: How, reason?: Reason, until?: string) => Promise<void>; showSeller?: boolean; sellers?: { user_id: string; seller_name: string }[] }) {
  const navigate = useNavigate();
  const { user, sellerAssignment } = useAuth();
  const [target, setTarget] = useState<Lead | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const pairs = usePairs();
  const offers = useMemo(() => new Map(leads.map((l) => [l.key, offerFor(pairs, l.skus)])), [leads, pairs]);

  const site = useQuery(catalogQuery).data, back = useDeadlines().data?.back, news = useMemo(() => new Map(leads.map((l) => [l.key, leadNews(l, site, back)])), [leads, site, back]);
  const open = (l: Lead) => { const m = emailFor(l, sellerAssignment?.seller_name || (user?.user_metadata as any)?.full_name || "", offers.get(l.key)?.name, news.has(l.key) ? newsText(news.get(l.key)!) : ""); setSubject(m.subject); setBody(m.body); setTarget(l); };
  const save = async (l: Lead, how: How, ok: string, why?: Reason) => {
    setBusy(true);
    try { await register(l, how, why); toast.success(ok); return true; } catch { toast.error("Não foi possível registrar o contato. O cliente continua na lista."); return false; } finally { setBusy(false); }
  };
  const pass = async (l: Lead, id: string) => {
    const s = sellers.find((x) => x.user_id === id); if (!s || !user) return;
    setBusy(true);
    try {
      const r = await passLead(l, s, user.id, `Recuperar: ${SOURCE_LABEL[l.source]} · ${brl(l.value)}`, `${reason(l)}${l.base > 0 ? ` Chance de comprar em 30 dias: ${chance(l.p)}.` : ""}`);
      toast.success(`${s.seller_name} recebeu a tarefa e o cliente no CRM.${r.notified ? "" : " O aviso no sino não foi enviado."}`);
    } catch (e: any) { toast.error(`Não foi possível passar o cliente: ${e?.message || "falha ao gravar"}`); setBusy(false); return; }
    await save(l, "repassado", "Fora da sua lista por 15 dias.");
  };
  const copy = async () => { try { await navigator.clipboard.writeText(`${subject}\n\n${body}`); toast.success("Texto copiado."); } catch { toast.error("Não foi possível copiar."); } };

  return (
    <div className="space-y-2">
      {leads.map((l) => (
        <Card key={l.key} className="p-3 text-xs flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <div className="text-sm font-bold break-words">{l.name || "Cliente"} · {brl(l.value)} <Badge variant="secondary" className="text-[10px]">{SOURCE_LABEL[l.source]}</Badge>{l.vip && <Badge className="ml-1 text-[10px]" title="Está entre os clientes que, juntos, fazem metade das vendas dos últimos 12 meses">Compra muito</Badge>}{l.cover && <Badge variant="outline" className="ml-1 whitespace-normal text-[10px]">Cobrindo {l.cover}</Badge>}</div>
            <p className="text-muted-foreground break-words">{reason(l)}{showSeller && ` Vendedor: ${l.seller || "sem vendedor"}.`}</p>
            <LeadNews news={news.get(l.key)} />
            {offers.get(l.key) && <p className="text-muted-foreground break-words">Ofereça também: <b className="text-foreground">{offers.get(l.key)!.name}</b>, que sai junto em {Math.round(offers.get(l.key)!.pct)}% dos pedidos desse produto.</p>}
            <p className="text-muted-foreground">{l.base > 0 ? <>Chance de comprar em 30 dias: <b className="text-foreground">{chance(l.p)}</b>, com base em {l.base.toLocaleString("pt-BR")} casos parecidos.</> : "Ainda sem histórico suficiente para calcular a chance."}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {l.email && <Button size="sm" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => open(l)}><Mail className="h-3.5 w-3.5" /> E-mail</Button>}
            {l.phone && <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy} onClick={async () => { if (await save(l, "ligacao", "Ligação registrada.")) navigate(`/vendas?tab=chamadas&ligar=${encodeURIComponent(l.phone)}`); }}><Phone className="h-3.5 w-3.5" /> Ligar</Button>}
            {!l.cover && <CustomerNote person={l} disabled={busy} onSaved={async (date) => { if (date) await register(l, "agendado", undefined, date); }} />}
            <select aria-label={`Não vai comprar: motivo de ${l.name || "cliente"}`} className="h-8 w-[9.25rem] rounded-md border bg-background px-2 text-xs" disabled={busy} value="" onChange={(e) => { const r = e.target.value as Reason; if (r) void save(l, "sem_interesse", `Registrado. Volta para a lista em ${REASONS[r][1]} dias, se ainda fizer sentido.`, r); }}>
              <option value="">Não vai comprar…</option>
              {(Object.keys(REASONS) as Reason[]).map((r) => <option key={r} value={r}>{REASONS[r][0]}</option>)}
            </select>
            {sellers.length > 0 && <select aria-label={`Passar ${l.name || "cliente"} para um vendedor`} className="h-8 w-[8.25rem] rounded-md border bg-background px-2 text-xs" disabled={busy} value="" onChange={(e) => { if (e.target.value) void pass(l, e.target.value); }}>
              <option value="">Passar para…</option>
              {sellers.map((s) => <option key={s.user_id} value={s.user_id}>{s.seller_name}</option>)}
            </select>}
          </div>
        </Card>
      ))}
      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>E-mail para {target?.name || "o cliente"}</DialogTitle><DialogDescription className="break-words">Revise o texto. Ele abre no seu programa de e-mail para {target?.email} e só sai quando você enviar.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div><Label htmlFor="rec-subject">Assunto</Label><Input id="rec-subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div><Label htmlFor="rec-body">Mensagem</Label><Textarea id="rec-body" rows={11} value={body} onChange={(e) => setBody(e.target.value)} /></div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={async () => { if (!target) return; window.location.href = mailto(target.email, { subject, body }); if (await save(target, "email", "Contato registrado. Envie o e-mail no seu programa.")) setTarget(null); }}><Mail className="mr-1 h-4 w-4" /> Abrir no meu e-mail</Button>
              <Button variant="outline" onClick={() => void copy()}><Copy className="mr-1 h-4 w-4" /> Copiar texto</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
