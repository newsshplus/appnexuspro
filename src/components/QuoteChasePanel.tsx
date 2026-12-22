import { startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Loader2 } from "lucide-react";
import { digitsOnly } from "@/lib/customer360";
import { learnQuotes, quoteChance, type QuoteCase } from "@/lib/intelligence/portfolio";
import { fetchAll } from "@/pages/intelligence/shared";

type Q = { id: string; seller_id: string | null; seller_name: string | null; customer_name: string | null; customer_phone: string | null; total_value: number | null; status: string; payment_link: string | null; created_at: string };
const brl = (v: number | null) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const db = supabase as any;

/** Orçamentos do PDV enviados e sem pagamento: lista ordenada pelo valor que deve entrar (chance de fechar x valor), com mensagem de cobrança pronta. */
export default function QuoteChasePanel() {
  const { isAdmin, user } = useAuth();
  const [rows, setRows] = useState<Q[]>([]);
  const [chased, setChased] = useState<Set<string>>(new Set());
  const [past, setPast] = useState<QuoteCase[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [minDays, setMinDays] = useState(2);

  const load = useCallback(async () => {
    setLoading(startLoading());
    const since = new Date(Date.now() - 45 * 86400000).toISOString();
    const { data, error: e } = await db.from("pdv_orders").select("id,seller_id,seller_name,customer_name,customer_phone,total_value,status,payment_link,created_at")
      .in("status", ["sent", "awaiting_payment"]).gte("created_at", since).order("total_value", { ascending: false }).limit(300);
    setRows(data || []); setError(e ? e.message || "falha na leitura" : "");
    try { setPast(await fetchAll<any>((a, b) => db.from("pdv_orders").select("id,created_at,paid_at,status,total_value").neq("status", "draft").gte("created_at", new Date(Date.now() - 365 * 86400000).toISOString()).order("created_at", { ascending: false }).order("id").range(a, b), 10000)); } catch { setPast([]); }
    try { const { data: c } = await db.from("pdv_quote_chases").select("order_id"); setChased(new Set((c || []).map((x: any) => x.order_id))); } catch { /* sem tabela */ }
    setLoading(false);
  }, []);
  useEffect(() => { void load(); }, [load]);
  useOnDataChanged(load);

  const mine = (q: Q) => isAdmin || q.seller_id === user?.id;
  const model = useMemo(() => learnQuotes(past), [past]);
  const list = rows.filter((q) => mine(q) && (Date.now() - Date.parse(q.created_at)) / 86400000 >= minDays).map((q) => ({ ...q, p: quoteChance(model, q) })).sort((a, b) => (b.p ?? 1) * (b.total_value || 0) - (a.p ?? 1) * (a.total_value || 0));
  const total = list.reduce((a, q) => a + (q.total_value || 0), 0);
  const wa = (q: Q) => {
    const first = (q.customer_name || "").split(" ")[0];
    const text = `Olá${first ? " " + first : ""}! Passando para saber se conseguiu ver o orçamento de ${brl(q.total_value)} que enviamos. 😊${q.payment_link ? `\n\nSe quiser fechar, é só pelo link: ${q.payment_link}` : ""}\n\nPosso ajudar com alguma dúvida?`;
    const p = digitsOnly(q.customer_phone);
    return `https://wa.me/${p.startsWith("55") ? p : "55" + p}?text=${encodeURIComponent(text)}`;
  };

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 space-y-0">
        <CardTitle className="text-base">Orçamentos para cobrar <Badge variant="secondary" className="ml-2">{list.length} · {brl(total)}</Badge></CardTitle>
        <div className="flex items-center gap-1">{[1, 2, 3, 7].map((d) => <Button key={d} size="sm" variant={minDays === d ? "default" : "outline"} onClick={() => setMinDays(d)}>+{d}d</Button>)}<Button size="sm" variant="outline" onClick={() => void load()}>Atualizar</Button></div>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-xs text-muted-foreground">{model ? `Primeiro os que mais devem render. A chance vem dos orçamentos dos últimos 12 meses com a mesma idade e valor parecido; em média, ${Math.round(model.base * 100)}% dos que estavam abertos foram pagos em 30 dias.` : "Ordenados pelo valor. A chance de fechar aparece quando houver pelo menos 30 orçamentos com mais de 30 dias."}</p>
        {error && <p className="text-sm text-destructive">Não foi possível ler os orçamentos: {error}</p>}
        {loading ? <div className="flex justify-center p-8"><Loader2 className="h-6 w-6 animate-spin" /></div> : list.length === 0 ? !error && <p className="text-sm text-muted-foreground">Nenhum orçamento parado neste período.</p> : list.map((q) => {
          const age = Math.floor((Date.now() - Date.parse(q.created_at)) / 86400000);
          return (
            <div key={q.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-2 text-sm">
              <div className="min-w-0"><p className="font-medium truncate">{q.customer_name || q.customer_phone || "Cliente"} · {brl(q.total_value)}</p>
                <p className="text-xs text-muted-foreground">{q.p !== null && <b>Chance de fechar: {Math.round(q.p * 100)}% · </b>}há {age} dia(s){isAdmin && q.seller_name ? ` · ${q.seller_name}` : ""}</p></div>
              <div className="flex items-center gap-2">
                {chased.has(q.id) && <Badge variant="outline">cobrado</Badge>}
                {digitsOnly(q.customer_phone).length >= 10 && <Button size="sm" asChild><a href={wa(q)} target="_blank" rel="noreferrer">Cobrar no WhatsApp</a></Button>}
              </div>
            </div>);
        })}
      </CardContent>
    </Card>
  );
}
