import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FolderOpen } from "lucide-react";
import ReachOut from "@/components/ReachOut";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio } from "@/hooks/useRecovery";
import { useQuotes } from "@/hooks/useQuotes";
import { supabase } from "@/integrations/supabase/client";
import { cleanPhone } from "@/lib/customer-segments";
import { reopen, skuKey } from "@/lib/intelligence/lot8";
import { Empty, Loading, brl2, fetchAll } from "./shared";

const db = supabase as any;
/** Orçamento perdido com um motivo novo para ligar: o preço caiu ou o produto voltou. */
export default function ReopenTab() {
  const q = useQuotes(), sales = usePortfolio(), [show, setShow] = useState(20);
  const cat = useQuery({ queryKey: ["reopen-catalog"], staleTime: 10 * 60_000, retry: false, queryFn: async () => { const [p, s] = await Promise.all([fetchAll<any>((a, b) => db.from("google_feed_products").select("product_id,price,sale_price").order("id").range(a, b)), fetchAll<any>((a, b) => db.from("magento_inventory").select("sku,qty,updated_at").order("sku").range(a, b))]); return { price: new Map<string, number>(p.map((x) => [skuKey(x.product_id), Number(x.sale_price) || Number(x.price) || 0])), qty: new Map<string, number>(s.map((x) => [skuKey(x.sku), Number(x.qty) || 0])), read: s.map((x) => x.updated_at || "").sort().pop() as string | undefined }; } });
  const list = useMemo(() => (q.deals && cat.data && sales.rows ? reopen(q.deals, cat.data, sales.rows) : null), [q.deals, cat.data, sales.rows]);
  if (q.loading || cat.isLoading || sales.loading) return <Loading />;
  if (!list) return <div className="p-3 sm:p-6"><Empty>Não foi possível cruzar os orçamentos agora. <button type="button" className="font-semibold underline" onClick={() => { void q.refetch(); void cat.refetch(); void sales.refresh(); }}>Tentar de novo</button></Empty></div>;
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><FolderOpen className="h-5 w-5 text-primary" /> Orçamentos para reabrir</h2><p className="text-muted-foreground">Não fecharam, mas agora há um motivo de verdade para voltar a falar: o preço no site ficou menor que o oferecido, ou o produto que faltava voltou ao estoque.</p></div>
      {cat.data?.read && Date.now() - Date.parse(cat.data.read) > 7 * 86400_000 && <p className="text-amber-600">O estoque foi lido pela última vez em {new Date(cat.data.read).toLocaleDateString("pt-BR")}. Confira antes de falar com o cliente.</p>}
      {!list.length ? <Empty>Nenhum orçamento dos últimos 12 meses tem motivo novo para reabrir agora.</Empty> : <><p>{list.length} {list.length === 1 ? "orçamento" : "orçamentos"} para reabrir.</p>
        {list.slice(0, show).map((r) => { const o = r.deal.quote, date = new Date(o.created_at).toLocaleDateString("pt-BR"), more = (o.items?.length || 1) - 1, what = `${r.item}${more > 0 ? ` e mais ${more} ${more === 1 ? "item" : "itens"}` : ""}`, vista = o.payment_mode === "vista" ? " no Pix ou boleto" : "", fact = r.kind === "preco" ? `Os produtos caíram de ${brl2(r.was)} para ${brl2(r.now)}${vista}, ${brl2(r.saving)} a menos` : "Faltava no estoque e agora tem"; return <Card key={o.id} className="space-y-2 p-3"><div className="flex items-start justify-between gap-2"><b className="min-w-0 break-words text-sm">{o.customer_name || "Cliente"}</b><b className="shrink-0 text-sm">{brl2(o.total_value)}</b></div>
          <p className="break-words">{what}</p><p className="font-semibold text-emerald-600">{fact}.</p><p className="text-muted-foreground">Orçamento de {date}{o.seller_name && ` · ${o.seller_name}`}{r.deal.lost && ` · perdido por: ${r.deal.lost.toLowerCase()}`}</p>
          <ReachOut id={`reabrir-${o.id}`} person={{ name: o.customer_name || "", phone: cleanPhone(o.customer_phone), email: (o.customer_email || "").trim() }} title={`Reabrir orçamento de ${brl2(o.total_value)}`} why={`${fact}. Orçamento de ${date}: ${what}.`} subject={r.kind === "preco" ? "O preço do seu orçamento baixou" : "O produto que você queria voltou"} body={`Em ${date} preparamos um orçamento para você: ${what}.\n\n${r.kind === "preco" ? `Os produtos, que somavam ${brl2(r.was)}, agora estão por ${brl2(r.now)}${vista}. O frete é calculado à parte, pelo seu CEP.` : "Na época estava em falta, e agora temos em estoque."}\n\nQuer que eu refaça o orçamento com os valores de hoje?`} /></Card>; })}
        {list.length > show && <Button size="sm" variant="outline" className="w-full" onClick={() => setShow(show + 20)}>Mostrar mais ({list.length - show})</Button>}</>}
      <p className="text-muted-foreground">Compara com o preço já com o desconto que foi dado. Quem comprou depois do orçamento não aparece. A volta ao estoque depende do motivo "Sem estoque", marcado em Funil e respostas.</p>
    </div>);
}
