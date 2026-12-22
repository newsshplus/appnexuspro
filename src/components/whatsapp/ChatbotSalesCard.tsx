import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Row = { propostas: number; pagas: number; aguardando: number; canceladas: number; valor_pago: number; valor_em_aberto: number; respostas_bot: number; transferencias: number };
type Insights = { failed: number; reasons: { label: string; count: number; example: string }[]; last_error: string | null; not_found: string[]; order_notices: number; cart_notices: number };
const brl = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Vendas feitas pelo chatbot (propostas criadas pela IA e pagas, confirmadas pelo Magento). */
export default function ChatbotSalesCard() {
  const [days, setDays] = useState(30);
  const [row, setRow] = useState<Row | null>(null);
  const [missing, setMissing] = useState(false);
  const [info, setInfo] = useState<Insights | null>(null);

  useEffect(() => {
    (supabase as any).rpc("chatbot_sales_report", { _days: days }).then(({ data, error }: any) => {
      if (error) { setMissing(true); return; }
      setRow((data as Row[] | null)?.[0] ?? null);
    });
    setInfo(null);
    let alive = true;
    supabase.functions.invoke("chatbot-insights", { body: { days } }).then(({ data, error }) => { if (alive && !error && data?.reasons) setInfo(data as Insights); });
    return () => { alive = false; };
  }, [days]);

  if (missing && !info) return null;
  const conv = row && row.propostas ? Math.round((row.pagas / row.propostas) * 100) : 0;
  const Box = ({ t, v }: { t: string; v: string | number }) => (
    <div className="rounded border bg-secondary/40 p-2"><div className="text-[10px] text-muted-foreground">{t}</div><div className="text-sm font-bold">{v}</div></div>
  );

  return (
    <Card className="mb-6">
      <CardHeader className="flex-row items-center justify-between space-y-0">
        <CardTitle className="text-sm">Vendas do chatbot</CardTitle>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="h-7 rounded border bg-background px-2 text-xs">
          <option value={7}>7 dias</option><option value={30}>30 dias</option><option value={90}>90 dias</option>
        </select>
      </CardHeader>
      <CardContent className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <Box t="Propostas criadas" v={row?.propostas ?? 0} />
        <Box t="Vendas pagas" v={row?.pagas ?? 0} />
        <Box t="Valor vendido (pago)" v={brl(row?.valor_pago ?? 0)} />
        <Box t="Conversão" v={`${conv}%`} />
        <Box t="Aguardando pagamento" v={`${row?.aguardando ?? 0} (${brl(row?.valor_em_aberto ?? 0)})`} />
        <Box t="Canceladas/expiradas" v={row?.canceladas ?? 0} />
        <Box t="Respostas da IA" v={row?.respostas_bot ?? 0} />
        <Box t="Passou p/ humano" v={row?.transferencias ?? 0} />
        {info && <>
          <Box t="Avisos de pedido enviados" v={info.order_notices} />
          <Box t="Lembretes de carrinho do site" v={info.cart_notices} />
          <Box t="Falhas do robô" v={info.failed} />
        </>}
        {info?.last_error && <p className="col-span-full text-xs text-destructive">Última falha: {info.last_error}</p>}
        {!!info?.reasons.length && <div className="col-span-full rounded border p-3">
          <p className="mb-2 text-xs font-semibold">Por que o robô passou para uma pessoa</p>
          <ul className="space-y-1 text-sm">{info.reasons.map((r) => <li key={r.label} title={r.example} className="flex justify-between gap-3"><span>{r.label}</span><b>{r.count}</b></li>)}</ul>
        </div>}
        {!!info?.not_found.length && <div className="col-span-full rounded border p-3">
          <p className="mb-1 text-xs font-semibold">Clientes procuraram e o robô não achou</p>
          <p className="mb-2 text-xs text-muted-foreground">Bons candidatos para cadastrar no site ou melhorar o nome do produto.</p>
          <ul className="list-disc space-y-1 pl-4 text-sm">{info.not_found.map((t) => <li key={t} className="break-words">{t}</li>)}</ul>
        </div>}
      </CardContent>
    </Card>
  );
}
