import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchClientesRecompra } from "@/lib/faturamentoApi";
import { BellRing, Clock, Flame, MessageSquareWarning, Repeat, FileClock, RefreshCw, MessageCircle } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { toast } from "sonner";
import { scoreCart } from "@/lib/intelligence/cartScore";
import { cartRecoveryMessage } from "@/lib/intelligence/messages";
import { normalizeName } from "@/lib/intelligence/forecast";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { useQuery } from "@tanstack/react-query";
import { cartNews, newsText } from "@/lib/intelligence/cartProducts";
import { catalogQuery } from "@/lib/intelligence/queries";
import { doneUntil, loadDone, saveDone, type DoneMap } from "@/lib/intelligence/briefingDone";
import { Empty, Kpi, Loading, brl, fetchAll } from "./shared";

interface Action { key: string; icon: any; tone: string; title: string; detail: string; phone?: string | null; name?: string | null; message?: string; value?: number; email?: string | null; items?: any[] }
/** Responder quem está esperando não é contato de venda: fica fora do registro. */
const FROM: Record<string, string> = { cart: "carrinho", prop: "orcamento", re: "ritmo" };
interface Section { id: string; label: string; icon: any; hint: string; items: Action[] }

const daysSince = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86400000);

/** #4 — Briefing do dia: o que cada vendedor deve fazer hoje, pronto para agir. */
export default function BriefingTab() {
  const { user } = useAuth();
  const scope = useSellerScope();
  const [sections, setSections] = useState<Section[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);
  const site = useQuery(catalogQuery).data;
  const [done, setDone] = useState<DoneMap>({});
  const [target, setTarget] = useState<Action | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(startLoading());
    try {
      const now = Date.now();
      const since72 = new Date(now - 72 * 3600000).toISOString();
      const since7d = new Date(now - 7 * 86400000).toISOString();
      const since365 = new Date(now - 365 * 86400000).toISOString().slice(0, 10);

      const bad: string[] = [];
      // Falha de leitura não pode parecer lista em dia: o nome do que faltou aparece na tela.
      const safe = async (label: string, q: PromiseLike<any>): Promise<any[]> => { try { const r = await q; if (r.error) throw r.error; return r.data || []; } catch (e: any) { console.error("Briefing:", label, e?.message || e); bad.push(label); return []; } };
      const mineFilter = (q: any, col: string) => (scope.isAdmin ? q : q.eq(col, user.id));

      const [carts, proposals, convs, sales] = await Promise.all([
        safe("carrinhos", mineFilter((supabase as any).from("abandoned_carts")
          .select("id, customer_name, customer_email, phone, total_value, items, updated_at, is_returning, checkout_step, coupon_code, recovered_at, assigned_seller_id")
          .gte("updated_at", since72).is("recovered_at", null).eq("source_type", "quote").limit(500), "assigned_seller_id")),
        safe("propostas", mineFilter((supabase as any).from("pdv_orders")
          .select("id, customer_name, customer_phone, total_value, status, created_at, seller_id, sent_via_whatsapp_at")
          .in("status", ["awaiting_payment", "sent"]).gte("created_at", since7d).limit(500), "seller_id")),
        safe("conversas", (supabase as any).from("whatsapp_conversations").select("id, contact_name, contact_phone, unread_count, last_message_at, last_message_preview, status")
          .gt("unread_count", 0).eq("status", "open").order("last_message_at", { ascending: true }).limit(200)),
        fetchClientesRecompra(since365).catch((e) => { console.error("Briefing: recompra", e?.message || e); bad.push("recompra"); return []; }),
      ]);

      // 1) Carrinhos quentes
      const hot: Action[] = carts
        .map((c: any) => ({ c, s: scoreCart(c) }))
        .filter((x: any) => x.s.score >= 55 && x.c.phone)
        .sort((a: any, b: any) => b.s.score - a.s.score).slice(0, 40)
        .map(({ c, s }: any) => ({
          key: `cart-${c.id}`, icon: Flame, tone: "text-rose-600", title: `${c.customer_name || "Visitante"} — ${brl(c.total_value)}`,
          detail: `Nota ${s.score}: ${s.reasons.join(", ")}`, phone: c.phone, email: c.customer_email, name: c.customer_name, value: Number(c.total_value || 0),
          items: c.items || [],
        }));

      // 2) Propostas sem retorno há mais de 24h
      const stale: Action[] = proposals
        .filter((p: any) => now - new Date(p.created_at).getTime() > 24 * 3600000)
        .sort((a: any, b: any) => Number(b.total_value) - Number(a.total_value)).slice(0, 40)
        .map((p: any) => ({
          key: `prop-${p.id}`, icon: FileClock, tone: "text-amber-600", title: `${p.customer_name || "Cliente"} — ${brl(p.total_value)}`,
          detail: `Proposta ${p.sent_via_whatsapp_at ? "enviada" : "gerada"} há ${daysSince(p.created_at)} dia(s) e ainda não paga`,
          phone: p.customer_phone, name: p.customer_name, value: Number(p.total_value || 0),
          message: `Olá${p.customer_name ? ` ${String(p.customer_name).split(" ")[0]}` : ""}, tudo bem? Passando para saber se você conseguiu avaliar a proposta que te enviei. Posso ajustar algo para fecharmos?`,
        }));

      // 3) Conversas esperando resposta há mais de 1h
      const waiting: Action[] = convs
        .filter((c: any) => now - new Date(c.last_message_at).getTime() > 3600000)
        .slice(0, 40).map((c: any) => {
          const h = Math.floor((now - new Date(c.last_message_at).getTime()) / 3600000);
          return {
            key: `conv-${c.id}`, icon: MessageSquareWarning, tone: "text-blue-600",
            title: `${c.contact_name || c.contact_phone}`, detail: `Aguardando resposta há ${h < 48 ? `${h}h` : `${Math.floor(h / 24)}d`}: “${String(c.last_message_preview || "").slice(0, 70)}”`,
            phone: c.contact_phone, name: c.contact_name, message: "",
          };
        });

      // 4) Hora de recomprar: passou do ciclo médio do cliente (mín. 2 compras)
      const byCustomer = new Map<string, { name: string; phone: string | null; dates: string[]; total: number; seller: string }>();
      sales.forEach((c) => byCustomer.set(c.chave, { name: c.nome, phone: c.telefone, dates: c.dias, total: c.total, seller: c.vendedor }));
      const repurchase: Action[] = [...byCustomer.values()]
        .filter((c) => scope.isAdmin || !scope.sellerName || normalizeName(c.seller) === normalizeName(scope.sellerName))
        .map((c) => {
          const days = [...new Set(c.dates)].sort();
          if (days.length < 2) return null;
          const gaps = days.slice(1).map((d, i) => (new Date(d).getTime() - new Date(days[i]).getTime()) / 86400000);
          const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
          const since = daysSince(days[days.length - 1]);
          if (avg < 7 || since < avg || since > avg * 3) return null;
          return { c, avg, since };
        }).filter(Boolean).sort((a: any, b: any) => b.c.total - a.c.total).slice(0, 40)
        .map(({ c, avg, since }: any) => ({
          key: `re-${c.name}`, icon: Repeat, tone: "text-emerald-600", title: `${c.name}`,
          detail: `Compra a cada ~${Math.round(avg)} dias; última há ${since} dias · já comprou ${brl(c.total)} no ano`,
          phone: c.phone, name: c.name, value: c.total,
          message: `Olá ${String(c.name).split(" ")[0]}, tudo bem? Faz um tempinho desde o seu último pedido. Está precisando repor algo? Posso preparar um orçamento para você.`,
        }));

      setFailed(bad);
      setSections([
        { id: "hot", label: "Carrinhos quentes", icon: Flame, hint: "nota ≥ 55 e com WhatsApp", items: hot },
        { id: "stale", label: "Propostas sem retorno", icon: FileClock, hint: "mais de 24h sem pagamento", items: stale },
        { id: "waiting", label: "Clientes esperando resposta", icon: MessageSquareWarning, hint: "mensagem sem resposta há mais de 1h", items: waiting },
        { id: "repurchase", label: "Hora de recomprar", icon: Repeat, hint: "passou do ciclo médio de compra", items: repurchase },
      ]);
    } catch (e: any) { toast.error("Erro ao montar o briefing: " + (e?.message || e)); }
    finally { setLoading(false); }
  }, [user?.id, scope.isAdmin, scope.sellerName]);

  useEffect(() => { load(); }, [load]);
  useOnDataChanged(load);

  useEffect(() => { setDone(user?.id ? loadDone(user.id) : {}); }, [user?.id]);
  const mark = (keys: string[], on: boolean) => {
    const next = { ...done };
    for (const k of keys) if (on) next[k] = doneUntil(k); else delete next[k];
    setDone(next); if (user?.id) saveDone(user.id, next);
  };
  // Tira o que já foi feito e puxa o próximo da fila: sempre 10 por bloco.
  const visible = useMemo(() => sections.map((s) => ({ ...s, items: s.items.filter((i) => !done[i.key]).slice(0, 10) })), [sections, done]);
  const hidden = useMemo(() => sections.flatMap((s) => s.items).filter((i) => done[i.key]).map((i) => i.key), [sections, done]);
  const total = visible.reduce((a, s) => a + s.items.length, 0);
  const money = visible.reduce((a, s) => a + s.items.reduce((x, i) => x + (i.value || 0), 0), 0);

  const note = (items: any[]) => { const n = cartNews(items, site); return <>{n.drops.length > 0 && <p className="text-emerald-600">Ficou mais barato: {n.drops.map((d) => `${d.name}, de ${brl(d.was)} por ${brl(d.now)}`).join("; ")}</p>}{n.out.length > 0 && <p className="text-amber-600">Sem estoque no site: {n.out.join(", ")}</p>}</>; };
  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><BellRing className="h-5 w-5 text-primary" /> Briefing de hoje</h2>
          <p className="text-xs text-muted-foreground">{scope.isAdmin ? "Visão da equipe." : "Suas prioridades."} Cada linha tem a mensagem pronta. O que você envia ou marca como feito sai da lista e entra o próximo.</p>
        </div>
        <Button size="sm" variant="outline" className="h-8" onClick={load} aria-label="Atualizar"><RefreshCw className="h-4 w-4" /></Button>
      </div>

      {loading ? <Loading /> : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi icon={BellRing} label="Ações para hoje" value={total} />
            <Kpi icon={Clock} label="Valor envolvido" value={brl(money)} />
            {visible.slice(0, 2).map((s) => <Kpi key={s.id} icon={s.icon} label={s.label} value={s.items.length} />)}
          </div>
          {hidden.length > 0 && <p className="text-xs"><b>{hidden.length}</b> já feita(s) e fora da lista. <button type="button" className="font-semibold text-primary" onClick={() => mark(hidden, false)}>Mostrar de novo</button></p>}
          {failed.length > 0 && <p className="text-xs text-amber-600">Não foi possível ler agora: {failed.join(", ")}. A lista abaixo está incompleta. <button type="button" className="font-semibold underline" onClick={() => void load()}>Tentar de novo</button></p>}
          {total === 0 && !failed.length && <Empty>Nada urgente por enquanto. 🎉</Empty>}
          {visible.filter((s) => s.items.length > 0).map((s) => (
            <div key={s.id} className="space-y-2">
              <h3 className="text-sm font-black flex items-center gap-2"><s.icon className="h-4 w-4" /> {s.label} <Badge variant="secondary">{s.items.length}</Badge> <span className="text-[11px] font-normal text-muted-foreground">{s.hint}</span></h3>
              <Card className="divide-y">
                {s.items.map((a) => (
                  <div key={a.key} className="p-2.5 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0"><p className={`font-bold truncate ${a.tone}`}>{a.title}</p><p className="text-muted-foreground truncate">{a.detail}</p>{a.items && note(a.items)}</div>
                    <div className="flex shrink-0 gap-1"><Button size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => mark([a.key], true)}>Feito</Button>
                    <Button size="sm" className="h-7 text-[11px] gap-1 shrink-0" disabled={!a.phone} onClick={() => setTarget(a)}><MessageCircle className="h-3 w-3" /> WhatsApp</Button></div>
                  </div>
                ))}
              </Card>
            </div>
          ))}
        </>
      )}

      <WhatsAppSendModal analysis={target ? FROM[target.key.split("-")[0]] : undefined} contactEmail={target?.email} open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.name || ""} contactPhone={target?.phone || ""} defaultMessage={target?.items ? cartRecoveryMessage({ name: target.name, items: target.items, news: newsText(cartNews(target.items, site)) }) : target?.message || ""} onSuccess={() => { if (target) mark([target.key], true); setTarget(null); }} />
    </div>
  );
}
