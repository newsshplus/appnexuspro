import React from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Download, Info } from "lucide-react";
import { cn } from "@/lib/utils";

export function RfmMatrixPanel({ segments, selectedSegment, setSelectedSegment, SEGMENT_DESC, exportTable, brl }: any) {
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Info className="w-5 h-5 text-primary" /> O que é a Matriz RFM?</CardTitle>
          <CardDescription className="text-sm space-y-1 pt-2">
            <p><strong>RFM</strong> classifica clientes em 3 dimensões, com nota de 1 a 5:</p>
            <ul className="list-disc pl-6 space-y-0.5 text-xs">
              <li><strong>R</strong>ecency — há quantos dias o cliente fez a última compra (quanto mais recente, melhor)</li>
              <li><strong>F</strong>requency — quantas compras fez nos últimos 12 meses</li>
              <li><strong>M</strong>onetary — quanto gastou no período</li>
            </ul>
            <p className="pt-1">Cada cliente recebe scores R/F/M e cai em um segmento de ação prática.</p>
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-3">
        {Object.keys(SEGMENT_DESC).map((seg) => {
          const count = (segments[seg] || []).length;
          const active = selectedSegment === seg;
          return (
            <button key={seg} onClick={() => setSelectedSegment(seg)} className={cn("text-left p-3 rounded-lg border transition", active ? "border-primary bg-primary/10" : "border-border hover:border-primary/40")}>
              <div className="text-xs font-semibold">{seg}</div>
              <div className="text-2xl font-bold mt-1">{count}</div>
              <div className="text-[10px] text-muted-foreground mt-1 line-clamp-2">{SEGMENT_DESC[seg]}</div>
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>{selectedSegment}</CardTitle>
            <CardDescription>{SEGMENT_DESC[selectedSegment]}</CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => exportTable(segments[selectedSegment] || [], `rfm_${selectedSegment}`)}>
            <Download className="w-4 h-4 mr-2" /> Exportar
          </Button>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Cliente</TableHead>
                <TableHead>E-mail</TableHead>
                <TableHead className="text-right">R</TableHead>
                <TableHead className="text-right">F</TableHead>
                <TableHead className="text-right">M</TableHead>
                <TableHead className="text-right">Pedidos</TableHead>
                <TableHead className="text-right">Gasto Total</TableHead>
                <TableHead className="text-right">Última compra</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(segments[selectedSegment] || []).length === 0 ? (
                <TableRow><TableCell colSpan={8} className="text-center italic text-muted-foreground py-6">Nenhum cliente neste segmento.</TableCell></TableRow>
              ) : (segments[selectedSegment] || []).slice(0, 200).map((c: any) => (
                <TableRow key={c.id}>
                  <TableCell className="max-w-[160px] truncate">{c.name || "—"}</TableCell>
                  <TableCell className="max-w-[200px] truncate text-xs">{c.email || "—"}</TableCell>
                  <TableCell className="text-right font-mono">{c.R}</TableCell>
                  <TableCell className="text-right font-mono">{c.F}</TableCell>
                  <TableCell className="text-right font-mono">{c.M}</TableCell>
                  <TableCell className="text-right">{c.count}</TableCell>
                  <TableCell className="text-right font-medium">{brl(c.total)}</TableCell>
                  <TableCell className="text-right text-xs text-muted-foreground">{c.recencyDays}d atrás</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
