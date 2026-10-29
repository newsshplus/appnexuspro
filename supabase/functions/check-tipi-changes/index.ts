import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Verificação semanal da TIPI oficial (Receita Federal).
// Fonte oficial (dados públicos, XLSX aberto):
// https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/legislacao/documentos-e-arquivos/tipi.xlsx
//
// Baixa a planilha vigente, compara a alíquota de cada NCM já cadastrado
// em `tipi_ncm` e registra divergências em `tipi_change_log`. Dispara
// alerta na Central de Alertas (tipo `ncm_aliquota_alterada`) se a regra
// estiver ativa.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import * as XLSX from "https://esm.sh/xlsx@0.18.5";
import { sendWhatsAppMessage } from "../_shared/whatsapp.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const TIPI_URL =
  "https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/legislacao/documentos-e-arquivos/tipi.xlsx";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** Normaliza NCM para dígitos apenas (ex.: "0101.21.00" -> "01012100"). */
function normalizeNcm(v: unknown): string {
  return String(v ?? "").replace(/\D/g, "");
}

/** Normaliza alíquota para comparação (aceita "NT", "0", "5", "5%", "5,00"). */
function normalizeAliquota(v: unknown): string {
  const s = String(v ?? "").trim().toUpperCase();
  if (!s) return "";
  if (s === "NT") return "NT";
  const cleaned = s.replace("%", "").replace(",", ".").trim();
  const n = Number(cleaned);
  if (Number.isFinite(n)) return n.toString();
  return s;
}

async function downloadTipi(): Promise<Map<string, { aliquota: string; ex: string; descricao: string }>> {
  const res = await fetch(TIPI_URL, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (compatible; NexusTipiMonitor/1.0)",
      Accept: "*/*",
    },
  });
  if (!res.ok) {
    throw new Error(`Falha ao baixar TIPI (HTTP ${res.status})`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  const wb = XLSX.read(buf, { type: "array" });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const rows = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: "" });

  // Detecta a linha de cabeçalho (contém "NCM")
  let headerIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const first = String(rows[i]?.[0] ?? "").trim().toUpperCase();
    if (first === "NCM") {
      headerIdx = i;
      break;
    }
  }
  if (headerIdx < 0) throw new Error("Cabeçalho NCM não localizado na planilha TIPI");

  const map = new Map<string, { aliquota: string; ex: string; descricao: string }>();
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const ncm = normalizeNcm(row[0]);
    // Somente NCMs completos de 8 dígitos têm alíquota aplicável
    if (ncm.length !== 8) continue;
    const aliq = normalizeAliquota(row[3]);
    if (!aliq) continue;
    const ex = String(row[1] ?? "").trim();
    const descricao = String(row[2] ?? "").trim();
    // Se houver EX, chave composta
    const key = ex ? `${ncm}|${ex}` : ncm;
    map.set(key, { aliquota: aliq, ex, descricao });
  }
  return map;
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  try {
    console.log("[check-tipi-changes] iniciando");

    const official = await downloadTipi();
    console.log(`[check-tipi-changes] TIPI oficial: ${official.size} NCMs carregados`);

    // Busca todos os NCMs cadastrados (paginado)
    const cadastrados: any[] = [];
    let from = 0;
    const pageSize = 1000;
    while (true) {
      const { data, error } = await sb
        .from("tipi_ncm")
        .select("id, ncm, ex, aliquota, descricao")
        .range(from, from + pageSize - 1);
      if (error) throw error;
      if (!data || data.length === 0) break;
      cadastrados.push(...data);
      if (data.length < pageSize) break;
      from += pageSize;
    }
    console.log(`[check-tipi-changes] Cadastrados no sistema: ${cadastrados.length}`);

    const changes: {
      ncm: string;
      ex: string | null;
      descricao: string | null;
      old_aliquota: string | null;
      new_aliquota: string;
    }[] = [];

    for (const row of cadastrados) {
      const ncm = normalizeNcm(row.ncm);
      if (ncm.length !== 8) continue;
      const ex = String(row.ex ?? "").trim();
      const key = ex ? `${ncm}|${ex}` : ncm;
      const off = official.get(key) ?? official.get(ncm);
      if (!off) continue;
      const oldNorm = normalizeAliquota(row.aliquota);
      if (oldNorm === off.aliquota) continue;
      changes.push({
        ncm,
        ex: ex || null,
        descricao: off.descricao || row.descricao || null,
        old_aliquota: row.aliquota ?? null,
        new_aliquota: off.aliquota,
      });
    }

    console.log(`[check-tipi-changes] Divergências detectadas: ${changes.length}`);

    if (changes.length > 0) {
      // Grava no log
      const { error: logErr } = await sb.from("tipi_change_log").insert(changes);
      if (logErr) console.error("[check-tipi-changes] erro gravando log:", logErr);

      // Atualiza tipi_ncm com o novo valor
      for (const c of changes) {
        await sb
          .from("tipi_ncm")
          .update({ aliquota: c.new_aliquota })
          .eq("ncm", c.ncm)
          .eq("ex", c.ex ?? "");
      }

      // Central de Alertas
      const { data: rule } = await sb
        .from("alert_rules")
        .select("id, ativo, destinatario")
        .eq("tipo", "ncm_aliquota_alterada")
        .maybeSingle();

      if (rule?.ativo) {
        const top = changes.slice(0, 10)
          .map((c) => `• ${c.ncm}${c.ex ? ` EX${c.ex}` : ""}: ${c.old_aliquota ?? "—"} → ${c.new_aliquota}`)
          .join("\n");
        const extra = changes.length > 10 ? `\n…e mais ${changes.length - 10} NCMs.` : "";
        const msg =
          `🧾 *Alteração de Alíquota TIPI*\n` +
          `Foram detectadas ${changes.length} divergência(s) entre a TIPI oficial e o cadastro do sistema.\n\n` +
          `${top}${extra}\n\nFonte: Receita Federal (TIPI vigente).`;
        const nums = rule.destinatario
          ? String(rule.destinatario).split(",").map((s) => s.trim()).filter(Boolean)
          : undefined;
        const r = await sendWhatsAppMessage(msg, nums);
        console.log("[check-tipi-changes] alerta enviado:", r);

        await sb
          .from("alert_rules")
          .update({ last_run_at: new Date().toISOString() })
          .eq("id", rule.id);
      }
    }

    return new Response(
      JSON.stringify({
        ok: true,
        official_count: official.size,
        checked: cadastrados.length,
        changes: changes.length,
        sample: changes.slice(0, 5),
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  } catch (e) {
    console.error("[check-tipi-changes] erro:", e);
    return new Response(
      JSON.stringify({ ok: false, error: (e as Error).message }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
}));
