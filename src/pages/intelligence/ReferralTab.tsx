import { useEffect, useMemo, useState } from "react";
import { Copy, Gift } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { phoneKey } from "@/lib/intelligence/messages";
import Partners from "@/components/Partners";
import { buildReferrals, codeRange, inviteMessage, parsePartner, parseReferral, referralLink, type RefConv, type RefMsg, type RefOrder, type Referral } from "@/lib/intelligence/referral";
import { Empty, Kpi, Loading, brl, fetchAll } from "./shared";

const db = supabase as any;
const chunk = <T,>(xs: T[], n: number) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));
type Person = RefConv & { why: string };

/** Indicação: convida quem ficou satisfeito e mostra quem chegou pelo link e quanto comprou. */
export default function ReferralTab() {
  const [people, setPeople] = useState<Person[]>([]);
  const [refs, setRefs] = useState<Referral[]>([]);
  const [number, setNumber] = useState("");
  const [loading, setLoading] = useState(true);
  const [target, setTarget] = useState<Person | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
        const [inb, orders, sv, msgs] = await Promise.all([
          db.from("whatsapp_inboxes").select("provider, phone_number"),
          fetchAll<RefOrder>((a, b) => db.from("pdv_orders").select("whatsapp_conversation_id, customer_phone, status, total_value, created_at").gte("created_at", ago(365)).order("created_at", { ascending: false }).order("id").range(a, b)),
          db.from("whatsapp_postsale_surveys").select("conversation_id, rating").not("rating", "is", null).gte("sent_at", ago(180)).order("sent_at", { ascending: false }).limit(1000), // vendedor não lê as notas: vem vazio
          fetchAll<RefMsg>((a, b) => db.from("whatsapp_messages").select("conversation_id, content, created_at").eq("direction", "in").gte("created_at", ago(365)).ilike("content", "%indicação (___-%").order("created_at").order("id").range(a, b), 5000),
        ]);
        const withPhone = (inb.data || []).filter((i: any) => i.phone_number);
        const official = withPhone.find((i: any) => i.provider === "meta_cloud_api") || withPhone[0];

        const rating = new Map<string, number>();
        for (const s of sv.data || []) if (!rating.has(s.conversation_id)) rating.set(s.conversation_id, s.rating);
        const why = new Map<string, string>();
        for (const [id, n] of rating) if (n >= 4) why.set(id, `Deu nota ${n} no pós-venda`);
        for (const o of orders) if (o.whatsapp_conversation_id && o.status === "paid" && o.created_at >= ago(90) && o.created_at <= ago(7) && (rating.get(o.whatsapp_conversation_id) ?? 5) >= 4 && !why.has(o.whatsapp_conversation_id)) why.set(o.whatsapp_conversation_id, `Comprou em ${new Date(o.created_at).toLocaleDateString("pt-BR")}`);
        const ids = [...why.keys()].slice(0, 300);
        const codes = [...new Set(msgs.map((m) => parseReferral(m.content)).filter(Boolean) as string[])];
        const sel = () => db.from("whatsapp_conversations").select("id, contact_name, contact_phone");
        const found = (await Promise.all([
          ...chunk([...new Set([...ids, ...msgs.map((m) => m.conversation_id)])], 100).map((c) => sel().in("id", c)),
          ...chunk(codes, 20).map((c) => sel().or(c.map((x) => { const [lo, hi] = codeRange(x); return `and(id.gte.${lo},id.lte.${hi})`; }).join(","))),
        ])).flatMap((r: any) => { if (r.error) throw r.error; return r.data || []; });
        const parCodes = [...new Set(msgs.map((m) => parsePartner(m.content)).filter(Boolean) as string[])];
        const partners = (await Promise.all(chunk(parCodes, 20).map((c) => db.from("crm_contacts").select("id, contact_name:full_name, contact_phone:phone").or(c.map((x) => { const [lo, hi] = codeRange(x); return `and(id.gte.${lo},id.lte.${hi})`; }).join(","))))).flatMap((r: any) => { if (r.error) throw r.error; return r.data || []; }) as RefConv[];
        const convs = [...new Map<string, RefConv>(found.map((c: RefConv) => [c.id, c])).values()];
        const byId = new Map(convs.map((c) => [c.id, c])), seen = new Set<string>();
        if (!alive) return;
        setNumber(official?.phone_number || "");
        setRefs(buildReferrals(msgs, convs, orders, partners));
        setPeople(ids.map((id) => ({ ...byId.get(id)!, why: why.get(id)! })).filter((p) => { const k = phoneKey(p.contact_phone); if (!p.id || !k || seen.has(k)) return false; seen.add(k); return true; }));
      } catch (e: any) { toast.error("Erro ao carregar as indicações: " + (e?.message || e)); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, []);

  const ok = number.replace(/\D/g, "").length >= 10;
  const rank = useMemo(() => {
    const m = new Map<string, { name: string; n: number; paid: number }>();
    for (const r of refs) { const x = m.get(r.from.id) || { name: r.from.contact_name || r.from.contact_phone || "Cliente", n: 0, paid: 0 }; x.n++; x.paid += r.paid; m.set(r.from.id, x); }
    return [...m.values()].sort((a, b) => b.paid - a.paid || b.n - a.n).slice(0, 10);
  }, [refs]);
  const copy = (p: Person) => navigator.clipboard.writeText(referralLink(number, p.id)).then(() => toast.success("Link copiado."), () => toast.error("O navegador não permitiu copiar."));

  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="max-w-2xl">
        <h2 className="text-lg font-black flex items-center gap-2"><Gift className="h-5 w-5 text-primary" /> Indicação de clientes</h2>
        <p className="text-xs text-muted-foreground">Cada cliente tem um link próprio. Quem chega por ele cai no robô normalmente, e o sistema mostra quem indicou e quanto a pessoa comprou.</p>
      </div>
      {loading ? <Loading /> : (
        <>
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <Kpi icon={Gift} label="Indicados" value={refs.length} sub="últimos 12 meses" />
            <Kpi icon={Gift} label="Com proposta" value={refs.filter((r) => r.proposals).length} />
            <Kpi icon={Gift} label="Pago" value={brl(refs.reduce((a, r) => a + r.paid, 0))} />
          </div>
          {rank.length > 0 && <Card className="divide-y text-xs"><h3 className="p-3 text-sm font-black">Quem mais indicou</h3>{rank.map((r, i) => <div key={i} className="flex justify-between gap-2 p-3"><span>{r.name} · {r.n} indicado(s)</span><b>{brl(r.paid)}</b></div>)}</Card>}
          {refs.length > 0 && <Card className="divide-y text-xs"><h3 className="p-3 text-sm font-black">Últimos indicados</h3>{refs.slice(0, 20).map((r) => <div key={r.to.id} className="flex justify-between gap-2 p-3"><span><b>{r.to.contact_name || r.to.contact_phone}</b><span className="block text-muted-foreground">por {r.from.contact_name || r.from.contact_phone} em {new Date(r.at).toLocaleDateString("pt-BR")}</span></span><span className="shrink-0">{r.paid ? <b>{brl(r.paid)}</b> : r.proposals ? "com proposta" : "em conversa"}</span></div>)}</Card>}
          <Partners number={number} refs={refs} />
          <h3 className="text-sm font-black">Quem convidar agora</h3>
          <label className="block text-xs space-y-1"><span>Número que recebe os indicados (use o da API oficial)</span><Input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="55 + DDD + número" inputMode="tel" className="max-w-xs" /></label>
          {people.length === 0 ? <Empty>Ninguém para convidar ainda. Aparecem aqui quem deu nota 4 ou 5 no pós-venda e quem pagou uma proposta entre 7 e 90 dias atrás.</Empty> : people.slice(0, 60).map((p) => (
            <Card key={p.id} className="flex items-center justify-between gap-3 p-3 text-xs">
              <div className="min-w-0"><p className="font-bold text-sm break-words">{p.contact_name || p.contact_phone}</p><p className="text-muted-foreground">{p.why}</p></div>
              <div className="flex shrink-0 gap-1.5"><Button size="sm" variant="ghost" disabled={!ok} aria-label="Copiar link" onClick={() => void copy(p)}><Copy className="h-3.5 w-3.5" /></Button><Button size="sm" variant="outline" disabled={!ok} onClick={() => setTarget(p)}>Convidar</Button></div>
            </Card>))}
          <p className="text-[11px] text-muted-foreground">A mensagem não promete prêmio nem desconto. Se quiser oferecer algo, edite o texto antes de enviar.</p>
        </>
      )}
      <WhatsAppSendModal open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.contact_name || ""} contactPhone={target?.contact_phone || ""} defaultMessage={target ? inviteMessage(target.contact_name, referralLink(number, target.id)) : ""} onSuccess={() => setTarget(null)} />
    </div>
  );
}
