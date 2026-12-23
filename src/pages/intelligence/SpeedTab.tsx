import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { Timer } from "lucide-react";
import { Card } from "@/components/ui/card";
import { supabase } from "@/integrations/supabase/client";
import { speedEffect, type SpeedConv, type SpeedOrder } from "@/lib/intelligence/lot10";
import type { Msg } from "@/lib/intelligence/responseTimes";
import { Empty, Loading, fetchAll, pct } from "./shared";

const db = supabase as any, DAYS = 120, MAX = 60000;
/** Quanto a demora até uma pessoa responder custa em vendas. */
export default function SpeedTab() {
  const q = useQuery({ queryKey: ["speed-effect"], staleTime: 30 * 60_000, retry: false, queryFn: async () => { const from = Date.now() - DAYS * 86400_000, since = new Date(from).toISOString(); const [msgs, convs, orders] = await Promise.all([
    fetchAll<Msg>((a, b) => db.from("whatsapp_messages").select("conversation_id,direction,created_at,sent_by").gte("created_at", since).order("created_at", { ascending: false }).order("id").range(a, b), MAX),
    fetchAll<SpeedConv>((a, b) => db.from("whatsapp_conversations").select("id,contact_phone").gte("last_message_at", since).order("id").range(a, b)),
    fetchAll<SpeedOrder>((a, b) => db.from("pdv_orders").select("id,whatsapp_conversation_id,customer_phone,created_at,status,total_value").eq("status", "paid").gte("created_at", since).order("id").range(a, b)) ]);
    // Se bateu no limite, o período começa na mensagem mais antiga lida.
    return { msgs, convs, orders, from: msgs.length >= MAX ? Date.parse(msgs[msgs.length - 1].created_at) : from }; } });
  const r = useMemo(() => (q.data ? speedEffect(q.data.msgs, q.data.convs, q.data.orders, q.data.from) : null), [q.data]);
  if (q.isLoading) return <Loading />;
  if (!r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as conversas agora. <button type="button" className="font-semibold underline" onClick={() => { void q.refetch(); }}>Tentar de novo</button></Empty></div>;
  const rows = [...r.bands, r.none], top = Math.max(1, ...rows.map((b) => b.rate ?? 0));
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Timer className="h-5 w-5 text-primary" /> Demora e venda</h2><p className="text-muted-foreground">De quem chamou no WhatsApp em horário comercial, quantos compraram em até 15 dias, conforme o tempo até uma pessoa responder. A resposta do robô não conta.</p></div>
      {r.total < 50 ? <Empty>São precisas pelo menos 50 conversas novas em horário comercial. Até agora são {r.total}.</Empty> : <>
        <p className="max-w-2xl text-sm">{r.fast === null ? "Ainda não há conversas suficientes respondidas rápido e devagar para comparar." : r.sure ? <>Respondidos em até 15 minutos, <b>{pct(r.fast, 1)}</b> compraram. Depois de 1 hora, <b>{pct(r.slow!, 1)}</b>. A diferença é maior que o acaso.</> : <>Respondidos em até 15 minutos, {pct(r.fast, 1)} compraram; depois de 1 hora, {pct(r.slow!, 1)}. <b>Ainda não dá para afirmar</b> que a demora muda a venda.</>}</p>
        <Card className="space-y-2 p-3"><b className="text-sm">Compraram em até 15 dias</b>{rows.map((b) => <div key={b.label}><p className="flex justify-between gap-2"><span>{b.label} <span className="text-muted-foreground">({b.n.toLocaleString("pt-BR")} conversas)</span></span><b>{b.rate === null ? "—" : pct(b.rate, 1)}</b></p><div className="mt-1 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${((b.rate ?? 0) / top) * 100}%` }} /></div></div>)}</Card>
        {r.none.n > 0 && <p className="max-w-2xl">{r.none.n.toLocaleString("pt-BR")} {r.none.n === 1 ? "conversa não teve" : "conversas não tiveram"} resposta de uma pessoa. Parte foi resolvida pelo robô; veja quem ainda espera em Leads quentes.</p>}
        <p className="text-muted-foreground">Últimos 4 meses, segunda a sexta, das 8h às 17h. Só conta venda paga por orçamento do PDV. Traço = menos de 15 conversas. Quem quer comprar também responde e insiste mais: a demora é um dos motivos, não o único.</p></>}
    </div>);
}
