import { useEffect, useMemo, useState } from "react";
import { Archive, Users, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import OutletPlanner from "@/components/OutletPlanner";
import { downloadCsv } from "@/lib/csv";
import { fetchDemandaSku } from "@/lib/faturamentoApi";
import { useCrossSell } from "@/hooks/useCrossSell";
import { buyersFor } from "@/lib/intelligence/productMoves";
import { idleStock, type IdleRow, type Interested } from "@/lib/intelligence/idleStock";
import { mailto } from "../../../supabase/functions/_shared/recovery";
import { Empty, Kpi, Loading, READ_OK, ReadFailed, ReadPartial, brl, fetchAll, soft, type ReadState } from "./shared";

const db = supabase as any;
const br = (d: string) => d.slice(0, 10).split("-").reverse().join("/");

/** Estoque parado: tem no depósito e não vendeu no período, com quem já mostrou interesse. */
export default function IdleStockTab() {
  const [days, setDays] = useState(90);
  const [rows, setRows] = useState<IdleRow[]>([]);
  const [warn, setWarn] = useState("");
  const [read, setRead] = useState<ReadState>(READ_OK);
  const [again, setAgain] = useState(0), retry = () => setAgain((n) => n + 1);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const items = useCrossSell(true), similar = useMemo(() => (items.data ? buyersFor(items.data.rows) : null), [items.data]);
  const [similarOpen, setSimilarOpen] = useState<string | null>(null);
  const [target, setTarget] = useState<{ p: Interested; row: IdleRow; bought?: string } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true); setWarn(""); setRead(READ_OK); const parts: string[] = [];
      try {
        const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10), from = day(days);
        const [stock, sold, prices, bought, carts, first] = await Promise.all([
          fetchAll<any>((a, b) => db.from("magento_inventory").select("sku, qty, product_name, updated_at").gt("qty", 0).order("sku").range(a, b)),
          fetchDemandaSku(from),
          soft<any>(parts, "preços", fetchAll<any>((a, b) => db.from("google_feed_products").select("product_id, price, sale_price, title").order("id").range(a, b))),
          soft<any>(parts, "compras recentes (produto que acabou de chegar pode aparecer como parado)", fetchAll<any>((a, b) => db.from("purchases").select("sku").gte("purchase_date", day(60)).order("id").range(a, b))), // chegou agora: ainda não teve tempo de vender
          soft<any>(parts, "clientes interessados", fetchAll<any>((a, b) => db.from("abandoned_carts").select("customer_name, phone, items, updated_at").is("recovered_at", null).not("phone", "is", null).gte("updated_at", `${day(180)}T00:00:00Z`).order("id").range(a, b), 10000)),
          db.from("magento_orders").select("order_date").order("order_date", { ascending: true }).limit(1).then((r: any) => r.data?.[0]?.order_date as string | undefined),
        ]);
        if (!alive) return; setRead({ failed: false, parts });
        const readAt = stock.map((s) => s.updated_at || "").sort().pop();
        if (!sold.length) { setRows([]); setWarn("Não há vendas por produto neste período. Sem elas, tudo pareceria parado."); return; }
        setWarn([
          first && first.slice(0, 10) > from && `Os pedidos do Magento só começam em ${br(first)}: o que vendeu antes disso aparece aqui como parado. Importe o histórico na aba Curva ABC.`,
          readAt && Date.now() - Date.parse(readAt) > 7 * 86400000 && `O estoque foi lido pela última vez em ${br(readAt)}. Atualize o sistema antes de decidir.`,
        ].filter(Boolean).join(" "));
        setRows(idleStock({ stock, sold, prices, carts, recent: new Set(bought.map((b) => String(b.sku || "").trim())) }));
      } catch (e: any) { if (alive) { console.error("Estoque parado:", e?.message || e); setRows([]); setRead({ failed: true, parts: [] }); } }
      finally { if (alive) setLoading(false); }
    })();
    return () => { alive = false; };
  }, [days, again]);

  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return t ? rows.filter((r) => `${r.sku} ${r.name}`.toLowerCase().includes(t)) : rows; }, [rows, q]);
  const first = target?.p.name.trim().split(/\s+/)[0] || "";
  return (
    <div className="p-3 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-black flex items-center gap-2"><Archive className="h-5 w-5 text-primary" /> Estoque parado</h2>
          <p className="text-xs text-muted-foreground">Produtos com estoque que não venderam no período, do maior valor para o menor. O que foi comprado nos últimos 60 dias fica de fora.</p>
        </div>
        <div className="flex flex-wrap gap-2">{[60, 90, 180].map((d) => <Button key={d} size="sm" variant={days === d ? "default" : "outline"} onClick={() => setDays(d)}>{d} dias</Button>)}
          <Button size="sm" variant="outline" disabled={!rows.length} onClick={() => downloadCsv("estoque-parado.csv", ["SKU", "Produto", "Estoque", "Preço", "Valor parado", "Interessados"], rows.map((r) => [r.sku, r.name, r.qty, r.price ?? "", r.value, r.interested.length]))}>CSV</Button></div>
      </div>
      {!loading && warn && <Card className="p-3 border-amber-500/50 bg-amber-500/5 text-xs">{warn}</Card>}
      {!loading && !read.failed && <ReadPartial parts={read.parts} onRetry={retry} />}
      {loading ? <Loading /> : read.failed ? <ReadFailed onRetry={retry} /> : rows.length === 0 ? (warn ? null : <Empty>Nenhum produto parado neste período.</Empty>) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            <Kpi icon={Archive} label="Produtos parados" value={rows.length} />
            <Kpi icon={Wallet} label="Valor parado" value={brl(rows.reduce((a, r) => a + r.value, 0))} sub="a preço de venda" />
            <Kpi icon={Users} label="Com interessados" value={rows.filter((r) => r.interested.length).length} sub="deixaram no carrinho em 180 dias" />
          </div>
          <OutletPlanner rows={rows} similar={similar} />
          <Input placeholder="Filtrar por produto ou SKU" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
          {shown.slice(0, 80).map((r) => (
            <Card key={r.sku} className="p-3 text-xs space-y-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="font-bold text-sm break-words">{r.name}</p><p className="text-muted-foreground">{r.sku} · {r.qty} em estoque{r.price ? ` · ${brl(r.price)} cada` : " · sem preço no feed"}</p></div>
                <b className="shrink-0 text-sm">{r.value ? brl(r.value) : "—"}</b>
              </div>
              {r.interested.length > 0 && <button type="button" className="font-semibold text-primary" onClick={() => setOpen(open === r.sku ? null : r.sku)}>{open === r.sku ? "Esconder" : `Ver ${r.interested.length} interessado(s)`}</button>}
              {open === r.sku && <div className="divide-y rounded-md border">{r.interested.slice(0, 20).map((p) => (
                <div key={p.phone} className="flex items-center justify-between gap-2 p-2"><span className="min-w-0 break-words"><b>{p.name}</b><span className="block text-muted-foreground">carrinho de {br(p.at)}</span></span><Button size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => setTarget({ p, row: r })}>Chamar</Button></div>))}</div>}
              {similar && <button type="button" className="block font-semibold text-primary" onClick={() => setSimilarOpen(similarOpen === r.sku ? null : r.sku)}>{similarOpen === r.sku ? "Esconder" : "Quem já comprou algo parecido"}</button>}
              {similar && similarOpen === r.sku && (() => { const l = similar(r.sku, r.name); return l.length === 0 ? <p className="text-muted-foreground">Nenhum cliente com contato comprou este tipo de produto.</p> : <div className="divide-y rounded-md border">{l.map((p) => (
                <div key={p.phone || p.email} className="flex items-center justify-between gap-2 p-2"><span className="min-w-0 break-words"><b>{p.name || p.email}</b><span className="block text-muted-foreground">comprou {p.bought} em {br(p.at)} · {brl(p.total)} neste tipo</span></span>
                  <span className="flex shrink-0 gap-1">{p.email && <a className="inline-flex h-7 items-center rounded-md border px-2 text-xs" href={mailto(p.email, { subject: `${r.name} disponível`, body: `Olá${p.name ? `, ${p.name.split(/\s+/)[0]}` : ""}!\n\nVocê comprou ${p.bought} com a gente. Temos ${r.name} em estoque agora. Quer que eu prepare uma proposta?` })}>E-mail</a>}{p.phone && <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => setTarget({ p: { name: p.name || p.phone, phone: p.phone, at: p.at }, row: r, bought: p.bought })}>Chamar</Button>}</span></div>))}</div>; })()}
            </Card>))}
          {shown.length > 80 && <p className="text-[11px] text-muted-foreground">Mostrando 80 de {shown.length}. O CSV traz todos.</p>}
        </>
      )}
      <WhatsAppSendModal analysis="encalhado" open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.p.name || ""} contactPhone={target?.p.phone || ""} onSuccess={() => setTarget(null)}
        defaultMessage={target ? `Olá${first ? `, ${first}` : ""}! ${target.bought ? `Você comprou ${target.bought} com a gente. Temos ${target.row.name} em estoque agora.` : `Você tinha se interessado por ${target.row.name}. Temos em estoque agora.`} Quer que eu prepare uma proposta para você?` : ""} />
    </div>
  );
}
