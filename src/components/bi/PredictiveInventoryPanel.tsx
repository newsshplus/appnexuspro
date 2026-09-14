import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Search, MessageSquareWarning } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export function PredictiveInventoryPanel({
  inventory, filteredInventory, inventorySearch, setInventorySearch,
  inventoryFilter, setInventoryFilter, complaintMentions, openMonitorDialog
}: any) {
  return (
    <Card>
      <CardHeader className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div>
          <CardTitle>Previsão de Ruptura Inteligente</CardTitle>
          <CardDescription>
            Giro real calculado a partir dos pedidos do período selecionado (Magento) cruzados com o estoque atual.
          </CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <div className="relative w-full md:w-64">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input placeholder="SKU ou nome..." className="pl-9 h-9" value={inventorySearch} onChange={(e: any) => setInventorySearch(e.target.value)} />
          </div>
          <div className="flex bg-secondary/50 rounded-lg p-1 flex-wrap">
            {[
              { v: "all", l: "Todos" },
              { v: "critical", l: "Crítico", c: "text-rose-500" },
              { v: "attention", l: "Atenção", c: "text-amber-500" },
              { v: "high_velocity", l: "Mais Vendidos", c: "text-blue-500" },
              { v: "no_velocity", l: "Sem Giro", c: "text-muted-foreground" },
            ].map((f) => (
              <Button key={f.v} variant={inventoryFilter === f.v ? "secondary" : "ghost"} size="sm" className={cn("h-7 text-[10px] uppercase font-bold", f.c)} onClick={() => setInventoryFilter(f.v)}>
                {f.l}
              </Button>
            ))}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="text-xs text-muted-foreground mb-2">
          {filteredInventory.length} produto(s) exibido(s) · {inventory.length} no catálogo total
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Produto</TableHead>
              <TableHead className="text-right">Estoque</TableHead>
              <TableHead className="text-right">Vendas (Período)</TableHead>
              <TableHead className="text-right">Giro/dia</TableHead>
              <TableHead className="text-right">Dias Restantes</TableHead>
              <TableHead className="text-right">Status</TableHead>
              <TableHead className="text-right">Ação</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredInventory.length === 0 ? (
              <TableRow><TableCell colSpan={7} className="text-center py-10 text-muted-foreground italic">Nenhum produto encontrado.</TableCell></TableRow>
            ) : filteredInventory.slice(0, 100).map((i: any) => (
              <TableRow key={i.sku}>
                <TableCell className="font-medium">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-bold text-xs">{i.sku}</span>
                      {complaintMentions?.get(i.sku) && (
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Badge variant="outline" className="h-4 px-1.5 text-[9px] gap-1 bg-amber-500/10 text-amber-600 border-amber-500/30 cursor-help">
                                <MessageSquareWarning className="w-2.5 h-2.5" />
                                Mencionado
                              </Badge>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs text-xs">
                              <p className="font-semibold mb-1">{complaintMentions.get(i.sku)!.count} termo(s) no Reclame Aqui</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      )}
                    </div>
                    {i.name && <span className="text-[10px] text-muted-foreground truncate max-w-[300px]">{i.name}</span>}
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  {i.qty === null ? (
                    <Badge variant="outline" className="text-[10px] bg-emerald-500/10 text-emerald-600 border-emerald-500/30">Disponível</Badge>
                  ) : i.qty > 0 ? i.qty : (
                    <Badge variant="outline" className="text-[10px] bg-rose-500/10 text-rose-600 border-rose-500/30">Sem estoque</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">{i.soldPeriod}</TableCell>
                <TableCell className="text-right">{i.velocity}</TableCell>
                <TableCell className="text-right">{i.velocity > 0 ? `${Math.round(i.daysLeft)} dias` : "—"}</TableCell>
                <TableCell className="text-right">
                  <span className={cn(
                    "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase",
                    i.velocity === 0 ? "bg-muted text-muted-foreground" :
                    i.daysLeft < 7 ? "bg-rose-500/10 text-rose-500" :
                    i.daysLeft < 30 ? "bg-amber-500/10 text-amber-500" : "bg-emerald-500/10 text-emerald-500"
                  )}>
                    {i.velocity === 0 ? "Sem Giro" : i.daysLeft < 7 ? "Ruptura" : i.daysLeft < 30 ? "Atenção" : "Saudável"}
                  </span>
                </TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="ghost" className="h-7 px-2 text-[10px] gap-1" onClick={() => openMonitorDialog({ sku: i.sku, query: i.name, price: i.price })}>
                    <Search className="w-3 h-3" /> Preço
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
