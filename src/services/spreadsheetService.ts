import { supabase } from "@/integrations/supabase/client";
import { read, utils as xlsxUtils } from "xlsx";

export async function processSpreadsheet(file: File, type: 'purchase' | 'sale') {
  const buffer = await file.arrayBuffer();
  
  try {
    const workbook = read(buffer, { type: "array" });
    const worksheet = workbook.Sheets[workbook.SheetNames[0]];
    const rows = xlsxUtils.sheet_to_json<Record<string, any>>(worksheet);

    if (rows.length === 0) throw new Error("Planilha vazia.");

    const parseDate = (val: any): string | null => {
      if (!val) return null;
      if (typeof val === "number") return new Date((val - 25569) * 86400000).toISOString().substring(0, 10);
      const s = String(val).trim();
      if (!s) return null;
      if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.substring(0, 10);
      if (/^\d{2}\/\d{2}\/\d{4}/.test(s)) { const [dd, mm, yyyy] = s.split("/"); return `${yyyy}-${mm}-${dd}`; }
      const parsed = new Date(s);
      return isNaN(parsed.getTime()) ? null : parsed.toISOString().substring(0, 10);
    };

    if (type === 'sale') {
      const mapped = rows.map((r) => {
        const parsedDate = parseDate(r["DATA"] || r["data_pedido"] || r["Data"] || r["Data Pedido"]);
        if (!parsedDate) return null;

        const numPedido = String(r["PEDIDO"] || r["numero_pedido"] || r["Pedido"] || r["NF"] || r["Número"] || "");
        const fallbackId = `SHEET-${parsedDate}-${String(r["CLIENTE"] || r["Cliente"] || "").slice(0, 10)}`;

        return {
          numero_pedido: numPedido || fallbackId,
          data_pedido: parsedDate,
          vendedora: String(r["VENDEDORA"] || r["vendedora"] || r["Vendedora"] || r["Representante"] || ""),
          cliente: String(r["CLIENTE"] || r["cliente"] || r["Cliente"] || ""),
          sku: String(r["SKU"] || r["sku"] || r["CDITEM"] || ""),
          descricao: String(r["DESCRICAO"] || r["descricao"] || r["Descrição"] || ""),
          quantidade: Number(r["QTD"] || r["quantidade"] || 1),
          valor_unitario: Number(r["VALOR_UNIT"] || r["valor_unitario"] || 0),
          valor_total: Number(r["VALOR_TOTAL"] || r["valor_total"] || r["Valor Total"] || 0),
          valor_sem_frete: Number(r["VALOR_S_FRETE"] || r["valor_sem_frete"] || r["VALOR_TOTAL"] || r["Valor Total"] || 0),
          status: String(r["STATUS"] || r["status"] || "Faturada"),
          empresa: String(r["EMPRESA"] || r["empresa"] || ""),
          canal: String(r["CANAL"] || r["canal"] || "Google Sheets"),
          forma_pagto: String(r["FORMA_PAGTO"] || r["forma_pagto"] || ""),
          categoria: String(r["CATEGORIA"] || r["categoria"] || "Planilha"),
        };
      }).filter((r): r is NonNullable<typeof r> => !!r);

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("sales_orders").upsert(mapped.slice(i, i + batchSize), { onConflict: "numero_pedido" });
        if (error) throw new Error(error.message);
      }
      return { success: true, count: mapped.length };

    } else {
      // purchase
      const mapped = rows.map((r) => {
        const parsedDate = parseDate(r["DATA"] || r["purchase_date"] || r["Data"]);
        if (!parsedDate) return null;
        
        return {
          sku: String(r["SKU"] || r["sku"] || ""),
          product_name: String(r["PRODUTO"] || r["product_name"] || r["Produto"] || ""),
          supplier: String(r["FORNECEDOR"] || r["supplier"] || r["Fornecedor"] || ""),
          purchase_date: parsedDate,
          quantity_bought: Number(r["QTD"] || r["quantity_bought"] || 0),
          unit_value_usd: Number(r["UNIT_USD"] || r["unit_value_usd"] || 0),
          total_value_usd: Number(r["TOTAL_USD"] || r["total_value_usd"] || 0),
          taxes_usd: Number(r["TAX_USD"] || r["taxes_usd"] || 0),
          exchange_rate_brl: Number(r["CAMBIO"] || r["exchange_rate_brl"] || 5),
          total_value_brl: Number(r["TOTAL_BRL"] || r["total_value_brl"] || 0),
        };
      }).filter((r): r is NonNullable<typeof r> => !!r && !!r.sku);

      const batchSize = 200;
      for (let i = 0; i < mapped.length; i += batchSize) {
        const { error } = await supabase.from("purchases").upsert(mapped.slice(i, i + batchSize), { onConflict: "sku" });
        if (error) throw new Error(error.message);
      }
      return { success: true, count: mapped.length };
    }
  } catch (err: any) {
    throw new Error(`Falha ao processar planilha: ${err.message}`);
  }
}
