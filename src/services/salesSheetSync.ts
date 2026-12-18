import { supabase } from "@/integrations/supabase/client";
import {
  sheetUrlToCsv, fetchSheetData, detectAmbiguousDateFormat, parseSheetDate, dedupeSalesOrderUpserts, ensureUniqueOrderIds, normalizeSheetIdentifier,
} from "@/lib/google-sheets";

const SHEETS_URL_KEY = "relatorios_sheets_url";
const SHEETS_GID_KEY = "relatorios_sheets_gid";

/**
 * Sincroniza a planilha de vendas (Google Sheets) com sales_orders. Independe de qual tela está aberta:
 * é chamada pelo botão "Atualizar Tudo". Lê URL/aba do navegador ou, na falta, de system_settings.
 */
export async function loadSheetOrders(): Promise<{ ok: boolean; mapped: any[]; message: string }> {
  let url = localStorage.getItem(SHEETS_URL_KEY) || "";
  let gid = localStorage.getItem(SHEETS_GID_KEY) || "0";
  if (!url) {
    const { data } = await (supabase as any).from("system_settings").select("key, value").in("key", ["sheets_url", "sheets_gid"]);
    (data || []).forEach((s: any) => {
      if (s.key === "sheets_url" && s.value) { url = s.value; localStorage.setItem(SHEETS_URL_KEY, s.value); }
      if (s.key === "sheets_gid" && s.value) { gid = s.value; localStorage.setItem(SHEETS_GID_KEY, s.value); }
    });
  }
  if (!url) return { ok: false, mapped: [], message: "Planilha de vendas não configurada. Informe o link nas configurações." };
  const csvUrl = sheetUrlToCsv(url, gid);
  if (!csvUrl) return { ok: false, mapped: [], message: "URL da planilha inválida" };

  const rows = await fetchSheetData(csvUrl);
  if (rows.length === 0) return { ok: false, mapped: [], message: "planilha vazia" };

  const fmt = detectAmbiguousDateFormat(rows);
  const raw = rows.map((r) => {
    const parsedDate = parseSheetDate(r.data, fmt);
    if (!parsedDate) return null;
    const fallbackId = `SHEET-${parsedDate}-${(r.cliente || "").slice(0, 20)}-${(r.representante || "").slice(0, 15)}-${(r.empresa || "").slice(0, 10)}`;
    const numeroPedido = normalizeSheetIdentifier(r.nota) || fallbackId;
    return {
      numero_pedido: numeroPedido, data_pedido: parsedDate,
      vendedora: r.representante || "", cliente: r.cliente || "", sku: r.sku || "", descricao: r.descricao || "",
      quantidade: r.quantidade || 1, valor_unitario: r.valorUnitario || r.valorSemFrete || 0,
      valor_total: r.valorSemFrete || 0, valor_sem_frete: r.valorSemFrete || 0,
      status: r.status || "Faturada", empresa: r.empresa || "", canal: r.canal || "",
      cidade: r.cidade || "", estado: r.estado || "", tipo_cliente: r.tipoCliente || "",
      valor_frete: r.valorFrete || 0, icms_uf_destino: r.icmsUfDestino || 0,
      forma_pagto: r.formaPagto || "", categoria: r.categoria || "", matriz_filial: r.matrizFilial || "",
      tipo_frete: r.tipoFrete || "", transportadora: r.transportadora || "",
      requisicao_parceiro: (r.requisicaoParceiro || "").toString().trim().replace(/^"|"$/g, "") || null,
      nome_cliente: (r.nomeCliente || "").toString().trim() || null,
    };
  }).filter((r): r is NonNullable<typeof r> => !!r).filter((r) => r.numero_pedido);

  const unique = ensureUniqueOrderIds(dedupeSalesOrderUpserts(raw));
  const freight = new Map<string, { valor_frete: number; tipo_frete: string }>();
  for (const r of unique) {
    const cur = freight.get(r.numero_pedido);
    if (!cur) freight.set(r.numero_pedido, { valor_frete: r.valor_frete, tipo_frete: r.tipo_frete });
    else {
      if (r.valor_frete > cur.valor_frete) cur.valor_frete = r.valor_frete;
      if (!cur.tipo_frete && r.tipo_frete) cur.tipo_frete = r.tipo_frete;
    }
  }
  const mapped = unique.map((r) => { const a = freight.get(r.numero_pedido); return a ? { ...r, valor_frete: a.valor_frete, tipo_frete: a.tipo_frete } : r; });


  if (mapped.length === 0) return { ok: false, mapped: [], message: "Nenhuma venda válida foi encontrada. Confira as colunas de data, pedido e SKU da planilha." };
  return { ok: true, mapped, message: "ok" };
}

export async function syncSalesSheet(onProgress?: (pct: number) => void): Promise<{ ok: boolean; count: number; message: string }> {
  const loaded = await loadSheetOrders();
  if (!loaded.ok) return { ok: false, count: 0, message: loaded.message };
  const mapped = loaded.mapped;
  const batch = 500;
  const parallel = 3;
  const chunks: any[][] = [];
  for (let i = 0; i < mapped.length; i += batch) chunks.push(mapped.slice(i, i + batch));
  let done = 0;
  for (let i = 0; i < chunks.length; i += parallel) {
    const results = await Promise.all(chunks.slice(i, i + parallel).map((c) => supabase.from("sales_orders").upsert(c, { onConflict: "numero_pedido" })));
    for (const { error } of results) if (error) throw new Error(error.message || "erro ao gravar vendas");
    done = Math.min(chunks.length, i + parallel);
    onProgress?.(Math.min(95, Math.round((done / chunks.length) * 100)));
    await new Promise((r) => setTimeout(r, 0)); // devolve o controle ao navegador (evita travar o celular)
  }
  return { ok: true, count: mapped.length, message: `${mapped.length} registros da planilha` };
}
