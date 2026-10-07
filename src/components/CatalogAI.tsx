import { useState, useEffect, useCallback, useMemo } from "react";
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from "@/components/ui/table";
import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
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

interface GeneratedContent {
  name: string;
  description: string;
  short_description: string;
  meta_title: string;
  meta_description: string;
  url_key?: string;
}

type RowStatus = "idle" | "generating" | "preview" | "updating" | "success" | "error";

interface ProductRow extends MagentoProduct {
  generated?: GeneratedContent;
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
  const [previewData, setPreviewData] = useState<{ product: ProductRow; generated: GeneratedContent } | null>(null);

  const addLog = useCallback((sku: string, status: RowStatus, message: string) => {
    setLogs((prev) => [
      { id: crypto.randomUUID(), timestamp: new Date().toISOString(), sku, status, message },
      ...prev,
    ].slice(0, 200));
  }, []);

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const data = await catalogFetch({ action: "list", pageSize, currentPage, sort, categoryId: categoryId || undefined, status: statusFilter, search: debouncedSearch });
      if (data.success) {
        setProducts((data.items || []).map((p: MagentoProduct) => ({ ...p, aiStatus: "idle" as RowStatus })));
        setTotalProducts(data.total || 0);
      } else {
        addLog("list", "error", data.error || "Erro ao carregar produtos");
      }
    } catch (err) {
      addLog("list", "error", err instanceof Error ? err.message : "Erro ao carregar produtos");
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize, addLog, sort, categoryId, statusFilter, debouncedSearch]);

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

  const fetchGenerated = async (sku: string): Promise<{ original: MagentoProduct; generated: GeneratedContent }> => {
    const data = await catalogFetch({ action: "preview", sku });
    if (!data.success) throw new Error(data.error || "Erro ao gerar conteúdo");
    return { original: data.original, generated: data.generated };
  };

  const openPreview = useCallback(async (product: ProductRow) => {
    setProducts((prev) => prev.map((p) => (p.sku === product.sku ? { ...p, aiStatus: "generating" } : p)));
    try {
      const { generated } = await fetchGenerated(product.sku);
      setPreviewData({ product, generated });
      setShowPreview(true);
      setProducts((prev) => prev.map((p) => (p.sku === product.sku ? { ...p, generated, aiStatus: "preview" } : p)));
    } catch (err) {
      const message = err instanceof Error ? err.message : "Erro ao gerar";
      setProducts((prev) => prev.map((p) => (p.sku === product.sku ? { ...p, aiStatus: "error", error: message } : p)));
      addLog(product.sku, "error", message);
    }
  }, [addLog]);

  const bulkGenerate = useCallback(async () => {
    const targets = products.filter((p) => selected.has(p.sku));
    if (targets.length === 0) return;
    setBulkRunning(true);
    setBulkProgress({ current: 0, total: targets.length });

    for (let i = 0; i < targets.length; i++) {
      const sku = targets[i]?.sku;
      if (!sku) continue;
      
      setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, aiStatus: "generating" } : p)));
      addLog(sku, "generating", "Gerando conteúdo com IA...");
      try {
        const { generated } = await fetchGenerated(sku);
        setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, generated, aiStatus: "preview" } : p)));
        addLog(sku, "success", "Conteúdo gerado com sucesso");
      } catch (err) {
        const message = err instanceof Error ? err.message : "Erro ao gerar";
        setProducts((prev) => prev.map((p) => (p.sku === sku ? { ...p, aiStatus: "error", error: message } : p)));
        addLog(sku, "error", message);
      }
      setBulkProgress({ current: i + 1, total: targets.length });
    }
    addLog("bulk", "success", "Geração em lote concluída");
    setBulkRunning(false);
  }, [products, selected, addLog]);

  const bulkUpdate = useCallback(async () => {
    const toUpdate = products.filter((p) => selected.has(p.sku) && p.generated);
    if (toUpdate.length === 0) return;
    setBulkRunning(true);
    setBulkProgress({ current: 0, total: toUpdate.length });
    try {
      const data = await catalogFetch({
        action: "bulk-update",
        products: toUpdate.map((p) => ({ sku: p.sku, generated: p.generated })),
      });
      if (!data.success) throw new Error(data.error || "Erro no update em lote");
      (data.results || []).forEach((r: { sku: string; success: boolean; error?: string }) => {
        setProducts((prev) => prev.map((p) => (p.sku === r.sku ? { ...p, aiStatus: r.success ? "success" : "error", error: r.error } : p)));
        addLog(r.sku, r.success ? "success" : "error", r.error || "Atualizado no Magento");
      });
      addLog("bulk", "success", `Bulk update: ${data.ok}/${data.total} OK`);
    } catch (err) {
      addLog("bulk", "error", err instanceof Error ? err.message : "Erro no update em lote");
    } finally {
      setBulkProgress({ current: toUpdate.length, total: toUpdate.length });
      setBulkRunning(false);
    }
  }, [products, selected, addLog]);

  const totalPages = Math.max(1, Math.ceil(totalProducts / pageSize));

  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-lg font-mono">Catálogo Magento + IA</CardTitle>
        <div className="flex items-center gap-2">
          <Input placeholder="Buscar SKU/Nome..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" />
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
            <option value="sales_desc">Mais vendidos</option>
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
          <Button variant="outline" size="sm" onClick={bulkUpdate} disabled={bulkRunning || selectedProducts.filter((p) => p.generated).length === 0}>
            <Play className="w-3.5 h-3.5 mr-1" /> Atualizar Magento ({selectedProducts.filter((p) => p.generated).length})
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
                    {loading ? "Carregando produtos..." : "Nenhum produto encontrado"}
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
                      <p className="text-xs text-muted-foreground font-mono">{p.sku}{(p as any).sold ? ` · ${(p as any).sold} vendidos` : ""}</p>
                    </TableCell>
                    <TableCell className="font-mono text-right">{p.price ? `R$ ${Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "-"}</TableCell>
                    <TableCell className="font-mono text-right">{(p as any).stock != null ? Number((p as any).stock).toLocaleString("pt-BR") : "—"}</TableCell>
                    <TableCell><Badge variant={p.status === "Enabled" ? "default" : "secondary"}>{p.status === "Enabled" ? "Ativo" : "Inativo"}</Badge></TableCell>
                    <TableCell>
                      {p.aiStatus === "generating" && <Loader2 className="w-4 h-4 animate-spin mx-auto text-primary" />}
                      {p.aiStatus === "preview" && <span className="text-xs text-amber-600">Preview</span>}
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
                      <Button variant="ghost" size="icon" onClick={() => openPreview(p)} disabled={p.aiStatus === "generating"} title="Preview IA">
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
            <DialogTitle className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-primary" /> 
              Preview de Otimização: {previewData?.product.name}
            </DialogTitle>
            <DialogDescription>
              SKU: <span className="font-mono text-foreground">{previewData?.product.sku}</span> — Compare a versão atual do Magento com a sugestão gerada pela IA.
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex-1 overflow-y-auto py-2">
            {previewData && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Original */}
                <Card className="bg-muted/30 border-muted flex flex-col h-full">
                  <CardHeader className="pb-3 border-b bg-muted/20">
                    <CardTitle className="text-sm font-semibold flex items-center gap-2 text-muted-foreground">
                      <Eye className="w-4 h-4" />
                      Texto Original (Magento)
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-4 text-sm flex-1">
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground block mb-1">Título</span>
                      <p className="leading-snug">{previewData.product.name}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground block mb-1">Meta Title</span>
                      <p className="font-mono text-xs p-2 bg-background rounded border">{previewData.product.meta_title || "—"}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground block mb-1">Meta Descrição</span>
                      <p className="p-2 bg-background rounded border leading-snug">{previewData.product.meta_description || "—"}</p>
                    </div>
                    <div className="flex flex-col flex-1">
                      <span className="font-semibold text-xs uppercase tracking-wider text-muted-foreground block mb-1">Descrição Curta / Detalhada</span>
                      <div className="flex-1 p-3 bg-background rounded border whitespace-pre-wrap text-muted-foreground/80 leading-relaxed overflow-x-hidden">
                        {previewData.product.description || "—"}
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Sugestão IA */}
                <Card className="border-primary/40 bg-primary/5 shadow-sm shadow-primary/10 flex flex-col h-full ring-1 ring-primary/20">
                  <CardHeader className="pb-3 border-b border-primary/20 bg-primary/10">
                    <CardTitle className="text-sm font-bold flex items-center gap-2 text-primary">
                      <Sparkles className="w-4 h-4" />
                      Sugestão Otimizada com IA
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-4 pt-4 text-sm flex-1">
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-primary/70 block mb-1">Título Aprimorado</span>
                      <p className="leading-snug font-medium text-foreground">{previewData.generated.name}</p>
                    </div>
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-primary/70 block mb-1">Meta Title Focado em SEO</span>
                      <p className="font-mono text-xs font-semibold p-2 bg-background/50 rounded border border-primary/20 text-primary">
                        {previewData.generated.meta_title}
                    </p>
                    </div>
                    <div>
                      <span className="font-semibold text-xs uppercase tracking-wider text-primary/70 block mb-1">Meta Descrição (Alta Conversão)</span>
                      <p className="font-medium text-foreground/90 p-2 bg-background/50 rounded border border-primary/20 leading-snug">
                        {previewData.generated.meta_description}
                      </p>
                    </div>
                    <div className="flex flex-col flex-1">
                      <span className="font-semibold text-xs uppercase tracking-wider text-primary/70 block mb-1">Descrição Detalhada Persuasiva</span>
                      <div className="flex-1 p-3 bg-background/50 rounded border border-primary/20 whitespace-pre-wrap text-foreground/90 leading-relaxed overflow-x-hidden">
                        {previewData.generated.description}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
          <DialogFooter className="shrink-0 pt-4 mt-2 border-t">
            <Button variant="outline" onClick={() => setShowPreview(false)}>Fechar Preview</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export default CatalogAI;
