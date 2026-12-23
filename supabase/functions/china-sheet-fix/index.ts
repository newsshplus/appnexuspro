// Grava na planilha Compras China o EAN ou o NCM que o administrador escolheu.
// Só mexe na célula do código, nunca cria nem move coluna. Antes de gravar, lê a planilha de novo e confere linha por linha:
// se a linha mudou de lugar ou de conteúdo, ela é pulada e o motivo volta para a tela.
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { getSecret } from "../_shared/secrets.ts";
import { googleToken, type ServiceAccount } from "../_shared/google-auth.ts";
import { fixFor, readSheet, skuKey, validEan, validNcm, type Kind } from "../_shared/china-codes.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const headers = { "Access-Control-Allow-Origin": ALLOWED_ORIGIN, "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Access-Control-Allow-Methods": "POST, OPTIONS", "Content-Type": "application/json" };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
// Endereço fixo: a tela não escolhe em qual planilha gravar.
const BASE = "https://sheets.googleapis.com/v4/spreadsheets/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4";
const quote = (t: string) => `'${t.replace(/'/g, "''")}'`;
const bare = (t: string) => t.replace(/[\\/?*[\]:]/g, "").trim();
interface Target { sheet: string; row: number; sku: string; code: string; now: string[] }

serve(withAuth("admin", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), body = await req.json().catch(() => ({})) as Record<string, any>;
    const raw = await getSecret(sb, "ga4_service_account_json"); let account: ServiceAccount = {}; try { account = raw ? JSON.parse(raw) : {}; } catch { /* tratado abaixo */ }
    const email = account.client_email || "", configured = !!(email && account.private_key);
    if (body.action === "status") return json({ configured, email });
    if (body.action !== "apply") return json({ error: "Ação desconhecida." }, 400);
    if (!configured) return json({ error: "Falta a conta de serviço do Google. Ela é cadastrada na tela do GA4." }, 400);
    const kind = body.kind as Kind, value = String(body.value || "").replace(/\D/g, ""), targets = (Array.isArray(body.targets) ? body.targets : []).slice(0, 300) as Target[];
    if (kind !== "ean" && kind !== "ncm") return json({ error: "Informe EAN ou NCM." }, 400);
    if (kind === "ean" ? !validEan(value) : !validNcm(value)) return json({ error: kind === "ean" ? "Este EAN não é válido: o último dígito não confere." : "O NCM precisa ter 8 dígitos." }, 400);
    if (!targets.length) return json({ error: "Nenhuma linha escolhida." }, 400);

    const token = await googleToken(account, "https://www.googleapis.com/auth/spreadsheets", "O Google não aceitou a conta de serviço.");
    const api = async (path: string, init?: RequestInit) => {
      const res = await fetch(BASE + path, { ...init, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(30_000) }), data = await res.json().catch(() => ({}));
      if (res.ok) return data; const said = String(data?.error?.message || ""); console.error("[china-sheet-fix]", res.status, said.slice(0, 200));
      throw new Error(/has not been used|disabled|SERVICE_DISABLED/i.test(said) ? "Ative a Google Sheets API no mesmo projeto do Google Cloud onde está a conta do GA4." : /protected/i.test(said) ? "A planilha tem células protegidas. Libere a edição para a conta de serviço." : res.status === 403 ? `A planilha não está liberada para gravar. Compartilhe com ${email} como Editor.` : res.status === 429 ? "O Google pediu para esperar um minuto antes de tentar de novo." : "O Google Planilhas não respondeu como esperado. Tente de novo.");
    };
    const range = (r: string) => `ranges=${encodeURIComponent(r)}`;
    const titles = ((await api("?fields=sheets.properties.title")).sheets || []).map((s: any) => String(s.properties.title)) as string[];
    // O arquivo exportado corta nomes com mais de 31 letras e tira alguns sinais.
    const real = (n: string) => { if (titles.includes(n)) return n; const l = titles.filter((t) => bare(t).slice(0, 31).trim() === bare(n).slice(0, 31).trim()); return l.length === 1 ? l[0] : ""; };
    const skipped: { sheet: string; row: number; why: string }[] = [], names = [...new Set(targets.map((t) => String(t.sheet)))], tabs = names.map((n) => ({ n, title: real(n) })).filter((x) => x.title);
    const live = tabs.length ? ((await api(`/values:batchGet?${tabs.map((x) => range(quote(x.title))).join("&")}`)).valueRanges || []) as any[] : [];
    const rows = new Map(tabs.map((x, i) => [x.n, { title: x.title, list: readSheet(x.n, ((live[i]?.values || []) as unknown[][]).map((r) => r.map((c) => String(c ?? "")))) }]));
    const todo: { title: string; sheet: string; row: number; cell: string; before: string; after: string }[] = [], done = new Set<string>();
    for (const t of targets) {
      const skip = (why: string) => skipped.push({ sheet: String(t.sheet), row: Number(t.row), why }), tab = rows.get(String(t.sheet)); if (!tab) { skip("não achei esta aba"); continue; }
      const r = tab.list.find((x) => x.row === Number(t.row)), now = r ? (kind === "ean" ? r.eans : r.ncms).join() : "";
      if (!r || skuKey(r.sku) !== skuKey(t.sku) || skuKey(r.code) !== skuKey(t.code) || now !== (Array.isArray(t.now) ? t.now : []).join()) { skip("a linha mudou desde a leitura; atualize a tela"); continue; }
      const f = fixFor(r, kind, value); if (typeof f === "string") { skip(f); continue; }
      if (done.has(`${tab.title}|${f.cell}`)) continue; done.add(`${tab.title}|${f.cell}`); todo.push({ title: tab.title, ...f });
    }
    // Célula calculada por fórmula não é trocada por texto.
    if (todo.length) {
      const f = ((await api(`/values:batchGet?valueRenderOption=FORMULA&${todo.map((x) => range(`${quote(x.title)}!${x.cell}`)).join("&")}`)).valueRanges || []) as any[];
      for (let i = todo.length - 1; i >= 0; i--) if (String(f[i]?.values?.[0]?.[0] ?? "").startsWith("=")) { skipped.push({ sheet: todo[i].sheet, row: todo[i].row, why: "a célula é uma fórmula" }); todo.splice(i, 1); }
      if (todo.length) await api("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: todo.map((x) => ({ range: `${quote(x.title)}!${x.cell}`, values: [[x.after]] })) }) });
    }
    if (todo.length) {
      const { data } = await sb.auth.getUser((req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, ""));
      if (data?.user) { const { error } = await sb.from("activity_logs").insert({ user_id: data.user.id, action: "compras_china_correcao", page: "/operacoes", details: JSON.stringify({ kind, value, sku: targets[0]?.sku || targets[0]?.code, cells: todo.map((x) => [x.title, x.cell, x.before]) }) }); if (error) console.error("[china-sheet-fix] histórico", error.message); }
    }
    return json({ saved: todo.map((x) => ({ sheet: x.sheet, cell: x.cell, before: x.before, after: x.after })), skipped });
  } catch (e) { return json({ error: e instanceof Error ? e.message : "Falha ao gravar." }, 400); }
}));
