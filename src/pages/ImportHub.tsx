import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Upload, FileSpreadsheet, AlertCircle, ArrowLeft } from "lucide-react";
import { processSpreadsheet } from "@/services/spreadsheetService";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import GoogleSheetsSync from "@/components/GoogleSheetsSync";
import { supabase } from "@/integrations/supabase/client";
import { type SalesRow, parseSheetDate, detectAmbiguousDateFormat, dedupeSalesOrderUpserts } from "@/lib/google-sheets";


export default function ImportHub() {
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();

  const handleSheetData = async (rows: SalesRow[]) => {
    if (!rows.length) {
      toast.error("Nenhum dado encontrado na planilha.");
      return;
    }
    const dateFmt = detectAmbiguousDateFormat(rows);
    const records = rows.map(r => ({
      numero_pedido: r.nota || "-",
      data_pedido: r.data ? parseSheetDate(r.data, dateFmt) : new Date().toISOString().substring(0, 10),
      nome_cliente: r.nomeCliente || r.cliente || null,
      cliente: r.empresa || r.cliente || "-",
      vendedora: r.representante || "-",
      sku: r.sku || "-",
      descricao: r.descricao || r.nota || "-",
      forma_pagto: r.formaPagto || null,
      quantidade: r.quantidade || 1,
      valor_unitario: r.valorUnitario || r.valorItens || 0,
      valor_total: typeof r.valorItens === "number" ? r.valorItens : parseFloat(String(r.valorItens || "0").replace(/[^\d,.-]/g, "").replace(",", ".")) || 0,
      valor_frete: r.valorFrete || null,
      valor_sem_frete: r.valorSemFrete || null,
      status: r.status || "Faturada",
      canal: r.canal || null,
      estado: r.estado || null,
      cidade: r.cidade || null,
      categoria: r.categoria || null,
      matriz_filial: r.matrizFilial || null,
      tipo_cliente: r.tipoCliente || null,
      tipo_frete: r.tipoFrete || null,
      transportadora: r.transportadora || null,
      requisicao_parceiro: r.requisicaoParceiro || null,
    }));
    const deduped = dedupeSalesOrderUpserts(records as any[]) as typeof records;
    const { error } = await supabase.from("sales_orders").upsert(deduped, { onConflict: "numero_pedido", ignoreDuplicates: false });
    if (error) throw new Error(error.message);
    toast.success(`${records.length} pedidos sincronizados do Google Sheets.`);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, type: 'purchase' | 'sale') => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    toast.loading(`Processando ${type === 'purchase' ? 'compras' : 'vendas'}...`);

    try {
      const result = await processSpreadsheet(file, type) as { count: number };
      toast.success(`Sucesso! ${result.count} registros importados.`);
    } catch (error) {
      console.error(error);
      toast.error("Erro ao processar arquivo. Verifique se o formato é válido.");
    } finally {
      setLoading(false);
      toast.dismiss();
    }
  };

  const purchaseAccept = ".xlsx,.xls,.xlsm,.xlsb,.csv,.tsv,.ods,.txt,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv";

  return (
    <div className="p-3 sm:p-6 lg:p-8">
      <div className="max-w-4xl mx-auto space-y-6">
          <div className="flex items-center gap-3">
            <Button variant="outline" size="sm" onClick={() => navigate(-1)}>
              <ArrowLeft className="w-4 h-4 mr-2" /> Voltar
            </Button>
            <h1 className="text-3xl font-bold">Importação de Dados</h1>
          </div>
          <p className="text-muted-foreground">Importe suas planilhas de compras (China) e vendas para análise automática.</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <FileSpreadsheet className="text-blue-500" />
                  Compras (China)
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">
                  Aceita: XLSX, XLS, XLSM, XLSB, CSV, TSV, ODS e TXT. A IA mapeia colunas automaticamente.
                </p>
                <div className="flex items-center gap-2">
                  <Input
                    type="file"
                    accept={purchaseAccept}
                    onChange={(e) => handleFileUpload(e, 'purchase')}
                    disabled={loading}
                  />
                  <Upload className="w-5 h-5 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Upload className="text-green-500" />
                  Vendas Nacionais
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <p className="text-sm text-muted-foreground">Importe seus relatórios de vendas para cruzar com o estoque e calcular lucros.</p>
                <div className="flex items-center gap-2">
                  <Input
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    onChange={(e) => handleFileUpload(e, 'sale')}
                    disabled={loading}
                  />
                  <Upload className="w-5 h-5 text-muted-foreground" />
                </div>
              </CardContent>
            </Card>
          </div>

          <div className="bg-primary/5 border border-primary/20 p-4 rounded-lg flex items-start gap-3">
            <AlertCircle className="text-primary w-5 h-5 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold">Como funciona o Mapeamento Inteligente?</p>
              <p className="text-muted-foreground">A IA identifica automaticamente as colunas, mesmo que os nomes variem entre as planilhas. Basta garantir que dados essenciais como SKU e Data estejam presentes.</p>
            </div>
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-bold flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-primary" /> Sincronizar Google Sheets
            </h2>
            <p className="text-sm text-muted-foreground">Importe pedidos diretamente de uma planilha Google Sheets compartilhada.</p>
            <GoogleSheetsSync onDataLoaded={handleSheetData} />
          </div>
        </div>
    </div>
  );
}
