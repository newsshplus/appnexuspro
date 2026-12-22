import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bot, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import SeoReview from "@/components/SeoReview";
import { useCrossSell } from "@/hooks/useCrossSell";
import { supabase } from "@/integrations/supabase/client";
import { stockQuery } from "@/lib/intelligence/queries";
import { salesRank, type RankMode } from "@/lib/intelligence/salesRank";
import { mainView, pool, suggestSeo, viewQuery, type SeoResult } from "@/lib/seo-client";

type Mode = RankMode | "sku" | "sorteio";
const MODES: [Mode, string, string][] = [["mais", "Mais vendidos", "Mais unidades nos últimos 12 meses. Aqui uma página melhor rende mais."], ["parou", "Pararam de vender", "Vendiam bem e, nos últimos 90 dias, vendem menos de um quarto do ritmo de antes."], ["menos", "Menos vendidos", "Têm estoque e venderam pouco ou nada em 12 meses."], ["sku", "Escolher SKUs", "Cole os SKUs separados por vírgula ou linha."], ["sorteio", "Aleatório", "Produtos sorteados entre os que têm estoque."]];
interface Item { sku: string; name: string; note: string; state: "fila" | "fazendo" | "pronto" | "erro"; error?: string; result?: SeoResult }
const br = (s: string) => s.split("-").reverse().join("/"), u = (v: number) => Math.round(v).toLocaleString("pt-BR");
const doneQuery = { queryKey: ["seo-done"], staleTime: 60_000, retry: 0, queryFn: async () => { const { data, error } = await (supabase as any).from("activity_logs").select("details,created_at").eq("action", "seo_produto").gte("created_at", new Date(Date.now() - 180 * 86_400_000).toISOString()).limit(1000); if (error) throw error; return new Set<string>((data || []).map((r: any) => String(r.details?.sku || ""))); } };

export default function MagentoSeoAuditor() {
  const [mode, setMode] = useState<Mode>("mais"), [count, setCount] = useState(5), [skus, setSkus] = useState(""), [items, setItems] = useState<Item[]>([]), [running, setRunning] = useState(false), [picked, setPicked] = useState(""), [seen, setSeen] = useState<Set<string>>(new Set());
  const ranked = mode === "mais" || mode === "menos" || mode === "parou", sold = useCrossSell(ranked), stock = useQuery({ ...stockQuery, enabled: mode !== "sku" }), views = useQuery(viewQuery), done = useQuery(doneQuery);
  const view = picked || mainView(views.data || []);
  const list = useMemo<{ sku: string; name: string; note: string }[]>(() => {
    if (mode === "sku") return [...new Set(skus.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean))].slice(0, 25).map((sku) => ({ sku, name: "", note: "" }));
    const fresh = (sku: string) => !done.data?.has(sku) && !seen.has(sku);
    if (mode === "sorteio") return [...(stock.data?.bySku || new Map<string, number | null>())].filter(([s, q]) => (q ?? 0) > 0 && fresh(s)).map(([sku]) => ({ sku, k: Math.random() })).sort((a, b) => a.k - b.k).slice(0, 25).map(({ sku }) => ({ sku, name: "", note: "" }));
    if (!sold.data) return [];
    return salesRank(sold.data.rows, stock.data?.bySku || new Map(), mode).filter((r) => fresh(r.sku)).map((r) => ({ sku: r.sku, name: r.name, note: mode === "parou" ? `vendia ${u(r.before)} antes, ${u(r.recent)} em 90 dias${r.last ? `, última em ${br(r.last)}` : ""}` : `${u(r.year)} vendidos em 12 meses${r.stock == null ? "" : `, ${u(r.stock)} em estoque`}` }));
  }, [mode, skus, sold.data, stock.data, done.data, seen]);
  const next = mode === "sku" ? list : list.slice(0, count), loading = (ranked && sold.isLoading) || (mode !== "sku" && stock.isLoading) || done.isLoading, failed = (ranked && sold.isError) || ((mode === "menos" || mode === "sorteio") && stock.isError);
  const patch = (sku: string, x: Partial<Item>) => setItems((l) => l.map((i) => (i.sku === sku ? { ...i, ...x } : i)));
  const one = async (sku: string) => { patch(sku, { state: "fazendo", error: undefined }); try { patch(sku, { state: "pronto", result: await suggestSeo(sku, view) }); } catch (e: any) { patch(sku, { state: "erro", error: e?.message || "falha" }); } };
  const run = async () => {
    const go = next; setRunning(true); setItems(go.map((x) => ({ ...x, state: "fila" })));
    try { await pool(go, 2, (x) => one(x.sku)); } finally { setRunning(false); setSeen((s) => new Set([...s, ...go.map((x) => x.sku)])); }
  };
  const ready = items.filter((i) => i.state === "pronto" || i.state === "erro").length;
  return (
    <div className="space-y-5 pt-2">
      <div className="max-w-2xl"><h2 className="flex items-center gap-2 text-lg font-black"><Bot className="h-5 w-5 text-primary" /> Auditoria de SEO</h2>
        <p className="text-sm text-muted-foreground">Pesquisa o que as pessoas digitam no Google, no Google Shopping e na busca da loja, reescreve os textos só com dados reais do produto e mostra quanto cada um melhorou. Nada muda no site antes de você aprovar.</p></div>
      <Card className="space-y-3 p-3 sm:p-4">
        <div className="flex flex-wrap gap-2">{MODES.map(([k, l]) => <Button key={k} size="sm" variant={mode === k ? "default" : "outline"} disabled={running} onClick={() => setMode(k)}>{l}</Button>)}</div>
        <p className="text-xs text-muted-foreground">{MODES.find(([k]) => k === mode)![2]}{mode !== "sku" && " Os que você já melhorou ficam de fora."}</p>
        {mode === "sku" && <Textarea aria-label="SKUs" rows={3} placeholder="Ex.: 010053, 010055" value={skus} onChange={(e) => setSkus(e.target.value)} />}
        {failed ? <p className="text-xs text-rose-600">Não consegui ler as vendas ou o estoque agora. Use "Escolher SKUs".</p> : loading ? <p className="text-xs text-muted-foreground">Lendo vendas e estoque…</p> : mode !== "sku" && (next.length === 0 ? <p className="text-xs">Nenhum produto nesta situação.</p> : <div className="text-xs"><p className="mb-1 font-bold">Próximos {next.length} de {u(list.length)}</p>{next.map((x) => <p key={x.sku} className="flex justify-between gap-3 border-t py-1"><span className="min-w-0 break-words">{x.name || x.sku}</span><span className="shrink-0 text-right text-muted-foreground max-sm:max-w-[45%]">{x.note}</span></p>)}</div>)}
        <div className="flex flex-wrap items-center gap-2">
          {mode !== "sku" && <select aria-label="Quantos produtos" className="h-9 rounded-md border bg-background px-2 text-sm" value={count} disabled={running} onChange={(e) => setCount(Number(e.target.value))}>{[5, 10, 25].map((n) => <option key={n} value={n}>{n} produtos</option>)}</select>}
          {(views.data?.length || 0) > 1 && <select aria-label="Loja" className="h-9 min-w-0 max-w-full rounded-md border bg-background px-2 text-sm" value={view} disabled={running} onChange={(e) => { setPicked(e.target.value); setItems([]); }}><option value="all">Todas as lojas</option>{views.data!.map((v) => <option key={v.code} value={v.code}>{v.name}</option>)}</select>}
          <Button size="sm" className="h-9" disabled={running || !next.length || views.isLoading} onClick={() => void run()}>{running ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Search className="mr-1 h-4 w-4" />}{running ? `Analisando ${ready} de ${items.length}` : `Analisar ${next.length}`}</Button></div>
      </Card>
      {items.length > 0 && <p className="text-xs text-muted-foreground">A nota vai de 0 a 100 e mede o texto: tamanho, termo principal, tópicos e subtítulos. Ela não garante posição no Google.</p>}
      {items.map((i) => i.result ? <SeoReview key={i.sku} result={i.result} view={view} />
        : <Card key={i.sku} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm"><span className="min-w-0 break-words"><b>{i.name || i.sku}</b>{i.error && <span className="block text-xs text-rose-600">{i.error}</span>}</span>{i.state === "erro" ? <Button size="sm" variant="outline" onClick={() => void one(i.sku)}>Tentar de novo</Button> : <span className="flex items-center gap-1 text-xs text-muted-foreground">{i.state === "fazendo" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}{i.state === "fazendo" ? "Pesquisando e escrevendo" : "Na fila"}</span>}</Card>)}
    </div>);
}
