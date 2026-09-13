import React, { useState, useMemo, useEffect } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Loader2, Search, DollarSign, Tag, Download, ShoppingCart } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { utils, writeFile } from "xlsx";
import { Badge } from "@/components/ui/badge";

export default function CouponReportPanel({ globalMonth, globalYear, hideFilters }: { globalMonth?: string, globalYear?: string, hideFilters?: boolean } = {}) {
  const [month, setMonth] = useState<string>(globalMonth || (new Date().getMonth() + 1).toString());
  const [year, setYear] = useState<string>(globalYear || new Date().getFullYear().toString());
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<any[]>([]);

  useEffect(() => {
    if (globalMonth) setMonth(globalMonth);
    if (globalYear) setYear(globalYear);
  }, [globalMonth, globalYear]);

  const fetchData = async () => {
    setLoading(true);
    try {
      const { data: result, error } = await supabase.functions.invoke("magento-coupons-report", {
        body: { month: parseInt(month), year: parseInt(year) },
      });

      if (error) throw error;
      if (result?.error) throw new Error(result.error);

      setData(result || []);
      if (result?.length === 0 && !hideFilters) {
        toast.info("Nenhum cupom utilizado neste período.");
      }
    } catch (error: any) {
      console.error(error);
      toast.error("Erro ao buscar dados do Magento: " + (error.message || "Falha desconhecida"));
    } finally {
      setLoading(false);
    }
  };

  // Handle automatic fetch when filters are hidden and dates change
  useEffect(() => {
    if (hideFilters) {
      const t = setTimeout(() => {
        fetchData();
      }, 50);
      return () => clearTimeout(t);
    }
  }, [globalMonth, globalYear, hideFilters]); // eslint-disable-line react-hooks/exhaustive-deps

  const exportTable = () => {
    if (data.length === 0) return;
    const ws = utils.json_to_sheet(data);
    const wb = utils.book_new();
    utils.book_append_sheet(wb, ws, "Cupons");
    writeFile(wb, `Relatorio_Cupons_${month}_${year}.xlsx`);
  };

  const totals = useMemo(() => {
    return data.reduce(
      (acc, curr) => ({
        uses: acc.uses + (curr.uses || 0),
        subtotal: acc.subtotal + (curr.subtotal || 0),
        discount: acc.discount + (curr.discount_amount || 0),
        grandTotal: acc.grandTotal + (curr.grand_total || 0),
      }),
      { uses: 0, subtotal: 0, discount: 0, grandTotal: 0 }
    );
  }, [data]);

  const brl = (n: number) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const StatCard = ({ title, value, icon: Icon, sub }: any) => (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
        <CardTitle className="text-sm font-medium">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className="text-2xl font-bold">{value}</div>
        {sub && <p className="text-xs text-muted-foreground mt-1">{sub}</p>}
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <CardTitle>Auditoria de Cupons (API Magento)</CardTitle>
            <CardDescription>Busca diretamente na API REST do Magento os cupons aplicados no período.</CardDescription>
          </div>
          {!hideFilters && (
            <div className="flex flex-wrap items-center gap-3">
              <Select value={month} onValueChange={setMonth}>
                <SelectTrigger className="w-[120px]">
                  <SelectValue placeholder="Mês" />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 12 }).map((_, i) => (
                    <SelectItem key={i + 1} value={(i + 1).toString()}>
                      Mês {i + 1}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="w-[100px]">
                  <SelectValue placeholder="Ano" />
                </SelectTrigger>
                <SelectContent>
                  {[2023, 2024, 2025, 2026].map((y) => (
                    <SelectItem key={y} value={y.toString()}>
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button onClick={fetchData} disabled={loading} className="gap-2 bg-primary hover:bg-primary/90">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Buscar Cupons
              </Button>
              <Button variant="outline" onClick={exportTable} disabled={data.length === 0} className="gap-2">
                <Download className="w-4 h-4" /> Exportar XLS
              </Button>
            </div>
          )}
          {hideFilters && (
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={fetchData} disabled={loading} size="sm" className="gap-2 bg-primary hover:bg-primary/90">
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                Atualizar Dados
              </Button>
              <Button variant="outline" size="sm" onClick={exportTable} disabled={data.length === 0} className="gap-2">
                <Download className="w-4 h-4" /> Exportar
              </Button>
            </div>
          )}
        </CardHeader>
      </Card>

      {data.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard title="Total de Usos" value={totals.uses} icon={ShoppingCart} />
          <StatCard title="Soma de Subtotais" value={brl(totals.subtotal)} icon={DollarSign} />
          <StatCard title="Soma de Descontos" value={`-${brl(totals.discount)}`} icon={Tag} />
          <StatCard title="Soma Total Vendas" value={brl(totals.grandTotal)} icon={DollarSign} />
        </div>
      )}

      <Card>
        <CardContent className="p-0 overflow-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Código do Cupom</TableHead>
                <TableHead>Regra de Preço / Vendedor</TableHead>
                <TableHead className="text-right">Usos</TableHead>
                <TableHead className="text-right">Subtotal</TableHead>
                <TableHead className="text-right">Desconto</TableHead>
                <TableHead className="text-right">Total Vendas (Grand Total)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center py-10 text-muted-foreground italic">
                    Realize uma busca para visualizar os dados de cupons da API.
                  </TableCell>
                </TableRow>
              ) : (
                data.map((row) => (
                  <TableRow key={row.coupon_code}>
                    <TableCell>
                      <Badge variant="outline" className="font-mono font-bold">{row.coupon_code}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">{row.discount_description || "Sem descrição"}</TableCell>
                    <TableCell className="text-right font-medium">{row.uses}</TableCell>
                    <TableCell className="text-right">{brl(row.subtotal)}</TableCell>
                    <TableCell className="text-right font-medium text-rose-500">-{brl(row.discount_amount)}</TableCell>
                    <TableCell className="text-right font-bold text-emerald-600">{brl(row.grand_total)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
