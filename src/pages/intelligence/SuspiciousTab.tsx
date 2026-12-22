import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { dayAgo } from "@/lib/intelligence/queries";
import { suspicious, type CheckOrder } from "@/lib/intelligence/suspicious";
import { Empty, Loading, brl, brl2, fetchAll } from "./shared";

const db = supabase as any, ACTION = "pedido_conferido", COLS = "id,increment_id,customer_name,customer_email,customer_phone,order_date,status,total_amount,payment_method,shipping_method,source_platform";
const read = (cols: string) => fetchAll<CheckOrder>((a, b) => db.from("magento_orders").select(cols).gte("order_date", dayAgo(365)).order("order_date", { ascending: false }).order("id").range(a, b), 40000);

/** Pedidos no cartão com sinais de golpe, para conferir antes de despachar. Nada é cancelado sozinho. */
export default function SuspiciousTab() {
  const { user } = useAuth(), client = useQueryClient(), [busy, setBusy] = useState("");
  // Bancos sem as colunas de entrega ainda funcionam, só sem o sinal de DDD.
  const orders = useQuery({ queryKey: ["check-orders"], staleTime: 5 * 60_000, retry: false, queryFn: () => read(`${COLS},ship_phone,ship_state`).catch(() => read(COLS)) });
  const done = useQuery({ queryKey: ["checked-orders"], staleTime: 60_000, retry: false, queryFn: async () => new Set((await fetchAll<any>((a, b) => db.from("activity_logs").select("id,details").eq("action", ACTION).gte("created_at", dayAgo(30)).order("id").range(a, b))).map((r) => String(r.details))) });
  const v = useMemo(() => (orders.data ? suspicious(orders.data, done.data || new Set()) : null), [orders.data, done.data]);
  const ok = async (order: string) => { setBusy(order); try { const { error } = await db.from("activity_logs").insert({ user_id: user!.id, action: ACTION, details: order, page: "/vendas" }); if (error) throw error; await client.invalidateQueries({ queryKey: ["checked-orders"] }); toast.success(`Pedido ${order} conferido.`); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } finally { setBusy(""); } };
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ShieldAlert className="h-5 w-5 text-primary" /> Conferir antes de despachar</h2><p className="text-xs text-muted-foreground">Pedidos do site no cartão, dos últimos 15 dias e ainda não enviados, com dois ou mais sinais comuns em golpe. Se o dono do cartão contestar a compra, a loja perde o produto e o dinheiro.</p></div>
      {orders.isLoading || done.isLoading ? <Loading /> : orders.error || !v ? <Empty>Não foi possível ler os pedidos agora.</Empty> : <>
        {done.isError && <p className="text-xs text-amber-600">Não consegui ler os pedidos já conferidos: eles podem aparecer de novo.</p>}
        <p className="text-sm"><b>{v.list.length}</b> de {v.seen} pedidos no cartão para conferir{v.list.length > 0 && <>, somando <b>{brl(v.list.reduce((a, s) => a + s.value, 0))}</b></>}.</p>
        {!v.list.length && <Empty>Nenhum pedido com sinais suficientes agora.</Empty>}
        {v.list.map((s) => <Card key={s.order} className="flex flex-wrap items-start justify-between gap-3 p-3 text-xs"><div className="min-w-0"><p className="break-words text-sm font-bold">{s.name} · {brl2(s.value)}</p><p className="text-muted-foreground">Pedido {s.order} de {new Date(s.date).toLocaleDateString("pt-BR")}{s.phone && ` · ${s.phone}`}</p><ul className="mt-1 list-disc pl-4">{s.signs.map((x) => <li key={x}>{x}</li>)}</ul></div><Button size="sm" variant="outline" disabled={!!busy} onClick={() => void ok(s.order)}>Já conferi</Button></Card>)}
        <Card className="space-y-1 p-3 text-xs"><h3 className="text-sm font-black">Como conferir</h3><p>1. Ligue para o telefone do pedido e confirme nome, produto e endereço.</p><p>2. Veja no painel do cartão se o nome do titular é o do cliente e se há alerta de risco.</p><p>3. Pedido alto de cliente novo: se a dúvida continuar, ofereça estornar o cartão e receber por Pix.</p></Card>
        <p className="text-xs text-muted-foreground">Um cliente bom também pode ter esses sinais: trate como conferência, não como recusa. Pix, boleto e marketplace ficam fora porque o risco é outro.{v.high === null && " Com menos de 50 pedidos do site em um ano, o sinal de valor alto fica desligado."}</p>
      </>}
    </div>);
}
