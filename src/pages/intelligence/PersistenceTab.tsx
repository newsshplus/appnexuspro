import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { RotateCw } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Card } from "@/components/ui/card";
import { useQuotes } from "@/hooks/useQuotes";
import { supabase } from "@/integrations/supabase/client";
import { cleanPhone } from "@/lib/customer-segments";
import { persistence, type OutMsg } from "@/lib/intelligence/lot8";
import { Empty, Loading, brl, brl2, fetchAll, pct } from "./shared";

const DAYS = 180;
/** Em quantos dias de contato a venda costuma sair, e quem foi largado antes disso. */
export default function PersistenceTab() {
  const q = useQuotes(), recent = useMemo(() => (q.deals || []).filter((d) => Date.now() - d.start < DAYS * 86400_000), [q.deals]), ids = useMemo(() => [...new Set(recent.flatMap((d) => d.conversations))].sort(), [recent]);
  const msgs = useQuery({ queryKey: ["persistence", ids.length, ids[0], ids[ids.length - 1]], enabled: !!q.deals, staleTime: 10 * 60_000, retry: false, queryFn: async () => {
    const since = new Date(Date.now() - (DAYS + 1) * 86400_000).toISOString(), parts = Array.from({ length: Math.ceil(ids.length / 80) }, (_, i) => ids.slice(i * 80, i * 80 + 80)), out: OutMsg[] = [];
    for (let i = 0; i < parts.length; i += 4) out.push(...(await Promise.all(parts.slice(i, i + 4).map((p) => fetchAll<OutMsg>((a, b) => (supabase as any).from("whatsapp_messages").select("conversation_id,created_at").in("conversation_id", p).eq("direction", "out").not("sent_by", "is", null).gte("created_at", since).order("created_at").order("id").range(a, b))))).flat()); return out; } });
  const r = useMemo(() => (msgs.data ? persistence(recent, msgs.data) : null), [recent, msgs.data]), error = q.error || msgs.error;
  if (q.loading || msgs.isLoading) return <Loading />;
  if (error || !r) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler os orçamentos e as conversas agora. <button type="button" className="font-semibold underline" onClick={() => { void q.refetch(); void msgs.refetch(); }}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><RotateCw className="h-5 w-5 text-primary" /> Quantas vezes insistir</h2><p className="text-muted-foreground">Em quantos dias diferentes alguém falou com o cliente depois do orçamento, até a venda sair. Últimos 6 meses, nas conversas do WhatsApp do sistema.</p></div>
      {r.enough === null ? <Empty>São precisas pelo menos 20 vendas com orçamento e conversa ligados. Até agora são {r.won}.</Empty> : <>
        <p className="max-w-2xl text-sm">{r.enough >= 5 && r.upTo[4] < 80 ? <>Mais de 1 em cada 5 vendas só saiu depois de <b>5 dias de contato</b>.</> : <>8 em cada 10 vendas saíram em até <b>{r.enough} {r.enough === 1 ? "dia" : "dias"} de contato</b>.</>}{r.lostEarly > 0 && <> Dos {r.lost.toLocaleString("pt-BR")} orçamentos perdidos, <b>{r.lostEarly.toLocaleString("pt-BR")} pararam antes disso</b>, somando {brl(r.lostValue)}.</>}</p>
        <Card className="space-y-2 p-3"><b className="text-sm">Vendas fechadas até cada contato</b>{r.upTo.map((p, i) => <div key={i}><p className="flex justify-between"><span>{i + 1} {i ? "dias" : "dia"} de contato</span><b>{pct(p)}</b></p><div className="mt-1 h-1.5 rounded bg-muted"><div className="h-full rounded bg-primary" style={{ width: `${p}%` }} /></div></div>)}</Card>
        {r.open.length > 0 && <><h3 className="text-sm font-black">Abertos que pedem mais um contato: {r.open.length}</h3>{r.open.slice(0, 20).map(({ deal, days, last }) => { const o = deal.quote, date = new Date(last).toLocaleDateString("pt-BR"); return <Card key={o.id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{o.customer_name || "Cliente"}</b><b className="shrink-0 text-sm">{brl2(o.total_value)}</b></div><p>{days} {days === 1 ? "dia" : "dias"} de contato, o último em {date}.{o.seller_name && ` ${o.seller_name}.`}</p>
          <ReachOut id={`insistir-${o.id}`} person={{ name: o.customer_name || "", phone: cleanPhone(o.customer_phone), email: (o.customer_email || "").trim() }} title={`Mais um contato: orçamento de ${brl2(o.total_value)}`} why={`Só ${days} ${days === 1 ? "dia" : "dias"} de contato, o último em ${date}.`} subject="Sobre o orçamento que enviamos" body={`Conseguiu avaliar o orçamento de ${brl2(o.total_value)}?\n\nSe algum item, prazo ou condição não atendeu, me diga o que precisa mudar que eu verifico para você.`} /></Card>; })}</>}
        <p className="text-muted-foreground">Várias mensagens no mesmo dia contam como um contato, e o robô não conta. Ligações e conversas fora do sistema não aparecem. Insistir ajuda quem ainda está decidindo; se o cliente disse não, marque o motivo da perda em Funil e respostas.</p></>}
    </div>);
}
