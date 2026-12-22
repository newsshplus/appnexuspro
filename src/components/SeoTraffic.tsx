import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ExternalLink, Loader2, SearchCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import SeoReview from "@/components/SeoReview";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { downloadCsv } from "@/lib/csv";
import { profitQuery, stockQuery } from "@/lib/intelligence/queries";
import { seoTraffic, type FeedRow, type GaPages, type PageRow } from "@/lib/intelligence/seoTraffic";
import { mainView, suggestSeo, viewQuery, type SeoResult } from "@/lib/seo-client";
import { Empty, Loading, brl, brl2, fetchAll, pct } from "@/pages/intelligence/shared";

const day = (n: number) => new Date(Date.now() - n * 86_400_000).toLocaleDateString("sv-SE"), int = (v: number) => Math.round(v).toLocaleString("pt-BR");
const CAUSE = { estoque: ["Sem estoque", "As pessoas chegam e não conseguem comprar. Repor, ou indicar um produto parecido."], carrinho: ["Param no carrinho", "Colocam no carrinho e não compram. Confira o frete, o prazo e o pagamento deste produto."], pagina: ["A página não convence", "Veem e não colocam no carrinho. Confira preço, fotos e texto."] } as const;

function PageCard({ r, view, google, carts }: { r: PageRow; view: string; google: boolean; carts: boolean }) {
  const [seo, setSeo] = useState<SeoResult | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const improve = async () => { setBusy(true); setError(""); try { setSeo(await suggestSeo(r.sku, view)); } catch (e: any) { setError(e?.message || "Não foi possível analisar agora."); } finally { setBusy(false); } };
  return (<div className="space-y-2">
    <Card className="space-y-2 p-3 text-xs"><div className="flex flex-wrap items-start justify-between gap-2"><div className="min-w-0 flex-1 basis-56"><p className="break-words text-sm font-bold">{r.name}</p><p className="text-muted-foreground">{r.sku} · {brl2(r.price)}{r.stock !== null && ` · ${int(r.stock)} em estoque`}</p></div>{!google && <div className="shrink-0 text-right"><b className="text-sm">{brl(r.missing)}</b><p className="text-muted-foreground">deixou de vender</p></div>}</div>
      <p>{google ? <><b>{r.sold + r.other}</b> pedidos no período ({r.sold} no site) e só <b>{int(r.organic)}</b> chegadas pela busca do Google.</> : <><b>{int(r.users)}</b> pessoas viram ({int(r.organic)} chegadas pelo Google){carts && `, ${int(r.adds)} idas ao carrinho`} e <b>{r.sold}</b> {r.sold === 1 ? "pedido" : "pedidos"} no site. O normal seria cerca de {r.expected.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}.{r.other > 0 && ` Em outros canais: ${r.other}.`}</>}</p>
      {!google && <p><b className="text-amber-600">{r.cause === "pagina" && !carts ? "Não vende" : CAUSE[r.cause][0]}.</b> {r.cause === "pagina" && !carts ? "Confira preço, fotos, texto e frete." : CAUSE[r.cause][1]}</p>}
      <div className="flex flex-wrap gap-2"><Button size="sm" className="h-8 text-xs" variant={google || r.cause === "pagina" ? "default" : "outline"} disabled={busy} onClick={() => void improve()}>{busy && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}{busy ? "Analisando" : seo ? "Analisar de novo" : "Melhorar textos"}</Button>{/^https?:\/\//i.test(r.link) && <Button size="sm" variant="outline" className="h-8 text-xs" asChild><a href={r.link} target="_blank" rel="noreferrer"><ExternalLink className="mr-1 h-3.5 w-3.5" />Ver no site</a></Button>}</div>
      {error && <p className="text-rose-600">{error}</p>}</Card>
    {seo && <SeoReview key={JSON.stringify(seo.generated)} result={seo} view={view} />}
  </div>);
}

/** Visitas do GA4 contra vendas do site, produto a produto, com a melhoria de texto na própria lista. */
export default function SeoTraffic() {
  const [days, setDays] = useState(90), [google, setGoogle] = useState(false), [show, setShow] = useState(20), views = useQuery(viewQuery), stock = useQuery(stockQuery), sales = useQuery(profitQuery(days));
  const ga = useQuery({ queryKey: ["ga4-pages", days], staleTime: 30 * 60_000, retry: false, queryFn: async (): Promise<GaPages & { configured: boolean }> => { const { data, error } = await supabase.functions.invoke("ga4-analytics", { body: { action: "pages", startDate: day(days), endDate: day(1) } }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data; } });
  const feed = useQuery({ queryKey: ["feed-links"], staleTime: 60 * 60_000, retry: false, queryFn: () => fetchAll<FeedRow>((a, b) => (supabase as any).from("google_feed_products").select("id,product_id,title,link,price").order("id").range(a, b), 40000) });
  const v = useMemo(() => (ga.data?.configured && feed.data && sales.data ? seoTraffic(ga.data, feed.data, sales.data.orders.filter((o) => String(o.order_date).slice(0, 10) < day(0)), stock.data?.bySku || new Map()) : null), [ga.data, feed.data, sales.data, stock.data]);
  const list = v ? (google ? v.noGoogle : v.noSale) : [], error = ga.error || feed.error || sales.error;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3"><div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><SearchCheck className="h-5 w-5 text-primary" /> Visitas × vendas</h2><p className="text-xs text-muted-foreground">Cruza as visitas do Google Analytics com os pedidos do site para mostrar que páginas atraem e não vendem, e que produtos bons o Google não está trazendo.</p></div>
        <div className="flex flex-wrap gap-2">{[30, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => { setDays(d); setShow(20); }}>{d} dias</Button>)}<Button size="sm" variant="outline" disabled={!list.length} onClick={() => downloadCsv(google ? "vende-sem-google.csv" : "visita-sem-venda.csv", ["SKU", "Produto", "Visitantes", "Chegadas pelo Google", "Carrinho", "Pedidos no site", "Outros canais", "Esperado", "Preço", "Estoque", "Causa provável"], list.map((r) => [r.sku, r.name, r.users, r.organic, r.adds, r.sold, r.other, google ? "" : r.expected.toFixed(1).replace(".", ","), r.price, r.stock ?? "", google ? "Pouca busca" : CAUSE[r.cause][0]]))}>CSV</Button></div></div>
      {ga.data && !ga.data.configured ? <Card className="space-y-3 p-6 text-center text-sm"><p>Primeiro conecte o Google Analytics. Depois os números aparecem aqui sozinhos.</p><Button asChild><Link to="/ga4">Colocar as credenciais do GA4</Link></Button></Card>
        : error ? <Empty>Não foi possível cruzar os dados: {(error as Error).message}</Empty> : !v ? <Loading />
        : !feed.data!.some((f) => f.link) ? <Empty>O feed do Google não tem os endereços dos produtos. Importe o XML em Repositório Fiscal → Google Feed.</Empty>
        : !v.matched ? <Empty>Nenhuma página do Google Analytics bateu com os endereços dos produtos. Confira se a propriedade é a da loja e se o feed está atual.</Empty> : <>
          <p className="text-sm">{int(v.matched)} produtos com visita no período. A cada 1.000 pessoas que veem um produto, <b>{(v.rate * 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })}</b> viram pedido ({pct(v.rate * 100, 2)}).</p>
          {!v.carts && <p className="text-xs text-amber-600">O Google Analytics não está recebendo as idas ao carrinho (evento add_to_cart). Sem isso, não dá para saber se o problema está na página ou no frete e pagamento.</p>}
          {stock.isError && <p className="text-xs text-amber-600">Não consegui ler o estoque: produto esgotado pode aparecer com outra causa.</p>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant={google ? "outline" : "default"} onClick={() => { setGoogle(false); setShow(20); }}>Visita e não vende ({v.noSale.length})</Button><Button size="sm" variant={google ? "default" : "outline"} onClick={() => { setGoogle(true); setShow(20); }}>Vende e o Google não traz ({v.noGoogle.length})</Button></div>
          {!list.length ? <Empty>{google ? "Nenhum produto com venda está sem visita do Google." : v.sold < 5 ? "Há poucos pedidos do site no período para comparar. Tente 180 dias." : "Nenhuma página vende bem menos que o normal, além do que pode ser acaso."}</Empty> : list.slice(0, show).map((r) => <PageCard key={r.path} r={r} google={google} carts={v.carts} view={mainView(views.data || [])} />)}
          {list.length > show && <Button variant="outline" size="sm" className="w-full" onClick={() => setShow((n) => n + 20)}>Mostrar mais ({list.length - show})</Button>}
          <p className="text-xs text-muted-foreground">Cada produto é comparado com a média dos que têm preço parecido e só entra quando a diferença dificilmente é acaso. O valor é uma estimativa do que ele venderia na média. Quem vê no site e fecha pelo WhatsApp não conta como pedido do site. O Google só mede quem aceitou os cookies.</p>
        </>}
    </div>);
}
