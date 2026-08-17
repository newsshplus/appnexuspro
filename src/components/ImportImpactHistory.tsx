import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TrendingDown, TrendingUp, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface Snapshot {
  id: string;
  batch_id: string;
  sku: string;
  product_name: string | null;
  reference_rate: number;
  current_rate: number;
  rate_variation_pct: number;
  reference_cost_brl: number;
  new_cost_brl: number;
  cost_delta_brl: number;
  old_margin_pct: number | null;
  new_margin_pct: number | null;
  margin_delta_pct: number | null;
  created_at: string;
}

export default function ImportImpactHistory() {
  const [rows, setRows] = useState<Snapshot[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("import_cost_snapshots" as any)
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100);
    setRows((data as any) || []);
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, []);

  // Group by batch
  const batches = rows.reduce((acc, r) => {
    (acc[r.batch_id] ||= []).push(r);
    return acc;
  }, {} as Record<string, Snapshot[]>);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between">
        <div>
          <CardTitle className="text-base">Impacto Cambial nos Produtos Importados</CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            Histórico de recálculos disparados quando o câmbio ultrapassa o threshold configurado. Nenhum preço é alterado automaticamente.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={load} disabled={loading}>
          <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? "animate-spin" : ""}`} />
          Atualizar
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && <p className="text-sm text-muted-foreground">Carregando...</p>}
        {!loading && rows.length === 0 && (
          <p className="text-sm text-muted-foreground">
            Nenhum recálculo registrado. Marque produtos como <b>importado</b> no catálogo e defina uma cotação de referência para começar a monitorar.
          </p>
        )}
        {Object.entries(batches).slice(0, 10).map(([batchId, items]) => {
          const first = items[0];
          const avgMargin = items
            .map((r) => r.margin_delta_pct)
            .filter((v): v is number => v !== null);
          const avg = avgMargin.length
            ? +(avgMargin.reduce((a, b) => a + b, 0) / avgMargin.length).toFixed(2)
            : null;
          const top = [...items]
            .sort((a, b) => Math.abs(b.cost_delta_brl) - Math.abs(a.cost_delta_brl))
            .slice(0, 8);
          return (
            <div key={batchId} className="border border-border rounded-lg p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div className="text-xs font-mono text-muted-foreground">
                  {new Date(first.created_at).toLocaleString("pt-BR")}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge variant="outline">Câmbio: R$ {first.current_rate.toFixed(4)}</Badge>
                  <Badge variant="outline">
                    Variação: {first.rate_variation_pct >= 0 ? "+" : ""}{first.rate_variation_pct}%
                  </Badge>
                  <Badge variant="secondary">{items.length} SKUs</Badge>
                  {avg !== null && (
                    <Badge className={avg >= 0 ? "bg-emerald-500/15 text-emerald-500" : "bg-red-500/15 text-red-500"}>
                      {avg >= 0 ? <TrendingUp className="w-3 h-3 mr-1" /> : <TrendingDown className="w-3 h-3 mr-1" />}
                      Margem média: {avg >= 0 ? "+" : ""}{avg}%
                    </Badge>
                  )}
                </div>
              </div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="text-xs">SKU</TableHead>
                    <TableHead className="text-xs">Produto</TableHead>
                    <TableHead className="text-xs text-right">Custo Ref.</TableHead>
                    <TableHead className="text-xs text-right">Novo Custo</TableHead>
                    <TableHead className="text-xs text-right">Δ Custo</TableHead>
                    <TableHead className="text-xs text-right">Δ Margem</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {top.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-mono text-xs">{r.sku}</TableCell>
                      <TableCell className="text-xs truncate max-w-[220px]">{r.product_name ?? "-"}</TableCell>
                      <TableCell className="text-right text-xs">R$ {r.reference_cost_brl.toFixed(2)}</TableCell>
                      <TableCell className="text-right text-xs">R$ {r.new_cost_brl.toFixed(2)}</TableCell>
                      <TableCell className={`text-right text-xs font-medium ${r.cost_delta_brl >= 0 ? "text-red-500" : "text-emerald-500"}`}>
                        {r.cost_delta_brl >= 0 ? "+" : ""}R$ {r.cost_delta_brl.toFixed(2)}
                      </TableCell>
                      <TableCell className={`text-right text-xs font-medium ${r.margin_delta_pct === null ? "text-muted-foreground" : r.margin_delta_pct >= 0 ? "text-emerald-500" : "text-red-500"}`}>
                        {r.margin_delta_pct === null ? "-" : `${r.margin_delta_pct >= 0 ? "+" : ""}${r.margin_delta_pct}%`}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
