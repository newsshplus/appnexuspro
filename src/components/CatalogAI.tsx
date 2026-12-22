import { useState, useEffect, useCallback, useMemo } from "react";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { AlertCircle, CheckCircle2, Loader2, Sparkles, Trash2, Eye, ChevronLeft, ChevronRight, Play, RefreshCw } from "lucide-react";
import { cn } from "@/lib/utils";
import { invokeEdge } from "@/lib/edge-functions";
import { useQuery } from "@tanstack/react-query";
import SeoReview from "@/components/SeoReview";
import { useCrossSell } from "@/hooks/useCrossSell";
import { stockQuery } from "@/lib/intelligence/queries";
import { salesRank, type RankMode } from "@/lib/intelligence/salesRank";
import { betterFields, mainView, pool, saveSeo, suggestSeo, toSave, viewQuery, type SeoResult } from "@/lib/seo-client";

interface MagentoProduct {
  sku: string;
  name: string;
  price: number;
  status: string;
  image: string | null;
  url_key: string;
  meta_title: string;
  meta_description: string;
  description: string;
  short_description: string;
}

type RowStatus = "idle" | "generating" | "preview" | "updating" | "success" | "error";

interface ProductRow extends MagentoProduct {
  seo?: SeoResult;
  stock?: number | null;
  sold?: number | null;
  aiStatus: RowStatus;
  error?: string;
}

interface LogEntry {
  id: string;
  timestamp: string;
  sku: string;
  status: RowStatus;
  message: string;
}

const RANK: Record<string, RankMode> = { sales_desc: "mais", sales_asc: "menos", stopped: "parou" };
const avgGain = (r: SeoResult) => { const n = betterFields(r).length; return n ? `${n} ${n === 1 ? "campo melhor" : "campos melhores"}` : "Já está bom"; };
const catalogFetch = (body: Record<string, unknown>) => invokeEdge("catalog-ai", { body });

export function CatalogAI() {
  const [products, setProducts] = useState<ProductRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(20);
  const [totalProducts, setTotalProducts] = useState(0);
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [sort, setSort] = useState("default");
  const [categoryId, setCategoryId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [categories, setCategories] = useState<{ id: number; name: string; level: number }[]>([]);
  useEffect(() => { const t = setTimeout(() => setDebouncedSearch(search), 500); return () => clearTimeout(t); }, [search]);
  useEffect(() => { setCurrentPage(1); }, [debouncedSearch, sort, categoryId, statusFilter]);
  useEffect(() => {
    catalogFetch({ action: "categories" }).then((d: any) => setCategories(d?.categories || [])).catch(() => {});
  }, []);
  const [showPreview, setShowPreview] = useState(false);
  const [previewSku, setPreviewSku] = useState("");
  const rank = RANK[sort], sold = useCrossSell(!!rank), stock = useQuery({ ...stockQuery, enabled: !!rank }), views = useQuery(viewQuery), view = mainView(views.data || []);
  const order = useMemo(() => {
    if (!rank || !sold.data) return null;
    const t = debouncedSearch.trim().toLowerCase();
    return salesRank(sold.data.rows, stock.data?.bySku || new Map(), rank).filter((x) => !t || `${x.sku} ${x.name}`.toLowerCase().includes(t));
  }, [rank, sold.data, stock.data, debouncedSearch]);
  const waiting = !!rank && !order && !sold.isError;

  const addLog = useCallback((sku: string, status: RowStatus, message: string) => {
    setLogs((prev) => [
      { id: crypto.randomUUID(), timestamp: new Date().toISOString(), sku, status, message },
      ...prev,
    ].slice(0, 200));
  }, []);

  const loadProducts = useCallback(async () => {
    if (waiting) return;
    setLoading(true);
    try {
      const page = order?.slice((currentPage - 1) * pageSize, currentPage * pageSize);
      if (page && !page.length) { setProducts([]); setTotalProducts(0); return; }
      const data = await catalogFetch({ action: "list", pageSize, currentPage, sort: page ? "default" : sort, skus: page?.map((x) => x.sku), categoryId: categoryId || undefined, status: statusFilter, search: page ? "" : debouncedSearch });
      if (data.success) {
        // Atualização automática não pode apagar sugestões já geradas.
        setProducts((prev) => (data.items || []).map((p: ProductRow) => { const old = prev.find((x) => x.sku === p.sku); return { ...p, sold: page?.find((x) => x.sku === p.sku)?.year ?? p.sold, seo: old?.seo, error: old?.error, aiStatus: old?.aiStatus ?? ("idle" as RowStatus) }; }));
        setTotalProducts(order ? order.length : data.total || 0);
      } else {
        addLog("list", "error", data.error || "Erro ao carregar produtos");
      }
    } catch (err) {
      addLog("list", "error", err instanceof Error ? err.message : "Erro ao carregar produtos");
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, addLog, sort, categoryId, statusFilter, debouncedSearch, order, waiting]);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  const visibleProducts = useMemo(() => {
    return products;
  }, [products]);

  const toggleSelect = (sku: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === visibleProducts.length) setSelected(new Set());
    else setSelected(new Set(visibleProducts.map((p) => p.sku)));
  };

  const selectedProducts = useMemo(() => products.filter((p) => selected.has(p.sku)), [products, selected]);

  const patch = useCallback((sku: string, x: Partial<ProductRow>) => setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, ...x } : p))), []);
  const generate = useCallback(async (sku: string): Promise<boolean> => {
    patch(sku, { aiStatus: "generating", error: undefined });
    try {
      const seo = await suggestSeo(sku, view);
      patch(sku, { seo, aiStatus: "preview" }); addLog(sku, "success", `Sugestão pronta: ${avgGain(seo)}`); return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao gerar";
      patch(sku, { aiStatus: "error", error: message }); addLog(sku, "error", message); return false;
    }
  }, [patch, addLog, view]);

  const openPreview = async (p: ProductRow) => { if (p.seo || await generate(p.sku)) { setPreviewSku(p.sku); setShowPreview(true); } };
  const previewData = products.find((p) => p.sku === previewSku);

  const inBulk = async (targets: ProductRow[], size: number, run: (p: ProductRow) => Promise<unknown>) => {
    if (!targets.length) return;
    setBulkRunning(true); setBulkProgress({ current: 0, total: targets.length });
    try { await pool(targets, size, async (p) => { await run(p); setBulkProgress((b) => ({ ...b, current: b.current + 1 })); }); } finally { setBulkRunning(false); }
  };
  const bulkGenerate = () => inBulk(selectedProducts, 2, (p) => generate(p.sku));
  const toWrite = selectedProducts.filter((p) => p.seo && p.aiStatus === "preview" && betterFields(p.seo).length > 0);
  const bulkUpdate = () => {
    if (!window.confirm(`Gravar no site os textos melhores de ${toWrite.length} produto(s)? O que já estava melhor não muda.`)) return;
    void inBulk(toWrite, 1, async (p) => {
      patch(p.sku, { aiStatus: "updating" });
      try {
        const res = await saveSeo(p.sku, view, toSave(p.seo!, p.seo!.generated, betterFields(p.seo!))), ok = !res.pending.length;
        patch(p.sku, { aiStatus: ok ? "success" : "error", error: ok ? undefined : "O Magento aceitou, mas parte do texto não mudou no site." }); addLog(p.sku, ok ? "success" : "error", ok ? "Gravado e conferido no Magento" : "Parte do texto não mudou");
      } catch (err) { const message = err instanceof Error ? err.message : "Erro ao gravar"; patch(p.sku, { aiStatus: "error", error: message }); addLog(p.sku, "error", message); }
    });
  };

  const totalPages = Math.max(1, Math.ceil(totalProducts / pageSize));

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-center sm:justify-between">
        <CardTitle className="text-lg">Catálogo Magento + IA</CardTitle>
        <div className="flex items-center gap-2">
          <Input placeholder="Buscar SKU/Nome..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-64" />
          <Button variant="outline" size="sm" onClick={loadProducts} disabled={loading}>
            <RefreshCw className={cn("w-4 h-4 mr-1", loading && "animate-spin")} /> Atualizar
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <select value={sort} onChange={(e) => setSort(e.target.value)} className="h-9 px-2 text-sm bg-background border border-input rounded-md">
            <option value="default">Ordem padrão</option>
            <option value="stock_desc">Maior estoque</option>
            <option value="stock_asc">Menor estoque</option>
            <option value="sales_desc">Mais vendidos (12 meses)</option>
            <option value="sales_asc">Menos vendidos, com estoque</option>
            <option value="stopped">Vendiam bem e pararam</option>
            <option value="price_desc">Maior preço</option>
            <option value="price_asc">Menor preço</option>
            <option value="newest">Mais recentes</option>
            <option value="updated">Atualizados recentemente</option>
            <option value="name">Nome (A-Z)</option>
            <option value="no_seo">Sem SEO (meta vazia)</option>
          </select>
          <select value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="h-9 px-2 text-sm bg-background border border-input rounded-md max-w-[260px]">
            <option value="">Todas as categorias</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{"— ".repeat(Math.max(0, c.level - 2))}{c.name}</option>)}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-9 px-2 text-sm bg-background border border-input rounded-md">
            <option value="all">Todos os status</option>
            <option value="enabled">Ativos</option>
            <option value="disabled">Inativos</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2 mb-4 p-3 bg-muted/30 rounded-lg border border-border">
          <div className="flex items-center gap-2">
            <Checkbox checked={selected.size === visibleProducts.length && visibleProducts.length > 0} onCheckedChange={toggleAll} />
            <span className="text-sm text-muted-foreground">Selecionar todos ({visibleProducts.length})</span>
          </div>
          <span className="text-sm text-muted-foreground">| {selected.size} selecionados</span>
          <Separator orientation="vertical" className="h-4" />
          <Button variant="outline" size="sm" onClick={bulkGenerate} disabled={bulkRunning || selected.size === 0}>
            <Sparkles className="w-3.5 h-3.5 mr-1" /> Gerar IA ({selected.size})
          </Button>
          <Button variant="outline" size="sm" onClick={bulkUpdate} disabled={bulkRunning || toWrite.length === 0}>
            <Play className="w-3.5 h-3.5 mr-1" /> Atualizar Magento ({toWrite.length})
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            <Trash2 className="w-3.5 h-3.5 mr-1" /> Limpar
          </Button>
        </div>

        {bulkRunning && (
          <div className="mb-4">
            <div className="flex justify-between text-xs mb-1">
              <span>Progresso</span>
              <span className="font-mono">{bulkProgress.current}/{bulkProgress.total}</span>
            </div>
            <Progress value={bulkProgress.total ? (bulkProgress.current / bulkProgress.total) * 100 : 0} className="h-2" />
          </div>
        )}

        <div className="relative overflow-auto min-h-[420px] max-h-[70vh] border rounded-lg">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"><Checkbox checked={selected.size === visibleProducts.length && visibleProducts.length > 0} onCheckedChange={toggleAll} /></TableHead>
                <TableHead className="w-20">Imagem</TableHead>
                <TableHead>Produto / SKU</TableHead>
                <TableHead className="w-28 text-right">Preço</TableHead>
                <TableHead className="w-24 text-right">Estoque</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-28">IA Status</TableHead>
                <TableHead className="w-40">Meta Title / SEO</TableHead>
                <TableHead className="w-24">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visibleProducts.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={9} className="text-center py-12 text-muted-foreground">
                    {rank && sold.isError ? "Não consegui ler as vendas agora." : loading || waiting ? "Carregando produtos..." : "Nenhum produto encontrado"}
                  </TableCell>
                </TableRow>
              ) : (
                visibleProducts.map((p) => (
                  <TableRow key={p.sku} className={cn(p.aiStatus === "error" && "bg-destructive/10", p.aiStatus === "success" && "bg-green-500/10")}>
                    <TableCell><Checkbox checked={selected.has(p.sku)} onCheckedChange={() => toggleSelect(p.sku)} /></TableCell>
                    <TableCell>
                      {p.image
                        ? <img src={p.image} alt={p.name} loading="lazy" onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} className="w-16 h-16 object-contain rounded bg-muted" />
                        : <div className="w-16 h-16 bg-muted rounded flex items-center justify-center text-xs text-muted-foreground">Sem img</div>}
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <p className="font-medium line-clamp-2 whitespace-normal">{p.name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{p.sku}{p.sold != null ? ` · ${p.sold} vendidos` : ""}</p>
                    </TableCell>
                    <TableCell className="font-mono text-right">{p.price ? `R$ ${Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "-"}</TableCell>
                    <TableCell className="font-mono text-right">{p.stock != null ? Number(p.stock).toLocaleString("pt-BR") : "—"}</TableCell>
                    <TableCell><Badge variant={p.status === "Enabled" ? "default" : "secondary"}>{p.status === "Enabled" ? "Ativo" : "Inativo"}</Badge></TableCell>
                    <TableCell>
                      {(p.aiStatus === "generating" || p.aiStatus === "updating") && <Loader2 className="w-4 h-4 animate-spin mx-auto text-primary" />}
                      {p.aiStatus === "preview" && <span className="text-xs text-amber-600">{p.seo ? avgGain(p.seo) : "Pronto"}</span>}
                      {p.aiStatus === "success" && <CheckCircle2 className="w-4 h-4 text-green-500 mx-auto" />}
                      {p.aiStatus === "error" && <AlertCircle className="w-4 h-4 text-destructive mx-auto" />}
                      {p.aiStatus === "idle" && <span className="text-xs text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <div className="space-y-1">
                        <p className="text-xs font-mono text-muted-foreground line-clamp-2 whitespace-normal">{p.meta_title || <span className="text-amber-600">Sem meta title</span>}</p>
                        {p.aiStatus === "error" && <p className="text-xs text-destructive">{p.error}</p>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <Button variant="ghost" size="icon" onClick={() => openPreview(p)} disabled={p.aiStatus === "generating"} title="Comparar antigo e novo" aria-label="Comparar antigo e novo">
                        <Eye className="w-4 h-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        <div className="flex items-center justify-between mt-4">
          <span className="text-sm text-muted-foreground">
            Página {currentPage} de {totalPages} · Total: {totalProducts}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => p + 1)} disabled={currentPage >= totalPages}><ChevronRight className="w-4 h-4" /></Button>
          </div>
        </div>

        <Card className="mt-4">
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle className="text-sm font-mono">Log de Execução</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setLogs([])}><Trash2 className="w-3.5 h-3.5" /></Button>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-64">
              <div className="space-y-1 font-mono text-xs">
                {logs.map((log) => (
                  <div
                    key={log.id}
                    className={cn(
                      "flex items-center gap-2 p-2 rounded",
                      log.status === "success" && "bg-green-500/10 text-green-700 dark:text-green-400",
                      log.status === "error" && "bg-destructive/10 text-destructive",
                      log.status === "generating" && "bg-primary/10 text-primary",
                      log.status === "preview" && "bg-amber-500/10 text-amber-700"
                    )}
                  >
                    <span className="text-muted-foreground w-20">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    <span className="w-24">{log.sku}</span>
                    <span className="flex-1">{log.message}</span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-muted">{log.status.toUpperCase()}</span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </CardContent>

      <Dialog open={showPreview} onOpenChange={setShowPreview}>
        <DialogContent className="max-w-5xl max-h-[90vh] overflow-hidden flex flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>Antigo e novo</DialogTitle>
            <DialogDescription>Ajuste o que quiser e aprove. Só os campos marcados vão para o site.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {previewData?.seo && <SeoReview result={previewData.seo} view={view} onSaved={(sku) => { patch(sku, { aiStatus: "success" }); addLog(sku, "success", "Gravado no Magento"); }} />}
          </div>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default CatalogAI;
