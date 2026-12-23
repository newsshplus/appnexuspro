import { notifyDataChanged, quietReload, startLoading, useOnDataChanged } from "@/lib/data-refresh";
import { getGlobalRefreshAt } from "@/lib/persistent-cache";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { SafeDateField } from "@/components/ui/input";
import { sheetUrlToCsv, fetchSheetData, type SalesRow } from "@/lib/google-sheets";
import { AnimatedCard } from "./AnimatedComponents";
import {
  Truck, Plus, TrendingUp, Package, DollarSign,
  AlertTriangle, CheckCircle, Search, FileText, Edit, Save, X,
  BarChart3, Loader2, Filter, Download, History, Clock, CalendarIcon, ArrowUpDown, ArrowUp, ArrowDown,
  Calculator
} from "lucide-react";
import { format } from "date-fns";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import VolumeCalculator from "./VolumeCalculator";
import CarrierTrackingSettings from "./CarrierTrackingSettings";

interface FreightRecord {
  id: string;
  numero_nf: string;
  transportadora: string;
  valor_frete_cliente: number;
  valor_cotacao: number;
  data_emissao: string;
  numero_pedido: string;
  numero_pedido_magento: string;
  peso_embalagem: number;
  empresa: string;
  vendedor: string;
  canal: string;
  created_at: string;
  valor_pago_transportadora: number | null;
  numero_conhecimento: string | null;
  auditado: boolean;
  auditado_por: string | null;
  auditado_em: string | null;
  tipo_frete: string;
}

interface EditLog {
  id: string;
  freight_record_id: string;
  user_email: string;
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  created_at: string;
}

const FIELD_LABELS: Record<string, string> = {
  numero_nf: "Nº NF",
  transportadora: "Transportadora",
  valor_frete_cliente: "Frete Cliente",
  data_emissao: "Data Emissão",
  numero_pedido: "Nº Pedido (ERP)",
  numero_pedido_magento: "Nº Magento",
  peso_embalagem: "Peso Embalagem",
  empresa: "Empresa",
  vendedor: "Vendedor",
  canal: "Canal",
  valor_pago_transportadora: "Valor Pago Transp.",
  numero_conhecimento: "Nº Conhecimento",
  auditado: "Auditado",
  tipo_frete: "Tipo Frete",
  valor_cotacao: "Valor Cotação",
};

const formatCurrency = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const normalizeLookupText = (value?: string | null) =>
  (value || "")
    .trim()
    .replace(/^"|"$/g, "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .toUpperCase();

const normalizeInvoiceNumber = (value?: string | null) => {
  const cleaned = normalizeLookupText(value);
  if (!cleaned) return "";
  const digitsOnly = cleaned.replace(/\D/g, "");
  return digitsOnly ? digitsOnly.replace(/^0+(?=\d)/, "") : cleaned.replace(/\s+/g, "");
};

const normalizeMagentoNumber = (value?: string | null) => {
  const cleaned = (value || "").trim().replace(/^"|"$/g, "");
  return cleaned || "N/A";
};

const hasFilledValue = (value?: string | null) => {
  const cleaned = (value || "").trim();
  return Boolean(cleaned) && cleaned !== "N/A";
};

const preferFilledValue = (current?: string | null, next?: string | null, fallback = "") => {
  const currentValue = (current || "").trim();
  const nextValue = (next || "").trim();

  if (hasFilledValue(nextValue)) return nextValue;
  if (hasFilledValue(currentValue)) return currentValue;
  return nextValue || currentValue || fallback;
};

const buildLookupKey = (nf?: string | null, empresa?: string | null) =>
  `${normalizeInvoiceNumber(nf)}::${normalizeLookupText(empresa)}`;

const mergeSheetRow = (current: SalesRow | undefined, next: SalesRow): SalesRow => {
  if (!current) {
    return {
      ...next,
      transportadora: (next.transportadora || "").trim(),
      requisicaoParceiro: normalizeMagentoNumber(next.requisicaoParceiro),
    };
  }

  return {
    ...current,
    transportadora: preferFilledValue(current.transportadora, next.transportadora, ""),
    requisicaoParceiro: preferFilledValue(
      current.requisicaoParceiro,
      normalizeMagentoNumber(next.requisicaoParceiro),
      "N/A"
    ),
  };
};

const TransportadorasModule = () => {
  const { isAdmin, isFinanceiro, user, loading: authLoading } = useAuth();
  const canEdit = isAdmin || isFinanceiro;
  const [activeTab, setActiveTab] = useState<"registro" | "auditoria" | "relatorio" | "logs" | "calculadora" | "rastreamento">("registro");
  const [records, setRecords] = useState<FreightRecord[]>([]);
  const [editLogs, setEditLogs] = useState<EditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState("");
  const now = new Date();
  const currentYear = String(now.getFullYear());
  const currentMonth = String(now.getMonth() + 1).padStart(2, "0");
  const [filterTransp, setFilterTransp] = useState("all");
  const [filterMonth, setFilterMonth] = useState(currentMonth);
  const [filterYear, setFilterYear] = useState(currentYear);
  const [filterMode, setFilterMode] = useState<"all" | "year" | "month" | "custom">("month");
  const [customDateFrom, setCustomDateFrom] = useState("");
  const [customDateTo, setCustomDateTo] = useState("");
  const [filterTipoFrete, setFilterTipoFrete] = useState("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<Partial<FreightRecord>>({});
  const [editingAudit, setEditingAudit] = useState<string | null>(null);
  const [auditValues, setAuditValues] = useState<{ valor: string; conhecimento: string }>({ valor: "", conhecimento: "" });
  const [catalogTransp, setCatalogTransp] = useState<string[]>([]);
  const [auditSearch, setAuditSearch] = useState("");
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [dialogValorSemFrete, setDialogValorSemFrete] = useState<number | null>(null);
  const [sortColumn, setSortColumn] = useState<string | null>(null);
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("asc");
  const [allYears, setAllYears] = useState<string[]>(() => {
    const years: string[] = [];
    for (let y = 2022; y <= new Date().getFullYear(); y++) years.push(String(y));
    return years.reverse();
  });

  // Load registered transportadoras from catalog
  const loadCatalog = useCallback(async () => {
    const { data } = await supabase.from("transportadoras_catalog" as any).select("nome").order("nome");
    setCatalogTransp((data as any[] || []).map((d: any) => d.nome));
  }, []);

  const loadRecords = useCallback(async (dateFrom?: string, dateTo?: string) => {
    setLoading(startLoading());
    const allData: FreightRecord[] = [];
    let from = 0;
    while (true) {
      let query = supabase
        .from("freight_records")
        .select("*")
        .order("data_emissao", { ascending: false })
        .range(from, from + 999);
      if (dateFrom) query = query.gte("data_emissao", dateFrom);
      if (dateTo) query = query.lte("data_emissao", dateTo);
      const { data, error } = await query;
      if (error) {
        console.error("Freight query error:", error);
        break;
      }
      if (!data || data.length === 0) break;
      allData.push(...(data as FreightRecord[]));
      from += 1000;
      if (data.length < 1000) break;
    }
    setRecords(allData);
    setLoading(false);
    return allData;
  }, []);

  const getDateRange = useCallback(() => {
    if (filterMode === "month" && filterYear !== "all") {
      const m = filterMonth !== "all" ? filterMonth : "01";
      const mEnd = filterMonth !== "all" ? filterMonth : "12";
      const dateFrom = `${filterYear}-${m}-01`;
      const lastDay = new Date(parseInt(filterYear), parseInt(mEnd), 0).getDate();
      const dateTo = `${filterYear}-${mEnd}-${String(lastDay).padStart(2, "0")}`;
      return { dateFrom, dateTo };
    }
    if (filterMode === "year" && filterYear !== "all") {
      return { dateFrom: `${filterYear}-01-01`, dateTo: `${filterYear}-12-31` };
    }
    if (filterMode === "custom") {
      return { dateFrom: customDateFrom || undefined, dateTo: customDateTo || undefined };
    }
    // "all" mode — no date restriction
    return { dateFrom: undefined, dateTo: undefined };
  }, [filterMode, filterYear, filterMonth, customDateFrom, customDateTo]);



  const loadEditLogs = useCallback(async () => {
    const { data } = await supabase
      .from("freight_edit_logs")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(500);
    setEditLogs((data as EditLog[]) || []);
  }, []);

  // Load sheet data for transportadora & magento enrichment
  const loadSheetLookup = useCallback(async (): Promise<Map<string, SalesRow>> => {
    const lookup = new Map<string, SalesRow>();
    try {
      const [{ data: urlSetting }, { data: gidSetting }] = await Promise.all([
        supabase.from("system_settings").select("value").eq("key", "sheets_url").single(),
        supabase.from("system_settings").select("value").eq("key", "sheets_gid").single(),
      ]);
      if (!urlSetting?.value) return lookup;
      const csvUrl = sheetUrlToCsv(urlSetting.value, gidSetting?.value || "0");
      if (!csvUrl) return lookup;
      const rows = await fetchSheetData(csvUrl);

      console.log(`[Transportadoras] Sheet lookup loaded ${rows.length} rows`);
      if (rows.length > 0) {
        const sample = rows[0];
        console.log(`[Transportadoras] Sample row: transportadora="${sample.transportadora}", requisicaoParceiro="${sample.requisicaoParceiro}", nota="${sample.nota}", empresa="${sample.empresa}"`);
      }

      const mergeLookupEntry = (key: string, next: SalesRow) => {
        lookup.set(key, mergeSheetRow(lookup.get(key), next));
      };

      for (const row of rows) {
        const nota = normalizeInvoiceNumber(row.nota);
        if (!nota) continue;

        mergeLookupEntry(buildLookupKey(nota, row.empresa), row);
        mergeLookupEntry(buildLookupKey(nota, ""), row);
      }
    } catch (err: any) {
      console.error("Sheet lookup error:", err);
      toast({ 
        title: "Erro ao ler planilha", 
        description: err?.message || "Verifique se a planilha está compartilhada publicamente.",
        variant: "destructive" 
      });
    }
    return lookup;
  }, []);

  // Auto-sync from sales_orders on load
  const syncFromSales = useCallback(async (existingRecords: FreightRecord[]) => {
    try {
      // Load ALL existing NF keys from DB (not just filtered view) to prevent duplicates
      const allExistingKeys = new Set<string>();
      let keyFrom = 0;
      while (true) {
        const { data: keyData, error: keyErr } = await supabase
          .from("freight_records")
          .select("numero_nf, empresa")
          .range(keyFrom, keyFrom + 4999);
        if (keyErr || !keyData || keyData.length === 0) break;
        for (const r of keyData) allExistingKeys.add(buildLookupKey(r.numero_nf, r.empresa));
        keyFrom += 5000;
        if (keyData.length < 5000) break;
      }
      const existingKeys = allExistingKeys;

      // Fetch all sales orders
      const allSales: any[] = [];
      let from = 0;
      while (true) {
        const { data, error } = await supabase
          .from("sales_orders")
          .select("numero_pedido, cliente, status, vendedora, valor_frete, categoria, estado, empresa, data_pedido, tipo_frete")
          .range(from, from + 999);
        if (error) throw error;
        if (!data || data.length === 0) break;
        allSales.push(...data);
        from += 1000;
        if (data.length < 1000) break;
      }

      // Load sheet data for transportadora & magento
      const sheetLookup = await loadSheetLookup();

      // Build sales lookup by NF+empresa
      const salesByKey = new Map<string, any>();
      for (const s of allSales) {
        if (!s.numero_pedido) continue;
        const key = buildLookupKey(s.numero_pedido, s.empresa);
        if (!salesByKey.has(key)) salesByKey.set(key, s);
      }

      // Helper: try exact key first, then fallback to nota-only key
      const getSheet = (nf: string, empresa: string) =>
        sheetLookup.get(buildLookupKey(nf, empresa)) || sheetLookup.get(buildLookupKey(nf, ""));

      // Update existing records where sales has a different frete value or missing transportadora/magento
      const toUpdate = existingRecords.filter(r => {
        const key = buildLookupKey(r.numero_nf, r.empresa);
        const sale = salesByKey.get(key);
        const sheet = getSheet(r.numero_nf, r.empresa);
        if (!sale && !sheet) {
          const tf = (r.tipo_frete || "").toUpperCase().trim();
          if (tf === "SEM FRETE" && !r.transportadora) return true;
          if (!hasFilledValue(r.numero_pedido_magento)) return true;
          return false;
        }
        if (sale) {
          const salesFrete = Math.round((sale.valor_frete || 0) * 100) / 100;
          const salesTipo = sale.tipo_frete || "";
          if (salesFrete !== r.valor_frete_cliente || (salesTipo && salesTipo !== r.tipo_frete)) return true;
        }
        if (sheet) {
          if (sheet.transportadora && !r.transportadora) return true;
          if (normalizeMagentoNumber(sheet.requisicaoParceiro) !== normalizeMagentoNumber(r.numero_pedido_magento)) return true;
        }
        const tipoCheck = (sale?.tipo_frete || r.tipo_frete || "").toUpperCase().trim();
        if (tipoCheck === "SEM FRETE" && !r.transportadora && !sheet?.transportadora) return true;
        if (!hasFilledValue(r.numero_pedido_magento)) return true;
        return false;
      });

      const syncFailures: string[] = [];
      for (const r of toUpdate) {
        const sale = salesByKey.get(buildLookupKey(r.numero_nf, r.empresa));
        const sheet = getSheet(r.numero_nf, r.empresa);
        const updateData: any = {};
        if (sale) {
          updateData.valor_frete_cliente = Math.round((sale.valor_frete || 0) * 100) / 100;
          updateData.tipo_frete = sale.tipo_frete || r.tipo_frete || "";
        }
        const tipoFreteUpper = (updateData.tipo_frete || r.tipo_frete || "").toUpperCase().trim();
        if (tipoFreteUpper === "SEM FRETE" && !r.transportadora && !sheet?.transportadora) {
          updateData.transportadora = "Cliente Retirou";
          updateData.valor_cotacao = 0;
        } else if (sheet?.transportadora && !r.transportadora) {
          updateData.transportadora = sheet.transportadora;
        }
        const nextMagento = normalizeMagentoNumber(sheet?.requisicaoParceiro || r.numero_pedido_magento);
        if (nextMagento !== normalizeMagentoNumber(r.numero_pedido_magento)) {
          updateData.numero_pedido_magento = nextMagento;
        }
        if (Object.keys(updateData).length > 0) {
          const { error } = await supabase.from("freight_records").update(updateData).eq("id", r.id);
          if (error) syncFailures.push(`NF ${r.numero_nf}: ${error.message}`);
        }
      }

      // Insert new records (deduplicated)
      const seen = new Set<string>();
      const uniqueSales = allSales.filter(s => {
        if (!s.numero_pedido) return false;
        if (s.categoria === "Interna") return false;
        if (s.numero_pedido.startsWith("SHEET-")) return false;
        const key = buildLookupKey(s.numero_pedido, s.empresa);
        if (seen.has(key) || existingKeys.has(key)) return false;
        seen.add(key);
        return true;
      });

      const newRecords = uniqueSales.map(s => {
        const sheet = getSheet(s.numero_pedido, s.empresa || "");
        const tipoFrete = (s.tipo_frete || "").toUpperCase().trim();
        const isSemFrete = tipoFrete === "SEM FRETE";
        const transp = isSemFrete && !sheet?.transportadora ? "Cliente Retirou" : (sheet?.transportadora || "");
        return {
          numero_nf: s.numero_pedido || "",
          transportadora: transp,
          valor_frete_cliente: Math.round((s.valor_frete || 0) * 100) / 100,
          valor_cotacao: isSemFrete && !sheet?.transportadora ? 0 : undefined,
          data_emissao: s.data_pedido || new Date().toISOString().substring(0, 10),
          numero_pedido: "",
          numero_pedido_magento: normalizeMagentoNumber(sheet?.requisicaoParceiro),
          peso_embalagem: 0,
          empresa: s.empresa || "",
          vendedor: s.vendedora || "",
          canal: s.categoria || "",
          tipo_frete: s.tipo_frete || "",
          auditado: false,
        };
      });

      if (newRecords.length > 0 || toUpdate.length > 0) {
        for (let i = 0; i < newRecords.length; i += 50) {
          const batch = newRecords.slice(i, i + 50);
          const { error } = await supabase.from("freight_records").insert(batch);
          if (error) syncFailures.push(`lote ${i / 50 + 1}: ${error.message}`);
        }
        const msgs: string[] = [];
        if (newRecords.length > 0) msgs.push(`${newRecords.length} novos`);
        if (toUpdate.length > 0) msgs.push(`${toUpdate.length} atualizados`);
        if (syncFailures.length > 0) {
          toast({
            title: `${msgs.join(", ")} — ${syncFailures.length} falha(s)`,
            description: syncFailures.slice(0, 3).join(" | ") + (syncFailures.length > 3 ? " | ..." : ""),
            variant: "destructive",
          });
        } else {
          toast({ title: `Registros: ${msgs.join(", ")}` });
        }
        const { dateFrom, dateTo } = getDateRange();
        await loadRecords(dateFrom, dateTo);
      } else if (syncFailures.length > 0) {
        toast({
          title: `${syncFailures.length} registro(s) falharam ao salvar`,
          description: syncFailures.slice(0, 3).join(" | "),
          variant: "destructive",
        });
      }
    } catch (err: any) {
      console.error("Auto-sync error:", err);
    }
  }, [loadRecords, loadSheetLookup]);

  const reloadAllRef = useRef<() => Promise<void>>(async () => {});
  // Initial load after auth is ready — use cache if available
  const initRef = useRef(false);
  const TRANSP_CACHE_KEY = "transp_records_cache_v1";
  const TRANSP_CACHE_TS_KEY = "transp_records_cache_ts_v1";

  // Wrap loadRecords to save cache
  const loadRecordsAndCache = useCallback(async (dateFrom?: string, dateTo?: string) => {
    const loaded = await loadRecords(dateFrom, dateTo);
    try {
      localStorage.setItem(TRANSP_CACHE_KEY, JSON.stringify(loaded));
      localStorage.setItem(TRANSP_CACHE_TS_KEY, String(Date.now()));
    } catch { /* quota exceeded */ }
    return loaded;
  }, [loadRecords]);

  useEffect(() => {
    if (authLoading || initRef.current) return;
    initRef.current = true;

    // Try cache first
    try {
      const cachedRaw = localStorage.getItem(TRANSP_CACHE_KEY);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw) as FreightRecord[];
        setRecords(cached);
        setLoading(false);
        // Still load catalog and edit logs (lightweight)
        void loadCatalog();
        void loadEditLogs();
        // Mostra o que já tinha e, se os dados mudaram desde então (ou passaram 10 min), relê por trás.
        const savedAt = Number(localStorage.getItem(TRANSP_CACHE_TS_KEY) || 0);
        if (savedAt < Math.max(getGlobalRefreshAt(), Date.now() - 10 * 60_000)) quietReload(() => reloadAllRef.current());
        return;
      }
    } catch { /* cache corrupted */ }

    const init = async () => {
      const { dateFrom, dateTo } = getDateRange();
      const loaded = await loadRecordsAndCache(dateFrom, dateTo);
      await loadEditLogs();
      await loadCatalog();
      await syncFromSales(loaded);
    };

    void init();
  }, [authLoading, getDateRange, loadCatalog, loadEditLogs, loadRecordsAndCache, loadRecords, syncFromSales]);

  // Reload when date filters change (skip initial)
  const filterChangeRef = useRef(0);
  useEffect(() => {
    if (authLoading) return;
    filterChangeRef.current++;
    if (filterChangeRef.current <= 1) return;
    const { dateFrom, dateTo } = getDateRange();
    void loadRecords(dateFrom, dateTo);
  }, [authLoading, filterMode, filterYear, filterMonth, customDateFrom, customDateTo, getDateRange, loadRecords]);

  // Dados mudaram em qualquer setor: relê os fretes e aproveita as vendas novas.
  const reloadAll = async () => {
    if (authLoading) return;
    const { dateFrom, dateTo } = getDateRange();
    const loaded = await loadRecordsAndCache(dateFrom, dateTo);
    await loadEditLogs();
    await syncFromSales(loaded);
  };
  reloadAllRef.current = reloadAll;
  useOnDataChanged(reloadAll);

  // Log an edit
  const logEdit = async (freightId: string, fieldName: string, oldVal: string | null, newVal: string | null) => {
    if (oldVal === newVal) return;
    await supabase.from("freight_edit_logs").insert({
      freight_record_id: freightId,
      user_id: user?.id || "",
      user_email: user?.email || "desconhecido",
      field_name: fieldName,
      old_value: oldVal ?? null,
      new_value: newVal ?? null,
    });
  };

  // Manual re-sync button
  const handleResync = async () => {
    setImporting(true);
    await syncFromSales(records);
    setImporting(false);
  };

  // Sync frete values directly from Google Sheets
  const [syncingFrete, setSyncingFrete] = useState(false);
  const handleSyncFreteFromSheet = async () => {
    setSyncingFrete(true);
    try {
      const sheetLookup = await loadSheetLookup();
      if (sheetLookup.size === 0) {
        toast({ title: "Nenhum dado da planilha foi encontrado", variant: "destructive" });
        return;
      }

      let updated = 0;
      const failures: string[] = [];
      for (const r of records) {
        const row =
          sheetLookup.get(buildLookupKey(r.numero_nf, r.empresa)) ||
          sheetLookup.get(buildLookupKey(r.numero_nf, ""));
        if (!row) continue;

        const updateFreight: Record<string, any> = {};
        const updateSales: Record<string, any> = {};

        // Frete value
        const sheetFrete = Math.round((row.valorFrete || 0) * 100) / 100;
        const currentFrete = Math.round(Number(r.valor_frete_cliente || 0) * 100) / 100;
        if (sheetFrete !== currentFrete) {
          updateFreight.valor_frete_cliente = sheetFrete;
          updateSales.valor_frete = sheetFrete;
        }

        // Tipo frete
        if (row.tipoFrete && row.tipoFrete !== r.tipo_frete) {
          updateFreight.tipo_frete = row.tipoFrete;
          updateSales.tipo_frete = row.tipoFrete;
        }

        // Vendedor
        if (row.representante && row.representante !== r.vendedor) {
          updateFreight.vendedor = row.representante;
          updateSales.vendedora = row.representante;
        }

        // Empresa
        if (row.empresa && row.empresa !== r.empresa) {
          updateFreight.empresa = row.empresa;
          updateSales.empresa = row.empresa;
        }

        // Canal
        if (row.canal && row.canal !== r.canal) {
          updateFreight.canal = row.canal;
          updateSales.canal = row.canal;
        }

        // Data emissão
        if (row.data) {
          const parsedDate = parseSheetDate(row.data);
          if (parsedDate && parsedDate !== r.data_emissao) {
            updateFreight.data_emissao = parsedDate;
            updateSales.data_pedido = parsedDate;
          }
        }

        // Valor sem frete
        if (row.valorSemFrete) {
          updateSales.valor_sem_frete = Math.round((row.valorSemFrete || 0) * 100) / 100;
          // Use valorSemFrete as primary value reference
          updateSales.valor_total = Math.round((row.valorSemFrete || 0) * 100) / 100;
        }

        // Transportadora from sheet
        const sheetTransportadora = (row.transportadora || "").trim();
        if (sheetTransportadora && sheetTransportadora !== r.transportadora) {
          updateFreight.transportadora = sheetTransportadora;
        }

        // Requisição Parceiro (Magento order number)
        const sheetMagento = normalizeMagentoNumber(row.requisicaoParceiro);
        if (sheetMagento !== normalizeMagentoNumber(r.numero_pedido_magento)) {
          updateFreight.numero_pedido_magento = sheetMagento;
        }

        // Status
        if (row.status) updateSales.status = row.status;

        // Cliente
        if (row.cliente) updateSales.cliente = row.cliente;

        // Estado
        if (row.estado) updateSales.estado = row.estado;

        // Cidade
        if (row.cidade) updateSales.cidade = row.cidade;

        // Forma pagto
        if (row.formaPagto) updateSales.forma_pagto = row.formaPagto;

        // Categoria
        if (row.categoria) updateSales.categoria = row.categoria;

        // Matriz/Filial
        if (row.matrizFilial) updateSales.matriz_filial = row.matrizFilial;

        try {
          if (Object.keys(updateFreight).length > 0) {
            const { error } = await supabase.from("freight_records").update(updateFreight as any).eq("id", r.id);
            if (error) throw new Error(`freight_records: ${error.message}`);
          }
          if (Object.keys(updateSales).length > 0) {
            const { error } = await supabase.from("sales_orders").update(updateSales as any).eq("numero_pedido", r.numero_nf);
            if (error) throw new Error(`sales_orders: ${error.message}`);
          }
          if (Object.keys(updateFreight).length > 0 || Object.keys(updateSales).length > 0) {
            updated++;
          }
        } catch (rowErr: any) {
          // Um registro problematico nao pode interromper os demais.
          failures.push(`NF ${r.numero_nf}: ${rowErr?.message || String(rowErr)}`);
        }
      }

      if (failures.length > 0) {
        toast({
          title: `${failures.length} registro(s) falharam ao salvar`,
          description: failures.slice(0, 3).join(" | ") + (failures.length > 3 ? " | ..." : ""),
          variant: "destructive",
        });
      }

      if (updated > 0) {
        toast({ title: `${updated} registros atualizados com dados da planilha` });
        notifyDataChanged("sync");
      } else if (failures.length === 0) {
        toast({ title: "Nenhuma diferença encontrada entre planilha e registros atuais" });
      }
    } catch (err: any) {
      console.error("Sync frete error:", err);
      toast({ title: "Erro ao sincronizar", description: err.message, variant: "destructive" });
    } finally {
      setSyncingFrete(false);
    }
  };

  // Parse sheet date (dd/mm/yyyy or yyyy-mm-dd)
  const parseSheetDate = (dateStr: string): string | null => {
    if (!dateStr) return null;
    if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr.substring(0, 10);
    const parts = dateStr.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
    if (parts) return `${parts[3]}-${parts[2].padStart(2, "0")}-${parts[1].padStart(2, "0")}`;
    return null;
  };

  // Start editing a record
  const startEdit = async (r: FreightRecord) => {
    setEditingId(r.id);
    setEditForm({ ...r });
    setDialogValorSemFrete(null);
    setEditDialogOpen(true);
    // Fetch valor_sem_frete from sales_orders
    const { data } = await supabase
      .from("sales_orders")
      .select("valor_sem_frete")
      .eq("numero_pedido", r.numero_nf)
      .eq("empresa", r.empresa || "")
      .limit(1)
      .maybeSingle();
    if (data?.valor_sem_frete != null) {
      setDialogValorSemFrete(Number(data.valor_sem_frete));
    }
  };

  // Save record edit with logging
  const saveEdit = async () => {
    if (!editingId || !editForm) return;
    const original = records.find(r => r.id === editingId);
    if (!original) return;

    const updates: Partial<FreightRecord> = {};
    
    // Determine which fields this user role can edit
    let fieldsToCheck: (keyof FreightRecord)[];
    if (isAdmin) {
      fieldsToCheck = [
        "numero_nf", "transportadora", "valor_frete_cliente", "valor_cotacao", "data_emissao",
        "numero_pedido", "numero_pedido_magento", "peso_embalagem",
        "empresa", "vendedor", "canal", "tipo_frete", "valor_pago_transportadora", "numero_conhecimento",
      ];
    } else if (isFinanceiro) {
      fieldsToCheck = ["numero_pedido", "valor_cotacao", "numero_conhecimento", "valor_pago_transportadora"];
    } else {
      fieldsToCheck = ["numero_pedido", "valor_cotacao"];
    }

    for (const field of fieldsToCheck) {
      const oldVal = original[field];
      const newVal = editForm[field];
      if (String(oldVal ?? "") !== String(newVal ?? "")) {
        (updates as any)[field] = newVal;
      }
    }

    if (Object.keys(updates).length === 0) {
      setEditingId(null);
      return;
    }

    const updatePayload = { ...updates, updated_at: new Date().toISOString() };

    const { error } = await supabase.from("freight_records").update(updatePayload as any).eq("id", editingId);
    if (error) {
      toast({ title: "Erro ao salvar edição", description: error.message, variant: "destructive" });
      return;
    }

    // Log each changed field
    for (const field of Object.keys(updates)) {
      if (field === "updated_at") continue;
      await logEdit(editingId, field, String(original[field as keyof FreightRecord] ?? ""), String(updates[field as keyof typeof updates] ?? ""));
    }

    toast({ title: "Registro atualizado" });
    notifyDataChanged();
    setEditingId(null);
    setEditDialogOpen(false);
    const { dateFrom, dateTo } = getDateRange();
    loadRecords(dateFrom, dateTo);
    loadEditLogs();
  };

  // Audit save with logging
  const handleAuditSave = async (id: string) => {
    const original = records.find(r => r.id === id);
    if (!original) return;

    const newValor = parseFloat(auditValues.valor) || 0;
    const newConhecimento = auditValues.conhecimento || null;

    const { error } = await supabase.from("freight_records").update({
      valor_pago_transportadora: newValor,
      numero_conhecimento: newConhecimento,
      auditado: true,
      auditado_em: new Date().toISOString(),
      auditado_por: user?.id || null,
    }).eq("id", id);

    if (error) {
      toast({ title: "Erro ao auditar", description: error.message, variant: "destructive" });
      return;
    }

    await logEdit(id, "valor_pago_transportadora", String(original.valor_pago_transportadora ?? ""), String(newValor));
    await logEdit(id, "numero_conhecimento", original.numero_conhecimento ?? "", newConhecimento ?? "");
    await logEdit(id, "auditado", "false", "true");

    toast({ title: "Auditoria salva" });
    setEditingAudit(null);
    const { dateFrom, dateTo } = getDateRange();
    loadRecords(dateFrom, dateTo);
    loadEditLogs();
  };

  const transportadoras = useMemo(() => [...new Set(records.map(r => r.transportadora).filter(Boolean))].sort(), [records]);

  // Use allYears for filter (independent of loaded records)
  const availableYears = allYears;

  const availableMonths = ["01","02","03","04","05","06","07","08","09","10","11","12"];

  const monthNames: Record<string, string> = {
    "01": "Janeiro", "02": "Fevereiro", "03": "Março", "04": "Abril",
    "05": "Maio", "06": "Junho", "07": "Julho", "08": "Agosto",
    "09": "Setembro", "10": "Outubro", "11": "Novembro", "12": "Dezembro",
  };

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortDirection(prev => prev === "asc" ? "desc" : "asc");
    } else {
      setSortColumn(col);
      setSortDirection("asc");
    }
  };

  const SortIcon = ({ col }: { col: string }) => {
    if (sortColumn !== col) return <ArrowUpDown className="w-3 h-3 ml-1 inline opacity-40" />;
    return sortDirection === "asc" ? <ArrowUp className="w-3 h-3 ml-1 inline text-primary" /> : <ArrowDown className="w-3 h-3 ml-1 inline text-primary" />;
  };

  const filtered = useMemo(() => {
    // Deduplicate by NF + empresa (keep most recent)
    const deduped = new Map<string, FreightRecord>();
    for (const r of records) {
      const key = `${r.numero_nf}::${r.empresa}`;
      const existing = deduped.get(key);
      if (!existing || r.created_at > existing.created_at) {
        deduped.set(key, r);
      }
    }
    let list = Array.from(deduped.values()).filter(r => r.canal !== "Interna" && !r.numero_nf.startsWith("SHEET-"));
    if (filterTransp !== "all") list = list.filter(r => r.transportadora === filterTransp);
    if (filterTipoFrete !== "all") list = list.filter(r => (r.tipo_frete || "").toUpperCase() === filterTipoFrete);
    if (search) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        r.numero_nf.toLowerCase().includes(q) ||
        r.transportadora.toLowerCase().includes(q) ||
        r.numero_pedido.toLowerCase().includes(q) ||
        r.vendedor.toLowerCase().includes(q)
      );
    }
    // Sort
    if (sortColumn) {
      list.sort((a, b) => {
        let valA: any, valB: any;
        switch (sortColumn) {
          case "numero_nf": valA = a.numero_nf; valB = b.numero_nf; break;
          case "data_emissao": valA = a.data_emissao; valB = b.data_emissao; break;
          case "vendedor": valA = a.vendedor; valB = b.vendedor; break;
          case "transportadora": valA = a.transportadora; valB = b.transportadora; break;
          case "valor_frete_cliente": valA = a.valor_frete_cliente; valB = b.valor_frete_cliente; break;
          case "empresa": valA = a.empresa; valB = b.empresa; break;
          default: return 0;
        }
        if (typeof valA === "number" && typeof valB === "number") {
          return sortDirection === "asc" ? valA - valB : valB - valA;
        }
        const strA = String(valA || "").toLowerCase();
        const strB = String(valB || "").toLowerCase();
        return sortDirection === "asc" ? strA.localeCompare(strB) : strB.localeCompare(strA);
      });
    }
    return list;
  }, [records, filterTransp, filterTipoFrete, search, sortColumn, sortDirection]);

  const pendingAudit = filtered.filter(r => !r.auditado);
  const auditedRecords = filtered.filter(r => r.auditado);

  const reportData = useMemo(() => {
    const src = filtered;
    const totalFreteCliente = src.reduce((s, r) => s + (r.valor_frete_cliente || 0), 0);
    const totalPagoTransp = src.reduce((s, r) => s + (r.valor_pago_transportadora || 0), 0);
    const lucroFrete = totalFreteCliente - totalPagoTransp;

    const byTransp = src.reduce((acc, r) => {
      const k = r.transportadora || "N/A";
      if (!acc[k]) acc[k] = { pedidos: 0, freteCliente: 0, pagoTransp: 0 };
      acc[k].pedidos++;
      acc[k].freteCliente += r.valor_frete_cliente || 0;
      acc[k].pagoTransp += r.valor_pago_transportadora || 0;
      return acc;
    }, {} as Record<string, { pedidos: number; freteCliente: number; pagoTransp: number }>);

    const byVendedor = src.reduce((acc, r) => {
      const k = r.vendedor || "N/A";
      acc[k] = (acc[k] || 0) + 1;
      return acc;
    }, {} as Record<string, number>);

    const auditados = src.filter(r => r.auditado).length;
    const pendentes = src.filter(r => !r.auditado).length;

    return {
      totalFreteCliente, totalPagoTransp, lucroFrete, totalPedidos: src.length,
      auditados, pendentes,
      byTransp: Object.entries(byTransp).sort((a, b) => b[1].pedidos - a[1].pedidos),
      byVendedor: Object.entries(byVendedor).sort((a, b) => b[1] - a[1]),
    };
  }, [filtered]);

  const selectClass = "px-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground focus:ring-1 focus:ring-primary focus:outline-none";

  const renderDateFilters = () => (
    <div className="flex flex-wrap items-center gap-2">
      <select value={filterMode} onChange={e => { setFilterMode(e.target.value as any); setFilterYear("all"); setFilterMonth("all"); setCustomDateFrom(""); setCustomDateTo(""); }}
        className={selectClass}>
        <option value="all">Todo Período</option>
        <option value="year">Por Ano</option>
        <option value="month">Por Mês</option>
        <option value="custom">Personalizado</option>
      </select>
      {(filterMode === "year" || filterMode === "month") && (
        <select value={filterYear} onChange={e => { setFilterYear(e.target.value); setFilterMonth("all"); }} className={selectClass}>
          <option value="all">Todos os Anos</option>
          {availableYears.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      )}
      {filterMode === "month" && (
        <select value={filterMonth} onChange={e => setFilterMonth(e.target.value)} className={selectClass}>
          <option value="all">Todos os Meses</option>
          {availableMonths.map(m => <option key={m} value={m}>{monthNames[m] || m}</option>)}
        </select>
      )}
      {filterMode === "custom" && (
        <>
          <div className="flex items-center gap-1">
            <label className="text-[10px] font-mono text-muted-foreground">De:</label>
            <SafeDateField value={customDateFrom} onChange={e => setCustomDateFrom(e.target.value)}
              className={selectClass + " w-36"} />
          </div>
          <div className="flex items-center gap-1">
            <label className="text-[10px] font-mono text-muted-foreground">Até:</label>
            <SafeDateField value={customDateTo} onChange={e => setCustomDateTo(e.target.value)}
              className={selectClass + " w-36"} />
          </div>
        </>
      )}
      <select value={filterTransp} onChange={e => setFilterTransp(e.target.value)} className={selectClass}>
        <option value="all">Todas Transp.</option>
        {transportadoras.map(t => <option key={t} value={t}>{t}</option>)}
      </select>
      <select value={filterTipoFrete} onChange={e => setFilterTipoFrete(e.target.value)} className={selectClass}>
        <option value="all">FOB/CIF</option>
        <option value="FOB">FOB</option>
        <option value="CIF">CIF</option>
      </select>
    </div>
  );

  const tabs = [
    { key: "registro" as const, label: "Registros", icon: Package },
    { key: "auditoria" as const, label: `Auditoria (${pendingAudit.length})`, icon: AlertTriangle },
    { key: "relatorio" as const, label: "Relatório", icon: BarChart3 },
    { key: "logs" as const, label: "Histórico Edições", icon: History },
    { key: "calculadora" as const, label: "Calculadora Magento", icon: Calculator },
    ...(isAdmin ? [{ key: "rastreamento" as const, label: "Rastreamento", icon: Truck }] : []),
  ];

  const inputClass = "w-full px-3 py-2.5 bg-secondary border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary font-mono";
  const labelClass = "text-xs font-mono text-muted-foreground mb-1 block uppercase tracking-wider";

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map(({ key, label, icon: Icon }) => (
          <button
            key={key}
            aria-current={activeTab === key ? "page" : undefined}
            onClick={() => setActiveTab(key)}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-mono transition-colors ${
              activeTab === key
                ? "bg-primary/20 text-primary border border-primary/30"
                : "bg-secondary text-muted-foreground hover:text-foreground border border-transparent"
            }`}
          >
            <Icon className="w-4 h-4" />
            {label}
          </button>
        ))}
      </div>

      {/* Shared date/transport filters */}
      {activeTab !== "calculadora" && activeTab !== "rastreamento" && (
        <>
          <div className="flex flex-wrap items-center gap-3 p-4 rounded-lg border border-border bg-card">
            <CalendarIcon className="w-4 h-4 text-primary" />
            <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider mr-1">Filtros:</span>
            {renderDateFilters()}
          </div>

          {/* CIF/FOB Legend */}
          <div className="flex flex-wrap gap-4 px-4 py-2 rounded-lg border border-border/50 bg-card/50">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-primary/10 text-primary">CIF</span>
              <span className="text-[11px] font-mono text-muted-foreground">Cost, Insurance and Freight — Frete pago pelo <strong className="text-foreground">vendedor</strong> (incluso no preço)</span>
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-muted text-muted-foreground">FOB</span>
              <span className="text-[11px] font-mono text-muted-foreground">Free On Board — Frete pago pelo <strong className="text-foreground">comprador</strong> (cobrado separado)</span>
            </div>
          </div>
        </>
      )}

      <AnimatePresence mode="wait">
        {/* === REGISTRO TAB === */}
        {activeTab === "registro" && (
          <motion.div key="registro" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            {/* KPIs */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
              {[
                { label: "Total Registros", value: filtered.length.toString(), icon: FileText, color: "text-primary" },
                { label: "Auditados", value: auditedRecords.length.toString(), icon: CheckCircle, color: "text-accent" },
                { label: "Pendentes", value: pendingAudit.length.toString(), icon: AlertTriangle, color: "text-destructive" },
                { label: "Transportadoras", value: [...new Set(filtered.map(r => r.transportadora).filter(Boolean))].length.toString(), icon: Truck, color: "text-primary" },
              ].map((kpi) => (
                <AnimatedCard key={kpi.label} delay={0.05} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex items-center gap-2 mb-2">
                    <kpi.icon className={`w-4 h-4 ${kpi.color}`} />
                    <span className="text-[10px] font-mono text-muted-foreground uppercase">{kpi.label}</span>
                  </div>
                  <p className={`text-xl font-mono font-bold ${kpi.color}`}>{kpi.value}</p>
                </AnimatedCard>
              ))}
            </div>

            <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Registros de Frete</h3>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input type="text" placeholder="Buscar..." value={search} onChange={e => setSearch(e.target.value)}
                      className="pl-9 pr-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground w-44 focus:ring-1 focus:ring-primary focus:outline-none" />
                  </div>
                  {canEdit && (
                    <button onClick={handleResync} disabled={importing}
                      className="flex items-center gap-1 px-4 py-2 rounded-md bg-accent text-accent-foreground text-sm font-mono hover:bg-accent/90 disabled:opacity-50">
                      {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                      Resincronizar
                    </button>
                  )}
                  {canEdit && (
                    <button onClick={handleSyncFreteFromSheet} disabled={syncingFrete}
                      className="flex items-center gap-1 px-4 py-2 rounded-md bg-primary text-primary-foreground text-sm font-mono hover:bg-primary/90 disabled:opacity-50">
                      {syncingFrete ? <Loader2 className="w-4 h-4 animate-spin" /> : <DollarSign className="w-4 h-4" />}
                      Corrigir Frete via Sheets
                    </button>
                  )}
                </div>
              </div>

              {/* Records table */}
              {loading ? (
                <div className="flex items-center justify-center py-16"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
              ) : filtered.length === 0 ? (
                <div className="text-center py-16">
                  <Truck className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground font-mono">Nenhum registro encontrado</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm min-w-[1000px]">
                     <thead>
                      <tr className="border-b border-border">
                        <th onClick={() => handleSort("numero_nf")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">NF<SortIcon col="numero_nf" /></th>
                        <th onClick={() => handleSort("transportadora")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">Transportadora<SortIcon col="transportadora" /></th>
                        <th onClick={() => handleSort("valor_frete_cliente")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">Frete Cliente<SortIcon col="valor_frete_cliente" /></th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Cotação</th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Tipo Frete</th>
                        <th onClick={() => handleSort("data_emissao")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">Data<SortIcon col="data_emissao" /></th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Pedido</th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Magento</th>
                        <th onClick={() => handleSort("empresa")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">Empresa<SortIcon col="empresa" /></th>
                        <th onClick={() => handleSort("vendedor")} className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground cursor-pointer hover:text-foreground select-none">Vendedor<SortIcon col="vendedor" /></th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Status</th>
                        <th className="text-left py-2 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(r => (
                          <tr key={r.id} className="border-b border-border/50 hover:bg-secondary/50 transition-colors cursor-pointer" onClick={() => startEdit(r)}>
                            <td className="py-2.5 px-2 text-xs font-mono font-medium text-foreground">{r.numero_nf}</td>
                            <td className="py-2.5 px-2 text-xs text-muted-foreground">{r.transportadora || <span className="text-destructive italic">Preencher</span>}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-primary font-bold">{formatCurrency(r.valor_frete_cliente)}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-accent font-bold">{r.valor_cotacao ? formatCurrency(r.valor_cotacao) : <span className="text-destructive italic">Preencher</span>}</td>
                            <td className="py-2.5 px-2">
                              {r.tipo_frete ? (
                                <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${r.tipo_frete.toUpperCase() === "CIF" ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}
                                  title={r.tipo_frete.toUpperCase() === "CIF" ? "CIF: Frete pago pelo vendedor (incluso no preço)" : "FOB: Frete pago pelo comprador"}>
                                  {r.tipo_frete.toUpperCase()}
                                </span>
                              ) : <span className="text-xs text-muted-foreground">—</span>}
                            </td>
                            <td className="py-2.5 px-2 text-xs font-mono text-muted-foreground">{new Date(r.data_emissao + "T12:00:00").toLocaleDateString("pt-BR")}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-foreground">{r.numero_pedido || <span className="text-destructive italic">Preencher</span>}</td>
                            <td className="py-2.5 px-2 text-xs font-mono text-muted-foreground">{r.numero_pedido_magento || <span className="text-muted-foreground italic">N/A</span>}</td>
                            <td className="py-2.5 px-2 text-xs text-muted-foreground">{r.empresa || "—"}</td>
                            <td className="py-2.5 px-2 text-xs text-muted-foreground">{r.vendedor || "—"}</td>
                            <td className="py-2.5 px-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-mono ${r.auditado ? "bg-accent/10 text-accent" : "bg-destructive/10 text-destructive"}`}>
                                {r.auditado ? "Auditado" : "Pendente"}
                              </span>
                            </td>
                            <td className="py-2.5 px-2">
                              <Edit className="w-3.5 h-3.5 text-muted-foreground" />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  {filtered.length > 100 && <p className="text-xs text-muted-foreground font-mono text-center py-3">Exibindo 100 de {filtered.length}</p>}
                </div>
              )}
            </AnimatedCard>
          </motion.div>
        )}

        {/* === AUDITORIA TAB === */}
        {activeTab === "auditoria" && (
          <motion.div key="auditoria" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-4 mb-6">
              <AnimatedCard delay={0.05} className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center gap-2 mb-2"><AlertTriangle className="w-4 h-4 text-destructive" /><span className="text-[10px] font-mono text-muted-foreground uppercase">Pendentes</span></div>
                <p className="text-xl font-mono font-bold text-destructive">{pendingAudit.length}</p>
              </AnimatedCard>
              <AnimatedCard delay={0.08} className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center gap-2 mb-2"><CheckCircle className="w-4 h-4 text-accent" /><span className="text-[10px] font-mono text-muted-foreground uppercase">Auditados</span></div>
                <p className="text-xl font-mono font-bold text-accent">{auditedRecords.length}</p>
              </AnimatedCard>
              <AnimatedCard delay={0.11} className="rounded-lg border border-border bg-card p-4">
                <div className="flex items-center gap-2 mb-2"><DollarSign className="w-4 h-4 text-primary" /><span className="text-[10px] font-mono text-muted-foreground uppercase">Frete Pendente</span></div>
                <p className="text-xl font-mono font-bold text-primary">{formatCurrency(pendingAudit.reduce((s, r) => s + r.valor_frete_cliente, 0))}</p>
              </AnimatedCard>
            </div>

            <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-md bg-destructive/10"><AlertTriangle className="w-5 h-5 text-destructive" /></div>
                  <div>
                    <h3 className="text-sm font-mono font-bold text-foreground">Auditoria de Fretes</h3>
                    <p className="text-xs text-muted-foreground">Preencha o valor pago à transportadora e o nº do conhecimento</p>
                  </div>
                </div>
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input type="text" placeholder="Buscar NF, Pedido, Magento..." value={auditSearch} onChange={e => setAuditSearch(e.target.value)}
                    className="pl-9 pr-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground w-56 focus:ring-1 focus:ring-primary focus:outline-none" />
                </div>
              </div>

              {!canEdit && (
                <div className="mb-4 p-3 rounded-md bg-destructive/10 border border-destructive/20 text-sm font-mono text-destructive">
                  ⚠️ Apenas financeiro ou admin podem auditar.
                </div>
              )}

              {(() => {
                const auditFiltered = auditSearch
                  ? pendingAudit.filter(r => {
                      const q = auditSearch.toLowerCase();
                      return r.numero_nf.toLowerCase().includes(q) ||
                        r.numero_pedido.toLowerCase().includes(q) ||
                        (r.numero_pedido_magento || "").toLowerCase().includes(q) ||
                        r.vendedor.toLowerCase().includes(q);
                    })
                  : pendingAudit;

                return auditFiltered.length === 0 ? (
                <div className="text-center py-12">
                  <CheckCircle className="w-10 h-10 text-accent mx-auto mb-3" />
                  <p className="text-sm font-mono text-muted-foreground">{auditSearch ? "Nenhum resultado encontrado" : "Todos auditados! 🎉"}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {auditFiltered.map(r => (
                    <div key={r.id} className="p-4 rounded-md border border-destructive/20 bg-destructive/5">
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div>
                          <span className="font-mono text-sm text-foreground font-medium">{r.numero_nf}</span>
                          <span className="text-xs text-muted-foreground ml-2">— {r.transportadora || "Sem transp."}</span>
                          <span className="text-xs text-muted-foreground ml-2">• Pedido: {r.numero_pedido}</span>
                          {r.numero_pedido_magento && <span className="text-xs text-muted-foreground ml-2">• Magento: {r.numero_pedido_magento}</span>}
                        </div>
                        <span className="text-xs font-mono text-muted-foreground">{new Date(r.data_emissao + "T12:00:00").toLocaleDateString("pt-BR")}</span>
                      </div>
                      <div className="flex flex-wrap gap-4 text-xs font-mono mb-3">
                        <span className="text-muted-foreground">Frete Cliente: <span className="text-primary font-bold">{formatCurrency(r.valor_frete_cliente)}</span></span>
                        <span className="text-muted-foreground">Vendedor: <span className="text-foreground">{r.vendedor || "—"}</span></span>
                        <span className="text-muted-foreground">Empresa: <span className="text-foreground">{r.empresa}</span></span>
                        <span className="text-muted-foreground">Canal: <span className="text-foreground">{r.canal || "—"}</span></span>
                      </div>

                      {canEdit && editingAudit === r.id ? (
                        <div className="flex flex-wrap items-end gap-3 pt-2 border-t border-border/30">
                          <div className="flex-1 min-w-[180px]">
                            <label className={labelClass}>Valor Pago à Transportadora</label>
                            <input type="number" step="0.01" value={auditValues.valor} onChange={e => setAuditValues({ ...auditValues, valor: e.target.value })}
                              placeholder="0.00" className={inputClass} />
                          </div>
                          <div className="flex-1 min-w-[180px]">
                            <label className={labelClass}>Nº Conhecimento Transporte</label>
                            <input type="text" value={auditValues.conhecimento} onChange={e => setAuditValues({ ...auditValues, conhecimento: e.target.value })}
                              placeholder="CT-e 12345" className={inputClass} />
                          </div>
                          <div className="flex gap-2">
                            <button onClick={() => handleAuditSave(r.id)} className="flex items-center gap-1 px-4 py-2.5 rounded-md bg-accent text-accent-foreground text-sm font-mono hover:bg-accent/90">
                              <Save className="w-4 h-4" /> Salvar
                            </button>
                            <button onClick={() => setEditingAudit(null)} className="px-3 py-2.5 rounded-md bg-secondary text-foreground text-sm font-mono border border-border">
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ) : canEdit ? (
                        <button onClick={() => { setEditingAudit(r.id); setAuditValues({ valor: "", conhecimento: "" }); }}
                          className="flex items-center gap-1 text-xs font-mono text-primary hover:text-primary/80 mt-1">
                          <Edit className="w-3.5 h-3.5" /> Auditar
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              );
              })()}
            </AnimatedCard>
          </motion.div>
        )}

        {/* === RELATÓRIO TAB === */}
        {activeTab === "relatorio" && (
          <motion.div key="relatorio" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-6">
              {[
                { label: "Frete Cliente", value: formatCurrency(reportData.totalFreteCliente), color: "text-primary" },
                { label: "Pago Transp.", value: formatCurrency(reportData.totalPagoTransp), color: "text-destructive" },
                { label: reportData.lucroFrete >= 0 ? "Lucro" : "Prejuízo", value: formatCurrency(Math.abs(reportData.lucroFrete)), color: reportData.lucroFrete >= 0 ? "text-accent" : "text-destructive" },
                { label: "Total Pedidos", value: reportData.totalPedidos.toString(), color: "text-foreground" },
                { label: "Auditados", value: reportData.auditados.toString(), color: "text-accent" },
                { label: "Pendentes", value: reportData.pendentes.toString(), color: "text-destructive" },
              ].map(kpi => (
                <AnimatedCard key={kpi.label} delay={0.05} className="rounded-lg border border-border bg-card p-4">
                  <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">{kpi.label}</p>
                  <p className={`text-lg font-mono font-bold ${kpi.color} break-all`}>{kpi.value}</p>
                </AnimatedCard>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-5">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <Truck className="w-4 h-4 text-primary" /> Por Transportadora
                </h3>
                {reportData.byTransp.length === 0 ? (
                  <p className="text-sm text-muted-foreground font-mono text-center py-8">Sem dados</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border">
                          <th className="text-left py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Transportadora</th>
                          <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Ped.</th>
                          <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Frete</th>
                          <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Pago</th>
                          <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">L/P</th>
                        </tr>
                      </thead>
                      <tbody>
                        {reportData.byTransp.map(([name, data]) => {
                          const diff = data.freteCliente - data.pagoTransp;
                          return (
                            <tr key={name} className="border-b border-border/50 hover:bg-secondary/30">
                              <td className="py-2.5 px-2 text-xs font-mono text-foreground font-medium">{name}</td>
                              <td className="py-2.5 px-2 text-xs font-mono text-foreground text-right">{data.pedidos}</td>
                              <td className="py-2.5 px-2 text-xs font-mono text-primary text-right">{formatCurrency(data.freteCliente)}</td>
                              <td className="py-2.5 px-2 text-xs font-mono text-destructive text-right">{formatCurrency(data.pagoTransp)}</td>
                              <td className={`py-2.5 px-2 text-xs font-mono font-bold text-right ${diff >= 0 ? "text-accent" : "text-destructive"}`}>
                                {diff >= 0 ? "+" : ""}{formatCurrency(diff)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </AnimatedCard>

              <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-5">
                <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-accent" /> Pedidos por Vendedor
                </h3>
                {reportData.byVendedor.length === 0 ? (
                  <p className="text-sm text-muted-foreground font-mono text-center py-8">Sem dados</p>
                ) : (
                  <div className="space-y-2">
                    {reportData.byVendedor.map(([name, count]) => {
                      const maxCount = reportData.byVendedor[0]?.[1] || 1;
                      const pct = Math.round((count / maxCount) * 100);
                      return (
                        <div key={name}>
                          <div className="flex justify-between text-xs font-mono mb-1">
                            <span className="text-foreground truncate max-w-[200px]">{name}</span>
                            <span className="text-primary font-bold">{count}</span>
                          </div>
                          <div className="h-2 rounded-full bg-secondary overflow-hidden">
                            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </AnimatedCard>
            </div>

            {/* Audit progress */}
            <AnimatedCard delay={0.2} hover={false} className="rounded-lg border border-border bg-card p-5 mt-6">
              <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                <Filter className="w-4 h-4 text-primary" /> Status de Preenchimento
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <p className="text-sm font-mono text-muted-foreground mb-2">Progresso da Auditoria</p>
                  <div className="h-4 rounded-full bg-muted overflow-hidden mb-2">
                    <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${filtered.length > 0 ? (reportData.auditados / filtered.length) * 100 : 0}%` }} />
                  </div>
                  <p className="text-xs font-mono text-muted-foreground">
                    {reportData.auditados} de {filtered.length} ({filtered.length > 0 ? Math.round((reportData.auditados / filtered.length) * 100) : 0}%)
                  </p>
                </div>
                <div>
                  <p className="text-sm font-mono text-muted-foreground mb-2">Dados faltantes</p>
                  <div className="space-y-1.5">
                    {[
                      { label: "Sem transportadora", count: filtered.filter(r => !r.transportadora).length },
                      { label: "Sem vendedor", count: filtered.filter(r => !r.vendedor).length },
                      { label: "Sem canal", count: filtered.filter(r => !r.canal).length },
                      { label: "Sem peso", count: filtered.filter(r => !r.peso_embalagem).length },
                    ].map(item => (
                      <div key={item.label} className="flex justify-between text-xs font-mono">
                        <span className="text-muted-foreground">{item.label}</span>
                        <span className={item.count > 0 ? "text-destructive font-bold" : "text-accent"}>{item.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </AnimatedCard>
          </motion.div>
        )}

        {/* === LOGS TAB === */}
        {activeTab === "logs" && (
          <motion.div key="logs" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3 mb-5">
                <div className="p-2 rounded-md bg-primary/10"><History className="w-5 h-5 text-primary" /></div>
                <div>
                  <h3 className="text-sm font-mono font-bold text-foreground">Histórico de Edições</h3>
                  <p className="text-xs text-muted-foreground">Registro completo de todas as alterações feitas nos registros de frete</p>
                </div>
              </div>

              {editLogs.length === 0 ? (
                <div className="text-center py-12">
                  <Clock className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
                  <p className="text-sm font-mono text-muted-foreground">Nenhuma edição registrada ainda</p>
                </div>
              ) : (
                <div className="space-y-2 max-h-[600px] overflow-y-auto">
                  {editLogs.map(log => (
                    <div key={log.id} className="p-3 rounded-md border border-border/50 bg-secondary/30 flex flex-wrap items-start gap-3">
                      <div className="p-1.5 rounded bg-primary/10">
                        <Edit className="w-3.5 h-3.5 text-primary" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1">
                          <span className="text-xs font-mono font-bold text-foreground">{log.user_email}</span>
                          <span className="text-[10px] font-mono text-muted-foreground">
                            {new Date(log.created_at).toLocaleString("pt-BR")}
                          </span>
                        </div>
                        <p className="text-xs font-mono text-muted-foreground">
                          Campo: <span className="text-foreground font-medium">{FIELD_LABELS[log.field_name] || log.field_name}</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-2 mt-1 text-xs font-mono">
                          <span className="px-2 py-0.5 rounded bg-destructive/10 text-destructive line-through">{log.old_value || "vazio"}</span>
                          <span className="text-muted-foreground">→</span>
                          <span className="px-2 py-0.5 rounded bg-accent/10 text-accent">{log.new_value || "vazio"}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AnimatedCard>
          </motion.div>
        )}
        
        {activeTab === "rastreamento" && isAdmin && (
          <motion.div key="rastreamento" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <CarrierTrackingSettings />
          </motion.div>
        )}

        {/* === CALCULADORA TAB === */}
        {activeTab === "calculadora" && (
          <motion.div key="calculadora" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
            <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
              <VolumeCalculator />
            </AnimatedCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Edit Dialog */}
      <Dialog open={editDialogOpen} onOpenChange={(open) => { setEditDialogOpen(open); if (!open) setEditingId(null); }}>
        <DialogContent className="max-w-2xl max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono text-sm flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              Detalhes do Pedido — NF {editForm.numero_nf}
            </DialogTitle>
          </DialogHeader>

          {/* Read-only summary of all fields */}
          <div className="rounded-lg border border-border bg-secondary/30 p-4 mb-2">
            <h4 className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-3">Informações Completas</h4>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-6 gap-y-3">
              {[
                { label: "Nº NF", value: editForm.numero_nf },
                { label: "Nº Pedido (ERP)", value: editForm.numero_pedido || "—" },
                { label: "Nº Magento", value: editForm.numero_pedido_magento || "N/A" },
                { label: "Transportadora", value: editForm.transportadora || "—" },
                { label: "Tipo Frete", value: editForm.tipo_frete ? editForm.tipo_frete.toUpperCase() : "—" },
                { label: "Data Emissão", value: editForm.data_emissao ? new Date(editForm.data_emissao + "T12:00:00").toLocaleDateString("pt-BR") : "—" },
                { label: "Empresa", value: editForm.empresa || "—" },
                { label: "Vendedor", value: editForm.vendedor || "—" },
                { label: "Canal", value: editForm.canal || "—" },
                { label: "Frete Cliente", value: formatCurrency(editForm.valor_frete_cliente || 0) },
                { label: "Valor S/Frete", value: dialogValorSemFrete != null ? formatCurrency(dialogValorSemFrete) : "—" },
                { label: "Valor Cotação", value: editForm.valor_cotacao ? formatCurrency(editForm.valor_cotacao) : "—" },
                { label: "Valor Pago Transp.", value: editForm.valor_pago_transportadora != null ? formatCurrency(editForm.valor_pago_transportadora) : "—" },
                { label: "Nº Conhecimento", value: editForm.numero_conhecimento || "—" },
                { label: "Peso Embalagem", value: editForm.peso_embalagem ? `${editForm.peso_embalagem} kg` : "—" },
                { label: "Status Auditoria", value: editForm.auditado ? "✅ Auditado" : "⏳ Pendente" },
              ].map(item => (
                <div key={item.label}>
                  <span className="text-[10px] font-mono text-muted-foreground uppercase block">{item.label}</span>
                  <span className="text-sm font-mono text-foreground font-medium">{item.value}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Editable fields */}
          <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
            <h4 className="text-[10px] font-mono uppercase tracking-widest text-primary mb-3 flex items-center gap-1.5">
              <Edit className="w-3.5 h-3.5" /> Campos Editáveis
            </h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <Label className="text-xs font-mono text-muted-foreground">Transportadora</Label>
                {isAdmin ? (
                  <select value={editForm.transportadora || ""} onChange={e => setEditForm({ ...editForm, transportadora: e.target.value })}
                    className="w-full mt-1 px-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground">
                    <option value="">Selecione...</option>
                    {catalogTransp.map(t => <option key={t} value={t}>{t}</option>)}
                  </select>
                ) : (
                  <Input value={editForm.transportadora || "—"} disabled className="mt-1 font-mono text-sm opacity-60" />
                )}
              </div>
              <div>
                <Label className="text-xs font-mono text-muted-foreground">Nº Pedido Magento</Label>
                {isAdmin ? (
                  <Input value={editForm.numero_pedido_magento || ""} onChange={e => setEditForm({ ...editForm, numero_pedido_magento: e.target.value })}
                    placeholder="Nº Magento" className="mt-1 font-mono text-sm" />
                ) : (
                  <Input value={editForm.numero_pedido_magento || "—"} disabled className="mt-1 font-mono text-sm opacity-60" />
                )}
              </div>
              <div>
                <Label className="text-xs font-mono text-muted-foreground">Nº Pedido (ERP)</Label>
                <Input value={editForm.numero_pedido || ""} onChange={e => setEditForm({ ...editForm, numero_pedido: e.target.value })}
                  placeholder="Pedido ERP" className="mt-1 font-mono text-sm" />
              </div>
              <div>
                <Label className="text-xs font-mono text-muted-foreground">Valor Cotação (R$)</Label>
                <Input type="number" step="0.01" value={editForm.valor_cotacao || ""} onChange={e => setEditForm({ ...editForm, valor_cotacao: parseFloat(e.target.value) || 0 })}
                  placeholder="0,00" className="mt-1 font-mono text-sm" />
              </div>
              {(isFinanceiro || isAdmin) && (
                <>
                  <div>
                    <Label className="text-xs font-mono text-muted-foreground">Nº Conhecimento</Label>
                    <Input value={editForm.numero_conhecimento || ""} onChange={e => setEditForm({ ...editForm, numero_conhecimento: e.target.value })}
                      placeholder="Conhecimento" className="mt-1 font-mono text-sm" />
                  </div>
                  <div>
                    <Label className="text-xs font-mono text-muted-foreground">Valor Pago Transp. (R$)</Label>
                    <Input type="number" step="0.01" value={editForm.valor_pago_transportadora ?? ""} onChange={e => setEditForm({ ...editForm, valor_pago_transportadora: parseFloat(e.target.value) || 0 })}
                      placeholder="0,00" className="mt-1 font-mono text-sm" />
                  </div>
                </>
              )}
              {isAdmin && (
                <>
                  <div>
                    <Label className="text-xs font-mono text-muted-foreground">Tipo Frete</Label>
                    <select value={editForm.tipo_frete || ""} onChange={e => setEditForm({ ...editForm, tipo_frete: e.target.value })}
                      className="w-full mt-1 px-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground">
                      <option value="">—</option><option value="FOB">FOB</option><option value="CIF">CIF</option>
                    </select>
                  </div>
                  <div>
                    <Label className="text-xs font-mono text-muted-foreground">Frete Cliente (R$)</Label>
                    <Input type="number" step="0.01" value={editForm.valor_frete_cliente || ""} onChange={e => setEditForm({ ...editForm, valor_frete_cliente: parseFloat(e.target.value) || 0 })}
                      className="mt-1 font-mono text-sm" />
                  </div>
                  <div>
                    <Label className="text-xs font-mono text-muted-foreground">Empresa</Label>
                    <select value={editForm.empresa || ""} onChange={e => setEditForm({ ...editForm, empresa: e.target.value })}
                      className="w-full mt-1 px-3 py-2 bg-secondary border border-border rounded-md text-sm font-mono text-foreground">
                      <option value="HF">HF</option><option value="Horus">Horus</option><option value="">—</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => { setEditDialogOpen(false); setEditingId(null); }} className="font-mono text-xs">
              Cancelar
            </Button>
            <Button onClick={saveEdit} className="font-mono text-xs gap-1">
              <Save className="w-3.5 h-3.5" /> Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default TransportadorasModule;
