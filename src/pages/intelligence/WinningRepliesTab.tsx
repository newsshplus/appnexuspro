import { useEffect, useMemo, useState } from "react";
import { MessageSquareHeart } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { pickConversations, winningPhrases, winningTraits, type OrderLite, type ReplyConversation, type ReplyMsg } from "@/lib/intelligence/winningReplies";
import { Empty, Loading, fetchAll, pct } from "./shared";

const MAX = 600;
const saveQuick = (text: string) => {
  try {
    const list: string[] = JSON.parse(localStorage.getItem("wa_quick_replies") || "[]");
    if (list.includes(text)) return toast.info("Já está nas suas respostas rápidas.");
    localStorage.setItem("wa_quick_replies", JSON.stringify([...list, text]));
    toast.success("Salva nas respostas rápidas deste aparelho.");
  } catch { toast.error("O navegador não permitiu salvar."); }
};

/** O que as conversas que viraram venda têm de diferente das que não fecharam. */
export default function WinningRepliesTab() {
  const [days, setDays] = useState(90);
  const [convs, setConvs] = useState<ReplyConversation[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const since = new Date(Date.now() - days * 86400000).toISOString();
        const orders = await fetchAll<OrderLite>((a, b) => (supabase as any).from("pdv_orders").select("whatsapp_conversation_id, status, created_at, customer_name")
          .not("whatsapp_conversation_id", "is", null).gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b), 5000);
        const all = pickConversations(orders), picked = all.slice(0, MAX);
        const chunks = Array.from({ length: Math.ceil(picked.length / 40) }, (_, i) => picked.slice(i * 40, i * 40 + 40));
        const byConv = new Map<string, ReplyMsg[]>();
        const oldest = new Date(Date.parse(since) - 7 * 86400000).toISOString();
        for (let i = 0; i < chunks.length; i += 4) {
          const res = await Promise.all(chunks.slice(i, i + 4).map((c) => fetchAll<any>((a, b) => (supabase as any).from("whatsapp_messages")
            .select("conversation_id, direction, content, created_at, media_type").in("conversation_id", c.map((x) => x.id)).gte("created_at", oldest).order("created_at").order("id").range(a, b))));
          res.flat().forEach((m) => { const l = byConv.get(m.conversation_id) || []; l.push(m); byConv.set(m.conversation_id, l); });
        }
        if (!alive) return;
        setTotal(all.length);
        setConvs(picked.map((c) => ({
          id: c.id, paid: c.paid, customer: c.customer,
          messages: (byConv.get(c.id) || []).filter((m) => m.created_at <= c.at && Date.parse(m.created_at) >= Date.parse(c.at) - 7 * 86400000),
        })).filter((c) => c.messages.some((m) => m.direction === "out")));
      } catch (e: any) { toast.error("Erro ao comparar as conversas: " + (e?.message || e)); if (alive) setConvs([]); }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days]);

  const traits = useMemo(() => winningTraits(convs), [convs]);
  const phrases = useMemo(() => winningPhrases(convs), [convs]);
  const paid = convs.filter((c) => c.paid).length;

  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black flex items-center gap-2"><MessageSquareHeart className="h-5 w-5 text-primary" /> Respostas que vendem</h2>
          <p className="text-xs text-muted-foreground">Compara o que dissemos (vendedor ou robô) nos 7 dias antes da proposta, nas conversas pagas e nas que não fecharam. Proposta com menos de 7 dias ainda em aberto fica de fora.</p>
        </div>
        <div className="flex gap-2">{[30, 90, 180].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-background"}`}>{d} dias</button>)}</div>
      </div>
      {loading ? <Loading /> : convs.length === 0 ? <Empty>Nenhuma proposta ligada a uma conversa do WhatsApp com mensagens guardadas neste período. O sistema precisa do histórico das conversas para comparar.</Empty> : (
        <>
          <p className="text-xs">{convs.length} conversas analisadas, <b>{paid} pagas ({pct((paid / convs.length) * 100)})</b>.{total > MAX && ` Mostrando as ${MAX} mais recentes de ${total}.`}</p>
          <Card className="divide-y text-xs">
            {traits.map((t) => (
              <div key={t.key} className="p-3 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">{t.label}</b>
                  {t.signal ? <Badge variant="outline" className={t.diff > 0 ? "bg-emerald-500/15 text-emerald-600" : "bg-rose-500/15 text-rose-600"}>{t.diff > 0 ? "Vende mais" : "Vende menos"}</Badge>
                    : <Badge variant="outline" className="text-muted-foreground">{Math.min(t.withN, t.withoutN) < 10 ? "Poucos casos" : "Sem diferença clara"}</Badge>}</div>
                <p className="text-muted-foreground">Quando fez: <b className="text-foreground">{t.withN ? pct(t.withRate) : "—"}</b> pagaram ({t.withN}) · quando não fez: <b className="text-foreground">{t.withoutN ? pct(t.withoutRate) : "—"}</b> ({t.withoutN})</p>
              </div>))}
          </Card>
          <p className="text-[11px] text-muted-foreground">O selo só aparece com 10 ou mais conversas de cada lado e diferença que dificilmente é acaso. Mesmo assim mostra o que anda junto com a venda, não prova a causa.</p>
          <h3 className="text-sm font-black">Mensagens que o time mais repete, por taxa de venda</h3>
          {phrases.length === 0 ? <Empty>Nenhuma mensagem foi repetida em 5 conversas ou mais.</Empty> : phrases.map((p) => (
            <Card key={p.text} className="p-3 text-xs space-y-2">
              <p className="whitespace-pre-wrap text-sm">{p.text}</p>
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="text-muted-foreground"><b className="text-foreground">{pct(p.rate)}</b> pagaram, em {p.uses} conversas</span>
                <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => saveQuick(p.text)}>Salvar em respostas rápidas</Button></div>
            </Card>))}
        </>
      )}
    </div>
  );
}
