import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Search, ChevronDown, ChevronUp, Loader2, RefreshCw, ExternalLink, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";

export function PriceMonitorPanel({
  isAdmin, monitorCollapsed, setMonitorCollapsed, monitorSearch, setMonitorSearch,
  monitorPageSize, setMonitorPageSize, openMonitorDialog, scanning, scanGoogleShopping, scanTop100,
  competitorsBySku, highlightSku, brl, format, parseISO, openExternalProductUrl, deleteCompetitor
}: any) {
  const [onlyLosing, setOnlyLosing] = React.useState(false);
  // A lista de cada SKU já vem do mais barato para o mais caro.
  const gapOf = (list: any[]) => { const o = Number(list[0]?.our_price || 0), c = Number(list[0]?.competitor_price || 0); return o > 0 && c > 0 ? (1 - c / o) * 100 : 0; };
  const losing = Object.values(competitorsBySku || {}).filter((l: any) => gapOf(l) > 0).length;
  return (
    <Card>
      <CardHeader className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setMonitorCollapsed((v: boolean) => !v)}>
            {monitorCollapsed ? <ChevronDown className="w-4 h-4" /> : <ChevronUp className="w-4 h-4" />}
          </Button>
          <div>
            <CardTitle>Monitor de Margens & Preços</CardTitle>
            <CardDescription>Auditoria de margens e preços de concorrentes no mercado livre e google shopping.</CardDescription>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          <div className="relative w-full sm:w-56">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input value={monitorSearch} onChange={(e: any) => setMonitorSearch(e.target.value)} placeholder="SKU ou título…" className="pl-8 h-9" />
          </div>
          <Select value={monitorPageSize} onValueChange={setMonitorPageSize}>
            <SelectTrigger className="w-[110px] h-9"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="10">10 itens</SelectItem>
              <SelectItem value="50">50 itens</SelectItem>
              <SelectItem value="100">100 itens</SelectItem>
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" onClick={() => openMonitorDialog()} disabled={scanning} className="gap-2">
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />} Buscar 1 produto
          </Button>
          <Button size="sm" variant="outline" onClick={scanGoogleShopping} disabled={scanning} className="gap-2">
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Top 10
          </Button>
          <Button size="sm" onClick={scanTop100} disabled={scanning} className="gap-2">
            {scanning ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Top 100 Mais Vendidos
          </Button>
        </div>
      </CardHeader>
      {!monitorCollapsed && (
      <CardContent className="space-y-6">
        {losing > 0 && <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted p-3 text-sm">
          <span>Em <b>{losing}</b> de {Object.keys(competitorsBySku).length} produtos há concorrente mais barato.</span>
          <Button size="sm" variant={onlyLosing ? "default" : "outline"} onClick={() => setOnlyLosing(!onlyLosing)}>{onlyLosing ? "Ver todos" : "Ver só esses, maior diferença primeiro"}</Button>
        </div>}
        {(() => {
          const term = monitorSearch.trim().toLowerCase();
          const entries = Object.entries(competitorsBySku || {})
            .filter(([sku, list]: any) => {
              if (onlyLosing && gapOf(list) <= 0) return false;
              if (!term) return true;
              const name = String(list[0]?.product_name || "").toLowerCase();
              return sku.toLowerCase().includes(term) || name.includes(term);
            })
            .sort(([a], [b]) => (a === highlightSku ? -1 : b === highlightSku ? 1 : onlyLosing ? gapOf(competitorsBySku[b]) - gapOf(competitorsBySku[a]) : 0))
            .slice(0, Number(monitorPageSize) || 10);
            
          if (entries.length === 0) {
            return <div className="text-center text-muted-foreground italic py-10">Nenhum resultado para o filtro aplicado.</div>;
          }
          
          return entries.map(([sku, list]: any) => {
            const ourPrice = Number(list[0]?.our_price || 0);
            const cheapest = list[0];
            const isHL = sku === highlightSku;
            return (
              <div key={sku} className={`border rounded-lg overflow-hidden ${isHL ? "border-primary ring-2 ring-primary/40" : "border-border"}`}>
                <div className="flex items-center justify-between bg-secondary/40 px-4 py-2">
                  <div>
                    <div className="font-mono font-bold text-sm">{sku}</div>
                    <div className="text-xs text-muted-foreground">{list[0].product_name}</div>
                  </div>
                  <div className="text-right text-xs">
                    <div>Nosso preço: <strong>{brl(ourPrice)}</strong></div>
                    <div>Menor concorrente: <strong className="text-emerald-500">{brl(Number(cheapest.competitor_price))}</strong></div>
                  </div>
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Concorrente</TableHead>
                      <TableHead>Fonte</TableHead>
                      <TableHead className="text-right">Preço</TableHead>
                      <TableHead className="text-right">Diferença</TableHead>
                      <TableHead className="text-right">Última verificação</TableHead>
                      <TableHead className="text-right">Ação</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {list.map((c: any) => {
                      const diff = ourPrice > 0 ? ((ourPrice - Number(c.competitor_price)) / Number(c.competitor_price)) * 100 : 0;
                      const isML = c.source === "mercado_livre";
                      return (
                        <TableRow key={c.id}>
                          <TableCell className="text-xs">{c.competitor_name || "—"}</TableCell>
                          <TableCell>
                            <span className={cn("inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-mono border", isML ? "border-yellow-500/40 bg-yellow-500/10 text-yellow-700" : "border-blue-500/40 bg-blue-500/10 text-blue-700")}>
                              {isML ? "Mercado Livre" : "Google Shopping"}
                            </span>
                          </TableCell>
                          <TableCell className="text-right font-medium">{brl(Number(c.competitor_price))}</TableCell>
                          <TableCell className={cn("text-right font-bold text-xs", diff > 0 ? "text-rose-500" : "text-emerald-500")}>
                            {ourPrice > 0 ? `${diff > 0 ? "+" : ""}${diff.toFixed(1)}%` : "—"}
                          </TableCell>
                          <TableCell className="text-right text-xs text-muted-foreground">{c.last_check_at ? format(parseISO(c.last_check_at), "dd/MM HH:mm") : "—"}</TableCell>
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1">
                              {c.competitor_url && <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => openExternalProductUrl(c.competitor_url)}><ExternalLink className="w-4 h-4" /></Button>}
                              <Button variant="ghost" size="icon" className="h-8 w-8 text-rose-500" onClick={() => deleteCompetitor(c.id)}><Trash2 className="w-4 h-4" /></Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            );
          });
        })()}
      </CardContent>
      )}
    </Card>
  );
}
