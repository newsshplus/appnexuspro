import { useState, useMemo } from "react";
import { format } from "date-fns";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { CalendarIcon } from "lucide-react";

interface DailySalesCardProps {
  allData: any[];
}

export function DailySalesCard({ allData }: DailySalesCardProps) {
  const [selectedDate, setSelectedDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [isDialogOpen, setIsDialogOpen] = useState(false);

  const getValor = (d: any) => d.valor_sem_frete ?? d.valor_total ?? 0;

  const { totalVendas, breakdown } = useMemo(() => {
    if (!allData) return { totalVendas: 0, breakdown: { rows: [], allSetores: [] } };
    
    const daySales = allData.filter(d =>
      d.data_pedido?.substring(0, 10) === selectedDate &&
      d.status === "Faturada" &&
      d.categoria !== "Interna"
    );

    const total = daySales.reduce((sum, d) => sum + getValor(d), 0);

    const map: Record<string, Record<string, number>> = {};
    daySales.forEach(d => {
      const seller = d.vendedora || "N/A";
      const setor = d.categoria || "Sem setor";
      if (!map[seller]) map[seller] = {};
      map[seller][setor] = (map[seller][setor] || 0) + getValor(d);
    });

    const rows = Object.entries(map)
      .map(([vendedor, setores]) => ({
        vendedor,
        total: Object.values(setores).reduce((a, b) => a + b, 0),
        setores
      }))
      .sort((a, b) => b.total - a.total);

    const allSetores = [...new Set(daySales.map(d => d.categoria || "Sem setor"))].sort();

    return { totalVendas: total, breakdown: { rows, allSetores } };
  }, [allData, selectedDate]);

  return (
    <>
      <Card className="rounded-xl border border-border bg-card p-5 relative overflow-hidden group hover:shadow-md transition-all">
        <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent" />
        <div className="flex flex-col gap-3 relative z-10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Vendas do Dia</span>
            <Input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="h-8 text-xs w-[130px] px-2 py-1 bg-secondary/50 cursor-pointer"
            />
          </div>
          <div
            className="text-2xl font-mono font-bold text-foreground cursor-pointer hover:text-primary transition-colors w-fit"
            onClick={() => setIsDialogOpen(true)}
            title="Clique para ver o detalhamento por vendedor e setor"
          >
            R$ {totalVendas.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>
      </Card>

      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-4xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-xl">
              Detalhamento de Vendas - {format(new Date(selectedDate + "T12:00:00"), "dd/MM/yyyy")}
            </DialogTitle>
            <DialogDescription>
              Vendas faturadas no dia selecionado, agrupadas por vendedor e setor (Canal).
            </DialogDescription>
          </DialogHeader>

          <div className="overflow-auto flex-1 mt-4">
            {breakdown.rows.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                <CalendarIcon className="w-12 h-12 mb-4 opacity-20" />
                <p>Nenhuma venda faturada neste dia.</p>
              </div>
            ) : (
              <div className="rounded-md border">
                <Table>
                  <TableHeader className="bg-secondary/50">
                    <TableRow>
                      <TableHead className="font-semibold text-foreground">Vendedor</TableHead>
                      {breakdown.allSetores.map(s => (
                        <TableHead key={s} className="text-right font-semibold text-foreground">{s}</TableHead>
                      ))}
                      <TableHead className="text-right font-bold text-primary">Total Geral</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {breakdown.rows.map(row => (
                      <TableRow key={row.vendedor} className="hover:bg-secondary/30">
                        <TableCell className="font-medium">{row.vendedor}</TableCell>
                        {breakdown.allSetores.map(s => (
                          <TableCell key={s} className="text-right text-muted-foreground font-mono">
                            {row.setores[s] ? `R$ ${row.setores[s].toLocaleString("pt-BR", { minimumFractionDigits: 2 })}` : "-"}
                          </TableCell>
                        ))}
                        <TableCell className="text-right font-bold text-primary font-mono bg-primary/5">
                          R$ {row.total.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
