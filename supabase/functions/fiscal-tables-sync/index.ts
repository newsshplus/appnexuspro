import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Carga das tabelas fiscais (NCM, TIPI, TEC, CEST, CEST×NCM, CFOP) a partir de links CSV/JSON ou de arquivo enviado.
//   { tabelas?: string[], origem?: "manual"|"auto", onlyIfDue?: boolean }      -> baixa dos links cadastrados em system_settings
//   { tabela: "cfop", conteudo: "<texto>", formato?: "csv"|"json" }             -> carga manual de um arquivo
// Segurança dos dados: grava o lote novo ANTES de apagar o antigo; se falhar ou o arquivo vier suspeitamente pequeno, desfaz.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const DUE_DAYS = 28;
type Rec = Record<string, string>;

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const txt = (v: unknown) => { const t = String(v ?? "").trim(); return t === "" ? null : t; };
const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** Código NCM só com dígitos; posição de 3 dígitos perdeu o zero à esquerda na origem (403 -> 0403). */
const ncmDigits = (v: unknown) => { const d = digits(v); return d.length === 3 ? `0${d}` : d; };

/** NCM no formato da TIPI do sistema: 8 dígitos -> 8205.59.00; 4 -> 82.05. */
const ncmTipi = (v: unknown) => { const d = digits(v); return d.length === 8 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6, 8)}` : d.length === 4 ? `${d.slice(0, 2)}.${d.slice(2, 4)}` : d; };

// ---------- leitura de arquivo ----------
function decode(buf: ArrayBuffer): string {
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^\uFEFF/, ""); }
  catch { return new TextDecoder("windows-1252").decode(buf); }
}

function parseCsv(text: string): string[][] {
  const first = text.split(/\r?\n/, 1)[0] || "";
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : (first.includes("\t") ? "\t" : ",");
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur !== "" || row.length) { row.push(cur.replace(/\r$/, "")); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim() !== ""));
}

/** Devolve registros com cabeçalhos normalizados (e os valores na ordem original, para o caso de cabeçalho desconhecido). */
function toRecords(text: string, formato?: string): { recs: Rec[]; ordered: string[][]; headers: string[] } {
  const t = text.trim();
  const isJson = formato === "json" || (!formato && (t.startsWith("[") || t.startsWith("{")));
  if (isJson) {
    let data: any = JSON.parse(t);
    if (!Array.isArray(data)) data = data?.data ?? data?.items ?? data?.registros ?? data?.results ?? Object.values(data).find((v) => Array.isArray(v)) ?? [];
    const arr = (data as any[]).filter((x) => x && typeof x === "object");
    if (arr.length && Array.isArray(arr[0])) { return { recs: [], ordered: arr.map((a) => a.map((x: any) => String(x ?? ""))), headers: [] }; }
    const headers = Object.keys(arr[0] || {}).map(norm);
    return { recs: arr.map((o: any) => { const r: Rec = {}; for (const [k, v] of Object.entries(o)) r[norm(k)] = typeof v === "object" && v !== null ? JSON.stringify(v) : String(v ?? ""); return r; }), ordered: arr.map((o: any) => Object.values(o).map((x) => String(x ?? ""))), headers };
  }
  const rows = parseCsv(text);
  if (rows.length < 2) return { recs: [], ordered: [], headers: [] };
  const headers = rows[0].map(norm);
  return { recs: rows.slice(1).map((r) => { const o: Rec = {}; headers.forEach((h, i) => { o[h] = r[i] ?? ""; }); return o; }), ordered: rows.slice(1), headers };
}

const pick = (r: Rec, aliases: string[]): string | null => { for (const a of aliases) { if (r[a] !== undefined && String(r[a]).trim() !== "") return String(r[a]).trim(); } return null; };
const extrasOf = (r: Rec, used: string[]) => { const e: Record<string, string> = {}; for (const [k, v] of Object.entries(r)) if (!used.includes(k) && String(v).trim() !== "") e[k] = String(v).trim(); return Object.keys(e).length ? e : null; };

// ---------- mapeamento por tabela ----------
type Kind = "ncm" | "tipi" | "tec" | "cest" | "cest_ncm" | "cfop";
const KINDS: Record<Kind, { table: string; setting: string; label: string; map: (r: Rec, pos: string[]) => Record<string, unknown> | null }> = {
  ncm: {
    table: "ncm_directory", setting: "fiscal_src_ncm", label: "NCM",
    map: (r, pos) => {
      const A = { codigo: ["codigo", "ncm", "co_ncm", "cod_ncm", "codigo_ncm"], desc: ["descricao", "descricao_ncm", "no_ncm", "nome", "descricao_completa"] };
      const codigo = digits(pick(r, A.codigo) ?? pos[0]);
      if (!codigo) return null;
      const used = [...A.codigo, ...A.desc, "data_inicio", "inicio_vigencia", "vigencia_inicio", "data_fim", "fim_vigencia", "vigencia_fim", "tipo_ato", "numero_ato", "ano_ato", "nivel", "digitos", "hierarquia", "pai", "aliquota_ipi", "ipi", "ipi_percent", "aliquota_ii", "ii", "ii_percent", "capitulo"];
      return {
        codigo, descricao: pick(r, A.desc) ?? pos[1] ?? "",
        data_inicio: pick(r, ["data_inicio", "inicio_vigencia", "vigencia_inicio", "dt_inicio"]), data_fim: pick(r, ["data_fim", "fim_vigencia", "vigencia_fim", "dt_fim"]),
        tipo_ato: pick(r, ["tipo_ato"]), numero_ato: pick(r, ["numero_ato"]), ano_ato: pick(r, ["ano_ato"]),
        nivel: pick(r, ["nivel", "digitos", "tamanho"]) ?? String(codigo.length), hierarquia: pick(r, ["hierarquia", "pai", "capitulo", "posicao"]),
        aliquota_ipi: pick(r, ["aliquota_ipi", "ipi", "ipi_percent", "aliq_ipi"]), aliquota_ii: pick(r, ["aliquota_ii", "ii", "ii_percent", "aliq_ii", "tec"]),
        extras: extrasOf(r, used),
      };
    },
  },
  tipi: {
    table: "tipi_ncm", setting: "fiscal_src_tipi", label: "TIPI",
    map: (r, pos) => {
      const ncm = ncmTipi(pick(r, ["ncm", "codigo", "co_ncm", "codigo_ncm"]) ?? pos[0]);
      if (!ncm) return null;
      const used = ["ncm", "codigo", "co_ncm", "codigo_ncm", "ex", "ex_tipi", "excecao", "descricao", "aliquota", "aliquota_ipi", "ipi", "ipi_percent"];
      return {
        ncm, ex: pick(r, ["ex", "ex_tipi", "excecao"]), descricao: pick(r, ["descricao", "descricao_ncm", "nome"]) ?? pos[2] ?? "",
        aliquota: pick(r, ["aliquota", "aliquota_ipi", "ipi", "ipi_percent", "aliq_ipi"]) ?? txt(pos[3]),
        extras: extrasOf(r, used),
      };
    },
  },
  tec: {
    table: "tec_ii", setting: "fiscal_src_tec", label: "TEC",
    map: (r, pos) => {
      const ncm = digits(pick(r, ["ncm", "codigo", "co_ncm", "codigo_ncm"]) ?? pos[0]);
      if (!ncm) return null;
      const used = ["ncm", "codigo", "co_ncm", "codigo_ncm", "descricao", "ii_aplicado", "ii_percent", "aliquota_ii", "ii", "aliquota_aplicada", "tec_percent", "tec", "tec_mercosul", "aliquota_tec", "marcador", "bit_bk", "bit", "bk", "excecao", "excecao_nacional", "letec", "ex_tarifario"];
      return {
        ncm, descricao: pick(r, ["descricao", "descricao_ncm", "nome"]) ?? "",
        ii_percent: pick(r, ["ii_aplicado", "ii_percent", "aliquota_ii", "ii", "aliquota_aplicada", "aliquota_brasil", "aliq_ii"]),
        tec_percent: pick(r, ["tec_percent", "tec", "aliquota_tec", "tec_mercosul", "aliquota_mercosul"]),
        marcador: pick(r, ["marcador", "bit_bk", "bit", "bk"]), excecao: pick(r, ["excecao_nacional", "excecao", "letec", "ex_tarifario", "excecoes"]),
        extras: extrasOf(r, used),
      };
    },
  },
  cest: {
    table: "cest", setting: "fiscal_src_cest", label: "CEST",
    map: (r, pos) => {
      const cest = digits(pick(r, ["cest", "codigo_cest", "codigo", "co_cest"]) ?? pos[0]);
      if (!cest) return null;
      return { cest, descricao: pick(r, ["descricao", "descricao_cest", "nome"]) ?? pos[1] ?? "", segmento: pick(r, ["segmento", "segmento_cest", "item_segmento"]),
        extras: extrasOf(r, ["cest", "codigo_cest", "codigo", "co_cest", "descricao", "descricao_cest", "nome", "segmento", "segmento_cest", "item_segmento"]) };
    },
  },
  cest_ncm: {
    table: "cest_ncm", setting: "fiscal_src_cest_ncm", label: "CEST × NCM",
    map: (r, pos) => {
      const cest = digits(pick(r, ["cest", "codigo_cest", "co_cest"]) ?? pos[0]);
      const ncm = ncmDigits(pick(r, ["ncm", "ncm_sh", "codigo_ncm", "co_ncm"]) ?? pos[1]);
      if (!cest || !ncm) return null;
      return { cest, ncm, descricao: pick(r, ["descricao", "descricao_ncm"]) ?? txt(pos[2]),
        extras: extrasOf(r, ["cest", "codigo_cest", "co_cest", "ncm", "ncm_sh", "codigo_ncm", "co_ncm", "descricao", "descricao_ncm"]) };
    },
  },
  cfop: {
    table: "cfop", setting: "fiscal_src_cfop", label: "CFOP",
    map: (r, pos) => {
      const codigo = digits(pick(r, ["cfop", "codigo", "codigo_cfop", "co_cfop"]) ?? pos[0]);
      if (!codigo) return null;
      return { codigo, descricao: pick(r, ["descricao", "descricao_cfop", "nome"]) ?? pos[1] ?? "", ambito: pick(r, ["ambito", "aplicacao", "tipo", "operacao", "entrada_saida"]),
        extras: extrasOf(r, ["cfop", "codigo", "codigo_cfop", "co_cfop", "descricao", "descricao_cfop", "nome", "ambito", "aplicacao", "tipo", "operacao", "entrada_saida"]) };
    },
  },
};

// ---------- carga ----------
async function loadKind(sb: any, kind: Kind, content: string, formato: string | undefined, origem: string, fonte: string | null) {
  const def = KINDS[kind];
  const { data: log } = await sb.from("fiscal_sync_log").insert({ tabela: kind, origem, fonte, status: "rodando" }).select("id").single();
  const finish = (patch: Record<string, unknown>) => log?.id ? sb.from("fiscal_sync_log").update({ ...patch, concluido_em: new Date().toISOString() }).eq("id", log.id) : Promise.resolve();
  const lote = crypto.randomUUID();
  try {
    const { recs, ordered, headers } = toRecords(content, formato);
    const empty: Rec = {};
    const source = recs.length ? recs : ordered.map(() => empty);
    const rows: Record<string, unknown>[] = [];
    source.forEach((rec, i) => { const m = def.map(rec, ordered[i] || []); if (m) rows.push({ ...m, lote_sync: lote }); });
    if (rows.length === 0) throw new Error(`Nenhum registro reconhecido no arquivo (colunas: ${headers.join(", ") || "sem cabeçalho"}).`);

    const { count: anterior } = await sb.from(def.table).select("*", { count: "exact", head: true });

    // TIPI: mescla (atualiza alíquotas e inclui o que falta) em vez de substituir — o cadastro atual é mais completo que o arquivo.
    if (kind === "tipi") {
      let atualizados = 0, inseridos = 0;
      for (let i = 0; i < rows.length; i += 1000) {
        const { data, error } = await sb.rpc("fiscal_tipi_merge", { p_rows: rows.slice(i, i + 1000), p_lote: lote });
        if (error) throw new Error(`Erro ao mesclar lote ${i / 1000 + 1}: ${error.message}`);
        atualizados += Number(data?.atualizados || 0); inseridos += Number(data?.inseridos || 0);
      }
      await finish({ status: "ok", registros: rows.length, anterior: anterior ?? 0 });
      return { tabela: kind, label: def.label, ok: true, registros: rows.length, anterior: anterior ?? 0, modo: "mesclar", atualizados, inseridos };
    }

    // Trava de segurança: arquivo bem menor que o que já existe provavelmente está incompleto.
    if ((anterior ?? 0) > 100 && rows.length < (anterior as number) * 0.5) {
      throw new Error(`Arquivo suspeito: ${rows.length} registros contra ${anterior} já cadastrados (menos da metade). Nada foi alterado.`);
    }

    for (let i = 0; i < rows.length; i += 1000) {
      const { error } = await sb.from(def.table).insert(rows.slice(i, i + 1000));
      if (error) throw new Error(`Erro ao gravar lote ${i / 1000 + 1}: ${error.message}`);
    }
    // Só agora remove os registros antigos (e os sem lote).
    const { error: delErr } = await sb.from(def.table).delete().or(`lote_sync.is.null,lote_sync.neq.${lote}`);
    if (delErr) throw new Error(`Gravou os novos, mas não conseguiu remover os antigos: ${delErr.message}`);

    await finish({ status: "ok", registros: rows.length, anterior: anterior ?? 0 });
    return { tabela: kind, label: def.label, ok: true, registros: rows.length, anterior: anterior ?? 0 };
  } catch (e: any) {
    await sb.from(def.table).delete().eq("lote_sync", lote); // desfaz o lote novo
    let erro = e?.message || String(e);
    if (/relation .* does not exist|schema cache|could not find the .* column|column .* does not exist/i.test(erro)) {
      erro += " — rode o SQL supabase/APLICAR_TABELAS_FISCAIS.sql no Supabase (cria as tabelas e colunas novas) e tente de novo.";
    }
    await finish({ status: "erro", erro });
    return { tabela: kind, label: def.label, ok: false, erro };
  }
}

async function download(url: string): Promise<{ text: string; formato: string }> {
  const u = new URL(url);
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("Link inválido (use http/https).");
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), 90_000);
  try {
    const r = await fetch(url, { redirect: "follow", signal: c.signal, headers: { "User-Agent": "NexusFiscalSync/1.0", Accept: "text/csv, application/json, */*" } });
    if (!r.ok) throw new Error(`HTTP ${r.status} ao baixar ${u.hostname}`);
    const text = decode(await r.arrayBuffer());
    const ct = (r.headers.get("content-type") || "").toLowerCase();
    const formato = ct.includes("json") || /\.json(\?|$)/i.test(url) ? "json" : (/\.csv(\?|$)/i.test(url) || ct.includes("csv") ? "csv" : (text.trim().startsWith("[") || text.trim().startsWith("{") ? "json" : "csv"));
    return { text, formato };
  } finally { clearTimeout(t); }
}

async function mayManage(sb: any, req: Request): Promise<boolean> {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (token && token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) return true;
  const { data } = await sb.auth.getUser(token);
  const uid = data?.user?.id;
  if (!uid) return false;
  const { data: roles } = await sb.from("user_roles").select("role").eq("user_id", uid);
  if ((roles || []).some((r: any) => ["admin", "financeiro"].includes(String(r.role)))) return true;
  const { data: perm } = await sb.from("user_menu_permissions").select("allowed").eq("user_id", uid).eq("menu_key", "can_upload").maybeSingle();
  return perm?.allowed === true;
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const body = await req.json().catch(() => ({}));
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (!(await mayManage(sb, req))) return json({ error: "Sem permissão para atualizar as tabelas fiscais." }, 403);

    // Carga manual de um arquivo
    if (body?.conteudo && body?.tabela) {
      const kind = body.tabela as Kind;
      if (!KINDS[kind]) return json({ error: "Tabela desconhecida." }, 400);
      const r = await loadKind(sb, kind, String(body.conteudo), body.formato, "manual", "arquivo enviado");
      return json({ results: [r] });
    }

    // Carga pelos links cadastrados
    const origem = body?.origem === "auto" ? "auto" : "manual";
    const { data: st } = await sb.from("system_settings").select("key, value").like("key", "fiscal_%");
    const s: Record<string, string> = {}; (st || []).forEach((r: any) => { s[r.key] = String(r.value ?? "").trim(); });
    if (origem === "auto" && s.fiscal_auto_sync === "false") return json({ skipped: true, reason: "Atualização automática desligada." });

    const wanted: Kind[] = (Array.isArray(body?.tabelas) && body.tabelas.length ? body.tabelas : Object.keys(KINDS)).filter((k: string) => k in KINDS);
    const results: any[] = [];
    for (const kind of wanted) {
      const def = KINDS[kind];
      const url = s[def.setting];
      if (!url) { results.push({ tabela: kind, label: def.label, ok: false, skipped: true, erro: "Link não cadastrado." }); continue; }
      if (body?.onlyIfDue) {
        const { data: last } = await sb.from("fiscal_sync_log").select("concluido_em").eq("tabela", kind).eq("status", "ok").order("concluido_em", { ascending: false }).limit(1).maybeSingle();
        if (last?.concluido_em && Date.now() - Date.parse(last.concluido_em) < DUE_DAYS * 86400000) { results.push({ tabela: kind, label: def.label, ok: true, skipped: true, erro: "Em dia (menos de 28 dias)." }); continue; }
      }
      try {
        const { text, formato } = await download(url);
        results.push(await loadKind(sb, kind, text, formato, origem, url));
      } catch (e: any) {
        await sb.from("fiscal_sync_log").insert({ tabela: kind, origem, fonte: url, status: "erro", erro: e?.message || String(e), concluido_em: new Date().toISOString() });
        results.push({ tabela: kind, label: def.label, ok: false, erro: e?.message || String(e) });
      }
    }
    return json({ results });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
}));
