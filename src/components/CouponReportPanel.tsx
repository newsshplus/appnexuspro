import React, { useState, useMemo, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Loader2, DollarSign, Tag, ShoppingCart, Percent, ChevronLeft, ChevronRight, Search } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";

const brl = (n: number) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export default function CouponReportPanel() {
  const [month, setMonth] = useState<string>(String(new Date().getMonth() + 1));
  const [year, setYear] = useState<string>(String(new Date().getFullYear()));
  const [data, setData] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 10;

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("magento-coupons-report", {
        body: { month: parseInt(month), year: parseInt(year) }
      });
      
      if (error) throw error;
      if (result && Array.isArray(result)) {
        setData(result);
      } else {
        setData([]);
      }
      setCurrentPage(1);
      toast.success("Relatório de cupons atualizado");
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao carregar relatório: " + error.message);
    } finally {
      setLoading(false);
    }
  };

  // Load initially
  useEffect(() => {
    fetchData();
  }, []);

  const summary = useMemo(() => {
    return data.reduce((acc, curr) => ({
      uses: acc.uses + curr.uses,
      subtotal: acc.subtotal + curr.subtotal,
      discount: acc.discount + curr.discount_amount,
      total: acc.total + curr.grand_total,
    }), { uses: 0, subtotal: 0, discount: 0, total: 0 });
  }, [data]);

  const totalPages = Math.ceil(data.length / itemsPerPage);
  const paginatedData = data.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row gap-4 items-end">
        <div className="grid gap-1">
          <label className="text-xs font-semibold text-muted-foreground">Mês</label>
          <Select value={month} onValueChange={setMonth}>
            <SelectTrigger className="w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }).map((_, i) => (
                <SelectItem key={i + 1} value={String(i + 1)}>
                  {format(new Date(2000, i, 1), "MMMM", { locale: ptBR })}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        
        <div className="grid gap-1">
          <label className="text-xs font-semibold text-muted-foreground">Ano</label>
          <Select value={year} onValueChange={setYear}>
            <SelectTrigger className="w-[120px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {[2023, 2024, 2025, 2026].map(y => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <Button onClick={fetchData} disabled={loading} className="gap-2">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
          Buscar
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between space-y-0 pb-2">
              <p className="text-sm font-medium">Total de Usos</p>
              <Tag className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="text-2xl font-bold">{summary.uses}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between space-y-0 pb-2">
              <p className="text-sm font-medium">Soma de Subtotais</p>
              <ShoppingCart className="h-4 w-4 text-muted-foreground" />
            </div>
            <div className="text-2xl font-bold">{brl(summary.subtotal)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between space-y-0 pb-2">
              <p className="text-sm font-medium">Soma de Descontos</p>
              <Percent className="h-4 w-4 text-rose-500" />
            </div>
            <div className="text-2xl font-bold text-rose-500">{brl(summary.discount)}</div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-6">
            <div className="flex items-center justify-between space-y-0 pb-2">
              <p className="text-sm font-medium">Total de Vendas</p>
              <DollarSign className="h-4 w-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold text-emerald-500">{brl(summary.total)}</div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Relatório Detalhado</CardTitle>
          <CardDescription>Uso de cupons no período selecionado</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mês/Ano</TableHead>
                  <TableHead>Código do Cupom</TableHead>
                  <TableHead>Regra / Vendedor</TableHead>
                  <TableHead className="text-right">Usos</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead className="text-right">Desconto</TableHead>
                  <TableHead className="text-right">Total Vendas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {loading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-10 text-muted-foreground">
                      <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2" />
                      Buscando dados no Magento...
                    </TableCell>
                  </TableRow>
                ) : paginatedData.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-10 text-muted-foreground italic">
                      Nenhum cupom utilizado neste período.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedData.map((row) => (
                    <TableRow key={row.coupon_code}>
                      <TableCell className="text-xs text-muted-foreground">{row.interval}</TableCell>
                      <TableCell className="font-mono font-bold">{row.coupon_code}</TableCell>
                      <TableCell className="max-w-[200px] truncate" title={row.discount_description}>
                        {row.discount_description}
                      </TableCell>
                      <TableCell className="text-right font-medium">{row.uses}</TableCell>
                      <TableCell className="text-right text-muted-foreground">{brl(row.subtotal)}</TableCell>
                      <TableCell className="text-right text-rose-500 font-medium">{brl(row.discount_amount)}</TableCell>
                      <TableCell className="text-right text-emerald-500 font-medium">{brl(row.grand_total)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-end space-x-2 py-4">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
                disabled={currentPage === 1}
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Anterior
              </Button>
              <div className="text-sm text-muted-foreground font-medium">
                Página {currentPage} de {totalPages}
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
                disabled={currentPage === totalPages}
              >
                Próximo <ChevronRight className="w-4 h-4 ml-1" />
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
