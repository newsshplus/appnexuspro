import { useState, useEffect, useCallback, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Checkbox, Table, TableHeader, TableRow, TableHead, TableBody, TableCell, TableCaption } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogTrigger } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { AlertCircle, CheckCircle2, Loader2, Sparkles, Trash2, Eye, ChevronLeft, ChevronRight, Play, Pause, Stop, Settings, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCachedData } from "@/hooks/useCachedData";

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

interface AIGenerated {
  name: string;
  description: string;
  short_description: string;
  meta_title: string;
  meta_description: string;
  url_key?: string;
}

interface ProductRow extends MagentoProduct {
  selected: boolean;
  generated?: GeneratedContent;
  status: "idle" | "generating" | "preview" | "updating" | "success" | "error";
  error?: string;
}

interface GeneratedContent {
  name: string;
  description: string;
  short_description: string;
  meta_title: string;
  meta_description: string;
  url_key?: string;
}

interface LogEntry {
  id: string;
  timestamp: string;
  sku: string;
  status: "generating" | "preview" | "updating" | "success" | "error";
  message: string;
}

export function CatalogAI() {
  // ─── State ───
  const [products, setProducts] = useState<MergedProduct[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [generating, setGenerating] = useState<string | null>(null);
  const [previewData, setPreviewData] = useState<{ product: ProductRow; generated: GeneratedContent } | null>(null);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkProgress, setBulkProgress] = useState({ current: 0, total: 0 });
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [totalProducts, setTotalProducts] = useState(0);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [showPreview, setShowPreview] = useState(false);
  const [previewData, setPreviewData] = useState<{ product: ProductRow; generated: GeneratedContent } | null>(null);

  const [logs, setLogs] = useState<LogEntry[]>([]);

  // ─── Helpers ───
  const addLog = useCallback((entry: Omit<LogEntry, "id" | "timestamp">) => {
    setLogs((prev) => [{ ...entry, id: crypto.randomUUID(), timestamp: new Date().toISOString() }, ...prev].slice(0, 200));
  }, []);

  const addLogEntry = useCallback((sku: string, status: LogEntry["status"], message: string) => {
    setLogs((prev) => [
      { id: crypto.randomUUID(), timestamp: new Date().toISOString(), sku, status, message },
      ...prev,
    ].slice(0, 200));
  }, []);

  // ─── Fetch Products ───
  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/catalog-ai?action=list&pageSize=${pageSize}&currentPage=${currentPage}`,
        {
          headers: {
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
          },
        }
      );
      const data = await resp.json();
      if (data.success) {
        const mapped = data.items.map((p: any) => ({
          ...p,
          selected: false,
          status: "idle" as const,
        }));
        setProducts(data.items);
        setTotalProducts(data.total);
      }
    } catch (err: any) {
      console.error("[CatalogAI] loadProducts", err);
    } finally {
      setLoading(false);
    }
  }, [currentPage, pageSize]);

  useEffect(() => { loadProducts(); }, [loadProducts]);

  // ─── Selection ───
  const toggleSelect = (sku: string) => {
    setSelected((prev) => {
      const next = new Set(selected);
      if (next.has(sku)) next.delete(sku);
      else next.add(sku);
      return next;
    });
  };

  const toggleAll = () => {
    if (selected.size === products.length) setSelected(new Set());
    else setSelected(new Set(products.map((p) => p.sku)));
  };

  const selectedProducts = useMemo(() =>
    products.filter((p) => selected.has(p.sku)),
    [products, selected]
  );

  // ─── Preview IA ───
  const openPreview = useCallback(async (product: ProductRow) => {
    setGenerating(product.sku);
    try {
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/catalog-ai?action=preview&sku=${encodeURIComponent(product.sku)}`,
        { headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } }
      );
      const data = await resp.json();
      if (data.success) {
        setPreviewData({ product: { ...data.original, selected: true, status: "preview" }, generated: data.generated });
        setShowPreview(true);
      }
    } catch (err: any) {
      console.error("[CatalogAI] preview error", err);
    } finally {
      setGenerating(null);
    }
  }, []);

  // ─── Bulk Generate ───
  const bulkGenerate = useCallback(async () => {
    const targets = products.filter((p) => selected.has(p.sku));
    if (targets.length === 0) return;

    setBulkRunning(true);
    setBulkProgress({ current: 0, total: targets.length });

    for (let i = 0; i < targets.length; i++) {
      const p = targets[i];
      setProducts((prev) => prev.map((p) => (p.sku === targets[i].sku ? { ...p, status: "generating" } : p)));
      addLog({ sku: targets[i].sku, status: "generating", message: "Gerando conteúdo com IA..." });

      try {
        const resp = await fetch(
          `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/catalog-ai?action=preview&sku=${encodeURIComponent(targets[i].sku)}`,
          { headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY } }
        );
        const data = await resp.json();
        if (data.success) {
          setProducts((prev) =>
            prev.map((p) =>
              p.sku === targets[i].sku
                ? { ...p, generated: data.generated, status: "preview" }
                : p
            )
          );
          addLog({ sku: targets[i].sku, status: "success", message: "Conteúdo gerado com sucesso" });
        } else {
          throw new Error(data.error || "Erro ao gerar");
        }
      } catch (err: any) {
        setProducts((prev) => prev.map((p) => (p.sku === targets[i].sku ? { ...p, status: "error", error: err?.message } : p)));
        addLog({ sku: targets[i].sku, status: "error", message: err?.message || "Erro ao gerar" });
      }
      setBulkProgress({ current: i + 1, total: targets.length });
    }
    addLog({ sku: "bulk", status: "success", message: "Geração em lote concluída" });
    setBulkRunning(false);
  }, []);

  // ─── Bulk Update ───
  const bulkUpdate = useCallback(async () => {
    const toUpdate = products.filter((p) => selected.has(p.sku) && p.generated);
    if (toUpdate.length === 0) return;

    setBulkRunning(true);
    setBulkProgress({ current: 0, total: toUpdate.length });

    const payload = toUpdate.map((p) => ({ sku: p.sku, generated: p.generated! }));
    try {
      const resp = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/catalog-ai?action=bulk-update`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
            apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ products: payload }),
        }
      );
      const data = await resp.json();
      if (data.success) {
        data.results.forEach((r: any) => {
          setProducts((prev) =>
            prev.map((p) =>
              p.sku === r.sku
                ? { ...p, status: r.success ? "success" : "error", error: r.error }
                : p
            )
          );
          addLog({ sku: r.sku, status: r.success ? "success" : "error", message: r.error || "Atualizado no Magento" });
        });
        addLog({ sku: "bulk", status: "success", message: `Bulk update: ${data.ok}/${data.total} OK` });
      } catch (err: any) {
        addLog({ sku: "bulk", status: "error", message: err?.message });
      } finally {
        setBulkRunning(false);
      }
    }, []);

  // ─── Render ───
  return (
    <Card className="h-full flex flex-col">
      <CardHeader className="flex flex-row items-center justify-between">
        <CardTitle className="text-lg font-mono">Catálogo Magento + IA</CardTitle>
        <div className="flex items-center gap-2">
          <Input placeholder="Buscar SKU/Nome..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-64" placeholder="Buscar SKU/Nome..." />
          <Button variant="outline" size="sm" onClick={loadProducts} disabled={loading}>
            <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} /> Atualizar
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex-1 flex flex-col overflow-hidden">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 mb-4 p-3 bg-muted/30 rounded-lg border border-border">
          <div className="flex items-center gap-2">
            <Checkbox checked={selected.size === products.length && products.length > 0} onCheckedChange={toggleAll} />
            <span className="text-sm text-muted-foreground">Selecionar todos ({products.length})</span>
          </div>
          <span className="text-sm text-muted-foreground">| {selected.size} selecionados</span>
          <Separator className="h-4" />
          <Button variant="outline" size="sm" onClick={bulkGenerate} disabled={bulkRunning || selected.size === 0}>
            <Sparkles className="w-3.5 h-3.5 mr-1" /> Gerar IA ({selected.size})
          </Button>
          <Button variant="outline" size="sm" onClick={bulkUpdate} disabled={bulkRunning || selectedProducts.filter(p => p.generated).length === 0}>
            <Play className="w-3.5 h-3.5 mr-1" /> Atualizar Magento ({selectedProducts.filter(p => p.generated).length})
          </Button>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            <Trash2 className="w-3.5 h-3.5 mr-1" /> Limpar
          </Button>
        </div>

        {/* Progress Bar */}
        {(bulkRunning || bulkRunning) && (
          <div className="mb-4">
            <div className="flex justify-between text-xs mb-1">
              <span>Progresso</span>
              <span className="font-mono">{bulkProgress.current}/{bulkProgress.total}</span>
            </div>
            <Progress value={(bulkProgress.current / bulkProgress.total) * 100} className="h-2" />
          </div>
        )}

        {/* Tabela */}
        <div className="relative overflow-x-auto flex-1 min-h-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10"><Checkbox checked={selected.size === products.length && products.length > 0} onCheckedChange={toggleAll} /></TableHead>
                <TableHead className="w-12">Imagem</TableHead>
                <TableHead>Produto / SKU</TableHead>
                <TableHead className="w-24">Preço</TableHead>
                <TableHead className="w-24">Status</TableHead>
                <TableHead className="w-28">IA Status</TableHead>
                <TableHead className="w-40">Meta Title / SEO</TableHead>
                <TableHead className="w-24">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center py-12 text-muted-foreground">
                    Nenhum produto encontrado
                  </TableCell>
                </TableRow>
              ) : (
                products.map((p) => (
                  <TableRow key={p.sku} className={cn(p.status === "error" && "bg-destructive/10", p.status === "success" && "bg-green-500/10")}>
                    <TableCell><Checkbox checked={selected.has(p.sku)} onCheckedChange={(c) => toggleSelect(p.sku)} /></TableCell>
                    <TableCell>
                      {p.image ? <img src={p.image} alt={p.name} className="w-12 h-12 object-cover rounded" /> : <div className="w-12 h-12 bg-muted rounded flex items-center justify-center text-xs text-muted-foreground">Sem img</div>}
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <p className="font-medium truncate">{p.name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{p.sku}</p>
                    </TableCell>
                    <TableCell className="font-mono text-right">{p.price ? `R$ ${Number(p.price).toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "-"}</TableCell>
                    <TableCell>
                      <Badge variant={p.status === "Enabled" ? "default" : "secondary"}>{p.status}</Badge>
                    </TableCell>
                    <TableCell>
                      {p.status === "generating" && <Loader2 className="w-4 h-4 animate-spin mx-auto text-primary" />}
                      {p.status === "preview" && <span className="text-xs text-amber-600">Preview</span>}
                      {p.status === "success" && <CheckCircle2 className="w-4 h-4 text-green-500 mx-auto" />}
                      {p.status === "error" && <AlertCircle className="w-4 h-4 text-destructive mx-auto" />}
                      {p.status === "idle" && !p.generated && <span className="text-xs text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="max-w-xs">
                      <div className="space-y-1">
                        <p className="text-xs font-mono text-muted-foreground truncate">{p.meta_title || "—"}</p>
                        {p.status === "error" && <p className="text-xs text-destructive">{p.error}</p>}
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button variant="ghost" size="icon" onClick={() => openPreview(p)} disabled={p.status === "generating"} title="Preview IA">
                          <Eye className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            // Trigger single generate
                          }}
                          disabled={!magento?.generated}
                        >
                          <Sparkles className="w-3 h-3" /> IA
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between mt-4">
          <span className="text-sm text-muted-foreground">
            Página {currentPage} de {Math.ceil(totalProducts / pageSize)} · Total: {totalProducts}
          </span>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}><ChevronLeft className="w-4 h-4" /></Button>
            <Button variant="outline" size="sm" onClick={() => setCurrentPage((p) => p + 1)} disabled={currentPage >= Math.ceil(totalProducts / pageSize)}><ChevronRight className="w-4 h-4" /></Button>
          </div>
        </div>

        {/* Preview Modal */}
        {showPreview && previewData && (
          <Dialog open={showPreview} onOpenChange={setShowPreview}>
            <DialogContent className="max-w-4xl max-h-[90vh]">
              <DialogHeader>
                <DialogTitle className="flex items-center justify-between">
                  <div>
                    <DialogTitle>Preview IA: {previewData.product.name}</DialogTitle>
                    <DialogDescription>SKU: {previewData.product.sku}</DialogDescription>
                  </div>
                  <Button variant="ghost" size="icon" onClick={() => setShowPreview(false)}><X className="w-4 h-4" /></DialogTitle>
                </DialogHeader>
                <DialogContent className="grid grid-cols-2 gap-6 p-0">
                  <div className="space-y-4 border-r pr-6 border-border/50">
                    <h4 className="font-semibold text-muted-foreground">ORIGINAL</h4>
                    <div className="space-y-3 text-sm">
                      <div><span className="font-medium">Nome:</span> <p className="text-muted-foreground">{previewData.product.name}</p></div>
                      <div><span className="font-medium">Meta Title:</span> <p className="text-muted-foreground truncate">{magento?.meta_title || "—"}</p></div>
                      <div><span className="font-medium">Meta Desc:</span> <p className="text-muted-foreground line-clamp-2">{magento?.meta_description || "—"}</p></div>
                      <div><span className="font-medium">Descrição:</span> <div className="text-muted-foreground prose prose-sm max-h-60 overflow-y-auto whitespace-pre-wrap">{magento?.description || "—"}</div></div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <h4 className="font-semibold text-primary">GERADO PELA IA</h4>
                    <div className="space-y-3">
                      <div><span className="font-medium">Nome:</span> <p className="font-semibold">{previewData.generated.name}</p></div>
                      <div><span className="font-medium">Meta Title:</span> <p className="text-green-600 font-mono">{previewData.generated.meta_title}</p></div>
                      <div><span className="font-medium">Meta Desc:</span> <p className="line-clamp-2">{previewData.generated.meta_description}</p></div>
                      <div><span className="font-medium">Descrição:</span> <div className="prose prose-sm max-h-60 overflow-y-auto">{previewData.generated.description}</div></div>
                    </div>
                  </div>
                </DialogContent>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setShowPreview(false)}>Fechar</Button>
                  <Button onClick={() => applyPreview(previewData.product.sku)}>Aplicar esta sugestão</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          )}
        )}
        {/* Logs Panel */}
        <Card className="mt-4">
          <CardHeader className="flex items-center justify-between">
            <CardTitle className="text-sm font-mono">Log de Execução</CardTitle>
            <Button variant="ghost" size="sm" onClick={() => setLogs([])}><Trash2 className="w-3.5 h-3.5" /></Button>
          </CardHeader>
          <CardContent>
            <ScrollArea className="h-64">
              <div className="space-y-1 font-mono text-xs font-mono">
                {logs.map((log, i) => (
                  <div
                    key={i}
                    className={cn(
                      "flex items-center gap-2 p-2 rounded text-xs font-mono",
                      log.status === "success" && "bg-green-500/10 text-green-700 dark:text-green-400",
                      log.status === "error" && "bg-destructive/10 text-destructive",
                      log.status === "generating" && "bg-primary/10 text-primary",
                      log.status === "success" && "bg-green-500/10 text-green-700",
                      log.status === "preview" && "bg-amber-500/10 text-amber-700"
                    )}
                  >
                    <span className="text-muted-foreground w-20">{new Date(log.timestamp).toLocaleTimeString()}</span>
                    <span className="w-24 font-mono">{log.sku}</span>
                    <span className="flex-1">{log.message}</span>
                    <span className={cn(
                      "px-2 py-0.5 rounded text-[10px] font-semibold",
                      log.status === "success" && "bg-green-500/20 text-green-700",
                      log.status === "error" && "bg-destructive/20 text-destructive",
                      log.status === "generating" && "bg-primary/20 text-primary",
                      log.status === "preview" && "bg-amber-500/20 text-amber-700",
                      log.status === "success" && "bg-green-500/20 text-green-700"
                    )}>
                      {log.status.toUpperCase()}
                    </span>
                  </div>
                ))}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>
      </Card>
    );
  }

  return <CatalogAI />;
}