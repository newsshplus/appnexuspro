import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Check, ClipboardCheck, Download, PackageMinus, PackagePlus, Search, Wrench } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useSavedConfig } from "@/hooks/useSavedConfig";
import { downloadCsv } from "@/lib/csv";
import { countStockQuery, lotSalesQuery } from "@/lib/intelligence/queries";
import { CAUSES, COUNT_KEY, NO_COUNT, justSold, latest, markFixed, meaning, pickToCount, record, summary, type Pick, type Sold, type StockItem } from "@/lib/intelligence/stockCount";
import { Empty, Kpi, Loading, ReadFailed, brl } from "./shared";

const many = (v: number, a: string, b: string) => `${v.toLocaleString("pt-BR")} ${v === 1 ? a : b}`, DAILY = 10, NONE: Sold[] = [];
const Photo = ({ src }: { src: string }) => (src ? <img src={src} alt="" loading="lazy" className="h-14 w-14 shrink-0 rounded bg-white object-contain" /> : <div className="h-14 w-14 shrink-0 rounded bg-muted" />);

/** O saldo do sistema só aparece depois de digitar: quem conta sabendo o número tende a confirmar o erro. */
function Item({ p, recent, onSave }: { p: Pick; recent: number; onSave: (counted: number, cause: string) => Promise<void> }) {
  const [text, setText] = useState(""), [seen, setSeen] = useState<number | null>(null), [cause, setCause] = useState(""), [busy, setBusy] = useState(false);
  const save = async (v: number) => { setBusy(true); try { await onSave(v, cause); } finally { setBusy(false); } };
  const check = () => { const v = Number(text); if (text === "" || !Number.isInteger(v) || v < 0) { toast.error("Digite quantas unidades você contou. Se não achou nenhuma, digite 0."); return; } if (v === p.qty) void save(v); else setSeen(v); };
  return (
    <Card className="space-y-2 p-3 text-xs"><div className="flex gap-3"><Photo src={p.image} /><div className="min-w-0"><p className="break-words text-sm font-semibold">{p.name}</p><p className="break-all text-muted-foreground">{p.sku}</p><p className="mt-0.5 break-words">{p.why}</p></div></div>
      {seen === null ? <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); check(); }}><Input aria-label={`Quantidade contada de ${p.name}`} inputMode="numeric" className="h-10 min-w-0 flex-1 text-base" placeholder="Quantas você contou?" value={text} disabled={busy} onChange={(e) => setText(e.target.value.replace(/\D/g, "").slice(0, 6))} /><Button type="submit" className="h-10" disabled={busy || text === ""}>Conferir</Button></form>
        : <div className="space-y-2 rounded-lg border p-3"><p className="text-sm">Você contou <b>{seen}</b> e o sistema tem <b>{p.qty}</b>. <b className={seen < p.qty ? "text-rose-600" : "text-amber-600"}>{meaning(p.qty, seen, recent)}</b></p>{p.unit > 0 && <p className="text-muted-foreground">Vale {brl(Math.abs(seen - p.qty) * p.unit)}, {p.byCost ? "a preço de custo" : "pelo preço do site, porque não há custo registrado"}.</p>}
          {seen < p.qty && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Motivo da falta">{CAUSES.map((c) => <Button key={c} type="button" size="sm" className="h-8" variant={cause === c ? "default" : "outline"} aria-pressed={cause === c} onClick={() => setCause(cause === c ? "" : c)}>{c}</Button>)}</div>}
          <div className="flex flex-wrap gap-2"><Button size="sm" variant="outline" disabled={busy} onClick={() => { setSeen(null); setText(""); setCause(""); }}>Contar de novo</Button><Button size="sm" disabled={busy} onClick={() => void save(seen)}>Está certo, salvar</Button></div></div>}
    </Card>);
}

/** Dez produtos por dia para contar pelo celular, começando pelos que têm mais sinais de saldo errado. */
export default function StockCountTab() {
  const stock = useQuery(countStockQuery), sales = useQuery(lotSalesQuery), cfg = useSavedConfig(COUNT_KEY, NO_COUNT), [find, setFind] = useState(""), [extra, setExtra] = useState(0), [all, setAll] = useState(false);
  const now = new Date(Date.now() - 3 * 3600_000).toISOString(), day = now.slice(0, 10), items = stock.data?.items, book = cfg.value;
  const sold = useMemo<Sold[]>(() => sales.data?.filter((s) => s.good) ?? NONE, [sales.data]);
  const list = useMemo(() => (items ? pickToCount(items, sold, book, day) : []), [items, sold, book, day]), by = useMemo(() => new Map((items || []).map((i) => [i.sku, i])), [items]);
  const sum = useMemo(() => summary(book, sold, new Map((items || []).map((i) => [i.sku, i.qty])), day), [book, sold, items, day]);
  if (stock.isLoading || sales.isLoading || cfg.loading) return <Loading />;
  // Sem ler o que já foi salvo, gravar por cima apagaria o histórico.
  if (stock.error || sales.error || cfg.failed || !items) return <ReadFailed onRetry={() => { void stock.refetch(); void sales.refetch(); window.location.reload(); }} />;
  if (!items.length) return <Empty>O estoque do Magento ainda não foi lido. Toque em Atualizar Tudo e volte aqui.</Empty>;

  const done = [...latest(book.log).values()].filter((c) => c.d.slice(0, 10) === day), low = find.trim().toLowerCase(), hits = low.length >= 2 ? items.filter((i) => `${i.sku} ${i.name}`.toLowerCase().includes(low)).slice(0, 15).map((i): Pick => ({ ...i, why: "Escolhido por você.", score: 0 })) : null;
  const show = hits ?? list.slice(0, Math.max(0, DAILY + extra - done.length)), fixes = all ? sum.fixes : sum.fixes.slice(0, 10), nameOf = (s: string) => by.get(s)?.name || s;
  const save = (p: StockItem) => async (c: number, w: string) => {
    try { await cfg.save((b) => record(b, { s: p.sku, d: now, q: p.qty, c, u: Math.round(p.unit * 100) / 100, ...(w && c < p.qty ? { w } : {}) })); toast.success(c === p.qty ? "Bateu com o sistema." : "Diferença salva."); setFind(""); }
    catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); }
  };
  const fixed = async (s: string, d: string) => { try { await cfg.save((b) => markFixed(b, s, d)); toast.success("Marcado como ajustado."); } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); } };
  return (
    <div className="space-y-4 p-3 text-sm sm:p-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Kpi icon={ClipboardCheck} label="Contados hoje" value={`${done.length} de ${DAILY + extra}`} sub={`${sum.counted} em 90 dias`} />
        <Kpi icon={Check} label="Saldo certo" value={sum.counted ? `${Math.round((sum.right / sum.counted) * 100)}%` : "–"} sub={sum.counted ? `${sum.right} de ${sum.counted} bateram` : "conte o primeiro produto"} />
        <Kpi icon={PackageMinus} label="Faltando" value={brl(sum.lack)} sub={sum.causes[0] ? `mais por: ${sum.causes[0].name.toLowerCase()}` : "em 90 dias"} />
        <Kpi icon={PackagePlus} label="Sobrando" value={brl(sum.extra)} sub="em 90 dias" />
      </div>
      {sum.counted >= 20 && sum.right / sum.counted < 0.9 && <p className="rounded-lg border border-amber-300/60 bg-amber-500/10 p-3 text-xs">Menos de 9 em cada 10 produtos bateram. Esta lista começa pelos suspeitos, então o estoque todo deve estar melhor que isso. Mesmo assim, confira o saldo antes de fechar uma compra grande.</p>}

      <div className="space-y-2"><div className="flex flex-wrap items-end justify-between gap-2"><div><h3 className="font-bold">Contar hoje</h3><p className="text-xs text-muted-foreground">Vá até a prateleira e digite o que achou. O número do sistema aparece depois.</p></div>
        <div className="relative w-full sm:w-72"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input aria-label="Buscar outro produto para contar" className="h-9 pl-8" placeholder="Contar outro: SKU ou nome" value={find} onChange={(e) => setFind(e.target.value)} /></div></div>
        {hits && !hits.length && <Empty>Nenhum produto do estoque com essa busca.</Empty>}
        {!hits && !show.length && <Card className="space-y-2 p-4 text-center text-sm"><p>{list.length ? "Contagem de hoje concluída." : "Não há mais nada para contar agora."}</p>{list.length > 0 && <Button size="sm" variant="outline" onClick={() => setExtra(done.length + 5 - DAILY)}>Contar mais 5</Button>}</Card>}
        <div className="grid gap-3 lg:grid-cols-2">{show.map((p) => <Item key={p.sku} p={p} recent={justSold(sold, p.sku, day)} onSave={save(p)} />)}</div></div>

      {sum.fixes.length > 0 && <Card className="space-y-2 p-3 text-xs sm:p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="flex items-center gap-2 text-base font-bold"><Wrench className="h-4 w-4" />Falta ajustar no Magento ({sum.fixes.length})</h3><Button size="sm" variant="outline" onClick={() => downloadCsv("ajuste-estoque.csv", ["sku", "qty", "produto", "contado_em", "contado", "sistema_no_dia", "motivo"], sum.fixes.map((f) => [f.s, f.now, nameOf(f.s), f.d.slice(0, 10).split("-").reverse().join("/"), f.c, f.q, f.w || ""]))}><Download className="mr-1 h-4 w-4" />CSV</Button></div>
        <p className="text-muted-foreground">O saldo certo já desconta as vendas dos dias seguintes à contagem. Este sistema não muda o estoque do site: ajuste lá e marque aqui.</p>
        <div className="divide-y rounded-lg border">{fixes.map((f) => <div key={f.s} className="flex items-center justify-between gap-3 p-3"><div className="min-w-0 break-words"><p className="font-semibold">{nameOf(f.s)}</p><p className="text-muted-foreground">{f.s} · em {f.d.slice(0, 10).split("-").reverse().join("/")}: contou {f.c}, sistema tinha {f.q}{f.w ? ` · ${f.w}` : ""}</p><p>Saldo certo agora: <b>{f.now}</b></p></div><Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => void fixed(f.s, f.d)}>Já ajustei</Button></div>)}</div>
        {sum.fixes.length > 10 && <Button size="sm" variant="ghost" className="w-full" onClick={() => setAll(!all)}>{all ? "Ver só 10" : `Ver todos os ${sum.fixes.length}`}</Button>}</Card>}
      {sum.causes.length > 1 && <Card className="space-y-1 p-3 text-xs sm:p-4"><h3 className="text-base font-bold">Por que falta</h3>{sum.causes.map((c) => <p key={c.name} className="flex justify-between gap-2"><span>{c.name} <span className="text-muted-foreground">({many(c.items, "produto", "produtos")})</span></span><b>{brl(c.value)}</b></p>)}</Card>}
      <p className="text-xs text-muted-foreground">Estoque do Magento lido em {stock.data!.readAt ? new Date(stock.data!.readAt).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "–"}. Se houve venda depois, atualize antes de contar.</p>
    </div>);
}
