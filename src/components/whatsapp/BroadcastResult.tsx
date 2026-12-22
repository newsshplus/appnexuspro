import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { broadcastResult, type BrOrder, type BrRecipient, type BrReply, type VariantResult } from "@/lib/intelligence/broadcastResult";
import { phoneKey } from "@/lib/intelligence/messages";
import { fetchAll, brl, pct } from "@/pages/intelligence/shared";
import { splitAb } from "../../../supabase/functions/_shared/broadcast-ab";

const db = supabase as any;

/** Quem respondeu e quem comprou depois do disparo, separado por versão quando é teste A/B. */
export default function BroadcastResult({ id, message }: { id: string; message: string }) {
  const [res, setRes] = useState<ReturnType<typeof broadcastResult> | null>(null);
  const [error, setError] = useState("");
  const { a, b } = splitAb(message);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rec = await fetchAll<BrRecipient>((x, y) => db.from("whatsapp_broadcast_recipients").select("phone, sent_at").eq("broadcast_id", id).eq("status", "sent").not("sent_at", "is", null).order("id").range(x, y));
        const keys = new Set(rec.map((r) => phoneKey(r.phone)));
        const times = rec.map((r) => Date.parse(r.sent_at)), start = new Date(Math.min(...times)).toISOString();
        const end = (d: number) => new Date(Math.max(...times) + d * 86400000).toISOString();
        let replies: BrReply[] = [], orders: BrOrder[] = [];
        if (rec.length) {
          const [convs, os] = await Promise.all([
            fetchAll<any>((x, y) => db.from("whatsapp_conversations").select("id, contact_phone").gte("last_message_at", start).order("id").range(x, y)),
            fetchAll<BrOrder>((x, y) => db.from("pdv_orders").select("customer_phone, created_at, status, total_value").eq("status", "paid").gte("created_at", start).lte("created_at", end(15)).order("id").range(x, y)),
          ]);
          orders = os;
          const phone = new Map<string, string>(convs.filter((c) => keys.has(phoneKey(c.contact_phone))).map((c) => [c.id, c.contact_phone]));
          const ids = [...phone.keys()];
          const parts = await Promise.all(Array.from({ length: Math.ceil(ids.length / 80) }, (_, i) => fetchAll<any>((x, y) => db.from("whatsapp_messages").select("conversation_id, content, created_at")
            .in("conversation_id", ids.slice(i * 80, i * 80 + 80)).eq("direction", "in").gte("created_at", start).lte("created_at", end(3)).order("id").range(x, y))));
          replies = parts.flat().map((m) => ({ phone: phone.get(m.conversation_id)!, at: m.created_at, content: m.content }));
        }
        if (alive) setRes(broadcastResult(rec, replies, orders, !!b));
      } catch (e: any) { if (alive) setError(e?.message || String(e)); }
    })();
    return () => { alive = false; };
  }, [id, b]);

  if (error) return <p className="w-full text-destructive">Não foi possível calcular o resultado: {error}</p>;
  if (!res) return <Loader2 className="h-4 w-4 animate-spin" />;
  const line = (label: string, v: VariantResult, text?: string) => (
    <div className="rounded-md bg-muted p-2 space-y-0.5"><p><b>{label}</b>: {v.sent} enviadas, <b>{v.replied} responderam ({pct(v.rate)})</b>, {v.buyers} compraram{v.value > 0 && ` (${brl(v.value)})`}, {v.optOut} pediram para sair</p>{text && <p className="line-clamp-2 text-muted-foreground">{text}</p>}</div>);
  return (
    <div className="w-full space-y-2">
      {res.a && res.b ? <>{line("Versão A", res.a, a)}{line("Versão B", res.b, b!)}
        <p className="font-semibold">{res.winner ? `A versão ${res.winner} teve mais respostas. Use ela na próxima campanha.` : Math.min(res.a.sent, res.b.sent) < 30 ? "Ainda são poucos envios para comparar: são precisos 30 de cada versão." : "Sem diferença clara entre as versões."}</p></> : line("Resultado", res.total)}
      <p className="text-[11px] text-muted-foreground">Conta resposta em até 3 dias e proposta paga criada em até 15 dias depois do envio. Mostra o que veio depois da mensagem, não prova que foi por causa dela.</p>
    </div>
  );
}
