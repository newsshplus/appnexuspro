import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ClipboardList, Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { usePortfolio, useRecovery } from "@/hooks/useRecovery";
import { supabase } from "@/integrations/supabase/client";
import { fetchFaturamentoVendedorCanal } from "@/lib/faturamentoApi";
import { portfolio } from "@/lib/intelligence/portfolio";
import { cancelQuery, dayAgo } from "@/lib/intelligence/queries";
import { agendaText, sellersOf, weeklyAgenda, type OpenQuote } from "@/lib/intelligence/weeklyAgenda";
import { Empty, Loading, fetchAll } from "./shared";

/** Pauta pronta para a conversa semanal com cada vendedor. */
export default function AgendaTab() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth() + 1, sales = useQuery(cancelQuery), rec = useRecovery(), { rows, model } = usePortfolio(), [picked, setPicked] = useState("");
  const goals = useQuery({ queryKey: ["agenda-goals", y, m], staleTime: 10 * 60_000, retry: 1, queryFn: () => fetchFaturamentoVendedorCanal(y, m) });
  const quotes = useQuery({ queryKey: ["agenda-quotes"], staleTime: 5 * 60_000, retry: 1, queryFn: () => fetchAll<OpenQuote>((a, b) => (supabase as any).from("pdv_orders").select("id,seller_name,customer_name,total_value,created_at").in("status", ["sent", "awaiting_payment"]).gte("created_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).order("id").range(a, b)) });
  const sellers = useMemo(() => sellersOf(sales.data || [], dayAgo(60)), [sales.data]), seller = picked || sellers[0] || "";
  const book = useMemo(() => (rows ? portfolio(rows, model) : null), [rows, model]);
  const a = useMemo(() => (seller && sales.data ? weeklyAgenda(seller, { sales: sales.data, goals: goals.data ?? null, portfolio: book, leads: rec.leads, quotes: quotes.data ?? null }) : null), [seller, sales.data, goals.data, book, rec.leads, quotes.data]);
  if (sales.isLoading || goals.isLoading || quotes.isLoading) return <Loading />;
  const failed = [goals.isError && "metas", quotes.isError && "orçamentos", rec.error && "clientes"].filter(Boolean);
  const copy = () => navigator.clipboard.writeText(agendaText(a!)).then(() => toast.success("Pauta copiada."), () => toast.error("O navegador não deixou copiar."));
  return (
    <div className="space-y-4 p-3 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><ClipboardList className="h-5 w-5 text-primary" /> Pauta da semana</h2>
        <p className="text-xs text-muted-foreground">O que conversar com cada vendedor, com os números e uma pergunta por assunto. A meta vem da regra oficial.</p></div>
        {a && <div className="flex w-full gap-2 sm:w-auto"><select aria-label="Vendedor" className="h-9 min-w-0 flex-1 rounded-md border bg-background px-2 text-sm" value={seller} onChange={(e) => setPicked(e.target.value)}>{sellers.map((s) => <option key={s}>{s}</option>)}</select><Button size="sm" variant="outline" className="h-9" onClick={() => void copy()}><Copy className="mr-1 h-3.5 w-3.5" />Copiar</Button></div>}</div>
      {failed.length > 0 && <Card className="border-amber-500/60 p-3 text-xs">Não consegui ler: {failed.join(", ")}. Esses assuntos ficaram fora da pauta.</Card>}
      {rec.loading && <p className="text-xs text-muted-foreground">Ainda calculando os clientes de cada vendedor…</p>}
      {sales.isError || !a ? <Empty>{sales.isError ? "Não foi possível ler as vendas agora." : "Nenhum vendedor com venda nos últimos 60 dias."}</Empty> :
        a.topics.map((t, i) => <Card key={t.id} className="space-y-2 p-3 text-xs sm:p-4"><h3 className="text-sm font-black">{i + 1}. {t.title}</h3><ul className="list-disc space-y-1 pl-4">{t.facts.map((f) => <li key={f} className="break-words">{f}</li>)}</ul><p className="border-l-2 border-primary pl-2 text-sm">{t.ask}</p></Card>)}
    </div>);
}
