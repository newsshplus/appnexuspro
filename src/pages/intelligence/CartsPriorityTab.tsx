import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, MessageCircle, RefreshCw, Send, TrendingUp, Wallet } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { toast } from "sonner";
import { scoreCart, type CartScore } from "@/lib/intelligence/cartScore";
import { cartRecoveryMessage } from "@/lib/intelligence/messages";
import { Empty, Kpi, Loading, brl, fetchAll, pct } from "./shared";

interface Cart {
  id: string; magento_quote_id: string; customer_name: string | null; customer_email: string | null; phone: string | null;
  total_value: number | null; items: any[] | null; updated_at: string | null; is_returning: boolean | null;
  checkout_step: string | null; coupon_code: string | null; recovered_at: string | null; recovered_value: number | null;
  assigned_seller_id: string | null; source_type: string | null;
}
interface Ranked extends Cart { s: CartScore; contactedAt: string | null }

const TONE = { quente: "bg-rose-500/15 text-rose-600", morno: "bg-amber-500/15 text-amber-600", frio: "bg-muted text-muted-foreground" } as const;

/** #2 — Carrinhos abandonados priorizados por nota, com envio pelo WhatsApp do sistema e medição de receita recuperada. */
export default function CartsPriorityTab() {
  const { user, isAdmin } = useAuth();
  const [carts, setCarts] = useState<Cart[]>([]);
  const [log, setLog] = useState<{ cart_id: string; sent_at: string }[]>([]);
  const [template, setTemplate] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [mine, setMine] = useState(!isAdmin);
  const [target, setTarget] = useState<Ranked | null>(null);

  const load = useCallback(async () => {
    setLoading(startLoading());
    try {
      const since = new Date(Date.now() - 30 * 86400000).toISOString();
      const [c, l, t] = await Promise.all([
        fetchAll((a, b) => (supabase as any).from("abandoned_carts")
          .select("id, magento_quote_id, customer_name, customer_email, phone, total_value, items, updated_at, is_returning, checkout_step, coupon_code, recovered_at, recovered_value, assigned_seller_id, source_type")
          .gte("updated_at", since).eq("source_type", "quote").order("updated_at", { ascending: false }).range(a, b), 5000),
        (supabase as any).from("cart_recovery_log").select("cart_id, sent_at").gte("sent_at", since).limit(5000).then((r: any) => r.data || []),
        (supabase as any).from("abandoned_cart_triggers").select("message_template").eq("is_active", true).limit(1).maybeSingle().then((r: any) => r.data?.message_template || null),
      ]);
      setCarts(c); setLog(l); setTemplate(t);
    } catch (e: any) { toast.error("Erro ao carregar carrinhos: " + (e?.message || e)); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);
  useOnDataChanged(load);

  const lastContact = useMemo(() => {
    const m = new Map<string, string>();
    log.forEach((r) => { const cur = m.get(r.cart_id); if (!cur || r.sent_at > cur) m.set(r.cart_id, r.sent_at); });
    return m;
  }, [log]);

  const open = useMemo<Ranked[]>(() => carts
    .filter((c) => !c.recovered_at)
    .filter((c) => !mine || c.assigned_seller_id === user?.id)
    .map((c) => {
      const contactedAt = lastContact.get(c.id) || null;
      const hrs = contactedAt ? (Date.now() - new Date(contactedAt).getTime()) / 3600000 : null;
      return { ...c, contactedAt, s: scoreCart(c, new Date(), hrs) };
    })
    .sort((a, b) => b.s.score - a.s.score), [carts, lastContact, mine, user?.id]);

  // Atribuição: recuperado depois de ao menos um contato nosso.
  const recovery = useMemo(() => {
    const contacted = new Set(log.map((l) => l.cart_id));
    const recovered = carts.filter((c) => c.recovered_at && contacted.has(c.id));
    const contactedCarts = carts.filter((c) => contacted.has(c.id));
    return {
      contacted: contactedCarts.length,
      recovered: recovered.length,
      revenue: recovered.reduce((a, c) => a + Number(c.recovered_value || c.total_value || 0), 0),
      rate: contactedCarts.length ? (recovered.length / contactedCarts.length) * 100 : 0,
    };
  }, [carts, log]);

  const quentes = open.filter((c) => c.s.label === "quente");
  const message = target ? cartRecoveryMessage({ name: target.customer_name, items: target.items || [], template }) : "";

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><Flame className="h-5 w-5 text-primary" /> Carrinhos prioritários</h2>
          <p className="text-xs text-muted-foreground">Nota de 0 a 100 por valor, janela de tempo, recorrência, contato disponível e avanço no checkout. Chame de cima para baixo.</p>
        </div>
        <div className="flex gap-2">
          {isAdmin && <Button size="sm" variant={mine ? "default" : "outline"} className="h-8 text-xs" onClick={() => setMine((v) => !v)}>{mine ? "Só os meus" : "Equipe toda"}</Button>}
          <Button size="sm" variant="outline" className="h-8" onClick={load} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi icon={Flame} label="Carrinhos quentes" value={quentes.length} sub={`${brl(quentes.reduce((a, c) => a + Number(c.total_value || 0), 0))} em jogo`} tone="text-rose-600" />
        <Kpi icon={Wallet} label="Abertos (30 dias)" value={open.length} sub={brl(open.reduce((a, c) => a + Number(c.total_value || 0), 0))} />
        <Kpi icon={Send} label="Contatados" value={recovery.contacted} sub="com mensagem enviada pelo sistema" />
        <Kpi icon={TrendingUp} label="Receita recuperada" value={brl(recovery.revenue)} sub={`${recovery.recovered} carrinhos · ${pct(recovery.rate)} de conversão`} tone="text-emerald-600" />
      </div>

      {loading ? <Loading /> : open.length === 0 ? <Empty>Nenhum carrinho aberto{mine ? " atribuído a você" : ""}.</Empty> : (
        <Card className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground border-b"><tr><th className="p-2">Nota</th><th className="p-2">Cliente</th><th className="p-2">Itens</th><th className="p-2 text-right">Valor</th><th className="p-2">Parado há</th><th className="p-2">Por quê</th><th className="p-2" /></tr></thead>
            <tbody>
              {open.slice(0, 100).map((c) => {
                const hrs = c.updated_at ? (Date.now() - new Date(c.updated_at).getTime()) / 3600000 : null;
                return (
                  <tr key={c.id} className="border-b last:border-0 align-top">
                    <td className="p-2"><Badge variant="outline" className={TONE[c.s.label]}>{c.s.score} · {c.s.label}</Badge></td>
                    <td className="p-2"><div className="font-bold">{c.customer_name || "Visitante"}</div><div className="text-muted-foreground">{c.phone || c.customer_email || "sem contato"}</div></td>
                    <td className="p-2 max-w-[220px] truncate">{(c.items || []).map((i: any) => `${i.qty || 1}x ${i.name}`).join(", ") || "—"}</td>
                    <td className="p-2 text-right font-mono">{brl(c.total_value)}</td>
                    <td className="p-2 whitespace-nowrap">{hrs == null ? "—" : hrs < 48 ? `${Math.round(hrs)}h` : `${Math.round(hrs / 24)}d`}{c.contactedAt && <div className="text-[10px] text-emerald-600">contatado</div>}</td>
                    <td className="p-2 text-muted-foreground">{c.s.reasons.join(" · ") || "—"}</td>
                    <td className="p-2"><Button size="sm" className="h-7 text-[11px] gap-1" disabled={!c.phone} onClick={() => setTarget(c)}><MessageCircle className="h-3 w-3" /> Chamar</Button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <WhatsAppSendModal
        open={!!target}
        onOpenChange={(o) => !o && setTarget(null)}
        contactName={target?.customer_name || ""}
        contactPhone={target?.phone || ""}
        defaultMessage={message}
        onSuccess={async (res) => {
          if (!target || !user) return;
          const meta = (user.user_metadata as any) || {};
          const row = {
            cart_id: target.id, magento_quote_id: target.magento_quote_id, user_id: user.id, seller_name: meta.full_name || user.email,
            customer_name: target.customer_name, customer_email: target.customer_email, phone: target.phone,
            cart_value: target.total_value || 0, priority_score: target.s.score, message, conversation_id: res?.conversation_id ?? null, inbox_id: res?.inbox_id ?? null,
          };
          await (supabase as any).from("cart_recovery_log").insert(row);
          setLog((l) => [...l, { cart_id: target.id, sent_at: new Date().toISOString() }]);
          setTarget(null);
        }}
      />
    </div>
  );
}
