import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { withSyncGuard } from "../_shared/sync-guard.ts";
// Sync transportadora/magento-nr from Google Sheets → freight_records.
// Reads sheets_url + sheets_gid + column_mapping from system_settings and updates
// existing freight_records rows so o botão "Atualizar Tudo" e o cron horário
// mantenham os fretes corrigidos sem necessidade de abrir o módulo.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else quoted = !quoted;
    } else if (c === "," && !quoted) {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}

const normalize = (h: string) =>
  (h || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]/g, "");

const normalizeNota = (v: string): string => {
  const s = String(v || "").trim().replace(/^"|"$/g, "");
  if (!s) return "";
  if (/^\d+(?:[.,]0+)?$/.test(s)) return s.replace(/[.,]0+$/, "");
  return s;
};

function sheetUrlToCsv(url: string, gid: string): string | null {
  const m = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  if (!m) return null;
  return `https://docs.google.com/spreadsheets/d/${m[1]}/gviz/tq?tqx=out:csv&gid=${gid || "0"}`;
}

const adminClient = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
Deno.serve(withAuth("user", withSyncGuard(adminClient, { key: "freight_sheet", ttlMs: 5 * 60 * 1000, lockMs: 5 * 60 * 1000 }, async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const doWork = async () => {
    try {
      const [{ data: urlRow }, { data: gidRow }, { data: mapRow }] = await Promise.all([
        supabase.from("system_settings").select("value").eq("key", "sheets_url").maybeSingle(),
        supabase.from("system_settings").select("value").eq("key", "sheets_gid").maybeSingle(),
        supabase.from("system_settings").select("value").eq("key", "column_mapping").maybeSingle(),
      ]);

      if (!urlRow?.value) {
        await supabase.from("system_settings").upsert(
          { key: "sync_freight_sheet_last_result", value: JSON.stringify({ skipped: true, reason: "sheets_url_not_configured", at: new Date().toISOString() }) },
          { onConflict: "key" },
        );
        return;
      }

      const csvUrl = sheetUrlToCsv(urlRow.value, gidRow?.value || "0");
      if (!csvUrl) return;

      const res = await fetch(csvUrl);
      if (!res.ok) return;
      const text = await res.text();
      if (text.trim().startsWith("<!DOCTYPE") || text.trim().startsWith("<html")) return;

      const lines = text.split("\n").filter(Boolean);
      if (lines.length < 2) return;

      let headerIndex = 0;
      let headers: string[] = [];
      const expected = ["data", "nota", "client", "valor", "representante", "empresa", "status"];
      for (let i = 0; i < Math.min(10, lines.length); i++) {
        const cells = splitCsvLine(lines[i]).map(normalize);
        const matches = expected.filter((e) => cells.some((c) => c.includes(e))).length;
        if (matches >= 3) { headerIndex = i; headers = cells; break; }
        if (i === 0) headers = cells;
      }

      const colMap: Record<string, number> = {};
      headers.forEach((h, i) => {
        if (h.includes("nota") || h.includes("nf") || h.includes("numero")) colMap["nota"] ??= i;
        if (h.includes("transportadora") || h.includes("transp") || h.includes("carrier")) colMap["transportadora"] ??= i;
        if (h.includes("requisicao") || h.includes("parceiro") || h.includes("magento")) colMap["magento"] ??= i;
        if (h.includes("empresa") || h.includes("company")) colMap["empresa"] ??= i;
        if ((h.includes("valor") || h.includes("vl")) && h.includes("fret") && !h.includes("sem")) colMap["valorFrete"] ??= i;
      });

      if (colMap["transportadora"] === undefined && headers.length > 21) colMap["transportadora"] = 21;
      if (colMap["magento"] === undefined && headers.length > 22) colMap["magento"] = 22;
      if (colMap["empresa"] === undefined && headers.length > 23) colMap["empresa"] = 23;
      if (colMap["valorFrete"] === undefined && headers.length > 11) colMap["valorFrete"] = 11;
      if (colMap["nota"] === undefined && headers.length > 1) colMap["nota"] = 1;

      try {
        if (mapRow?.value) {
          const mapping = JSON.parse(mapRow.value) as Record<string, string>;
          const COLS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
          const toIdx = (c: string) => COLS.indexOf(c.toUpperCase());
          if (mapping.nota) colMap["nota"] = toIdx(mapping.nota);
          if (mapping.transportadora) colMap["transportadora"] = toIdx(mapping.transportadora);
          if (mapping.requisicaoParceiro) colMap["magento"] = toIdx(mapping.requisicaoParceiro);
          if (mapping.empresa) colMap["empresa"] = toIdx(mapping.empresa);
          if (mapping.valorFrete) colMap["valorFrete"] = toIdx(mapping.valorFrete);
        }
      } catch { /* ignore */ }

      type Row = { transportadora?: string; magento?: string; empresa?: string; valorFrete?: number };
      const bySheet = new Map<string, Row>();
      for (let i = headerIndex + 1; i < lines.length; i++) {
        const cols = splitCsvLine(lines[i]);
        const nota = normalizeNota(cols[colMap["nota"]] || "");
        if (!nota) continue;
        const transp = (cols[colMap["transportadora"]] || "").trim();
        const magento = normalizeNota(cols[colMap["magento"]] || "");
        const empresa = (cols[colMap["empresa"]] || "").trim();
        const valorFreteStr = (cols[colMap["valorFrete"]] || "").trim().replace(/\./g, "").replace(",", ".");
        const valorFrete = Number(valorFreteStr) || 0;
        bySheet.set(nota, { transportadora: transp, magento, empresa, valorFrete });
      }

      if (bySheet.size === 0) return;

      const notas = [...bySheet.keys()];
      const MAX_UPDATES = 800;
      const HARD_TIME_MS = 120_000;
      const startTs = Date.now();
      let updated = 0;
      let scanned = 0;

      for (let i = 0; i < notas.length; i += 300) {
        if (updated >= MAX_UPDATES || Date.now() - startTs > HARD_TIME_MS) break;
        const batch = notas.slice(i, i + 300);
        const { data: recs } = await supabase
          .from("freight_records")
          .select("id, numero_nf, transportadora, numero_pedido_magento, valor_frete_cliente")
          .in("numero_nf", batch);
        if (!recs || recs.length === 0) continue;
        scanned += recs.length;

        const patches: Array<{ id: string; patch: Record<string, unknown> }> = [];
        for (const r of recs) {
          const sh = bySheet.get(normalizeNota(r.numero_nf));
          if (!sh) continue;
          const patch: Record<string, unknown> = {};
          if (sh.transportadora && (!r.transportadora || r.transportadora.trim() === "")) {
            patch.transportadora = sh.transportadora;
          }
          if (sh.magento && normalizeNota(String(r.numero_pedido_magento || "")) !== sh.magento) {
            patch.numero_pedido_magento = sh.magento;
          }
          if (sh.valorFrete && Number(r.valor_frete_cliente || 0) === 0) {
            patch.valor_frete_cliente = sh.valorFrete;
          }
          if (Object.keys(patch).length > 0) patches.push({ id: r.id, patch });
        }

        for (let j = 0; j < patches.length; j += 20) {
          if (updated >= MAX_UPDATES || Date.now() - startTs > HARD_TIME_MS) break;
          const slice = patches.slice(j, j + 20);
          await Promise.all(slice.map((p) =>
            supabase.from("freight_records").update(p.patch).eq("id", p.id)
          ));
          updated += slice.length;
        }
      }

      await supabase.from("system_settings").upsert(
        { key: "sync_freight_sheet_last_result", value: JSON.stringify({ updated, scanned, matched_from_sheet: bySheet.size, at: new Date().toISOString() }) },
        { onConflict: "key" },
      );
    } catch (e: any) {
      console.error("sync-freight-sheet bg error:", e?.message || e);
    }
  };

  // @ts-ignore - EdgeRuntime provided by Supabase runtime
  if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
    // @ts-ignore
    EdgeRuntime.waitUntil(doWork());
  } else {
    doWork().catch((e) => console.error("bg fatal:", e));
  }

  return json({ success: true, started: true, background: true, message: "Sync de transportadoras iniciado em background." });
}})));
