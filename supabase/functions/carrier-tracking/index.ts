import { withAuth } from "../_shared/guard.ts";
// Cadastro e teste do rastreio por transportadora (aba Rastreamento em Transportadoras).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { CARRIER_KEY, carrierKey, companyCnpj, digits, fill, findCarrier, lookupsOf, realCarrier, suggestion, type Carrier, type TrackData } from "../_shared/carriers.ts";
import { loadCarriers } from "../_shared/freight-track.ts";
import { TRACK_LABEL } from "../_shared/order-status.ts";
import { publicUrl, readTracking } from "../_shared/order-tracking.ts";
import { saveJson } from "../_shared/setting-lock.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const MODES = ["ssw", "pagina", "link", "desligado"];
const clean = (c: any): Carrier => ({ nome: String(c?.nome || "").trim().slice(0, 80), modo: MODES.includes(c?.modo) ? c.modo : "desligado", link: String(c?.link || "").trim().slice(0, 500), consulta: String(c?.consulta || "").trim().slice(0, 800) });
const problem = (c: Carrier): string => {
  const sample = { nf: "1", doc: "1", cte: "1", chave: "1", codigo: "1", cnpj_loja: "1" };
  const query = c.consulta.replace(/^POST\s+/i, "").split("|")[0].trim();
  for (const u of [c.link, query]) if (u && !publicUrl(fill(u, sample))) return `${c.nome}: endereço inválido (${u.slice(0, 60)}).`;
  if (c.modo === "pagina" && !c.consulta) return `${c.nome}: informe o endereço de consulta.`;
  if (c.modo === "link" && !c.link) return `${c.nome}: informe o link do cliente.`;
  return "";
};

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const cfg = await loadCarriers(sb);

  if (body.action === "save") {
    const list: Carrier[] = (Array.isArray(body.transportadoras) ? body.transportadoras : []).slice(0, 200).map(clean).filter((c: Carrier) => c.nome);
    const bad = list.map(problem).find(Boolean);
    if (bad) return json({ error: bad }, 400);
    const empresas: Record<string, string> = {};
    for (const [n, c] of Object.entries(body.empresas || {})) {
      const d = digits(c);
      if (d && d.length !== 14) return json({ error: `CNPJ de ${n} precisa ter 14 dígitos.` }, 400);
      if (d) empresas[String(n).slice(0, 80)] = d;
    }
    await saveJson(sb, CARRIER_KEY, { empresas, transportadoras: list });
    return json({ ok: true });
  }

  if (body.action === "test") {
    const c = clean(body.transportadora), bad = problem(c);
    if (bad) return json({ error: bad }, 400);
    const data: TrackData = { nf: digits(body.nf).replace(/^0+/, ""), doc: digits(body.doc), cte: String(body.cte || "").trim(), chave: digits(body.chave), codigo: String(body.codigo || "").trim() };
    if (!data.nf && data.chave?.length === 44) data.nf = String(Number(data.chave.slice(25, 34)));
    data.cnpj_loja = companyCnpj({ ...cfg, empresas: body.empresas || cfg.empresas }, body.empresa, data.chave);
    const lookups = lookupsOf(c, data);
    const link = fill(c.link, data);
    if (!lookups.length) return json({ ok: true, link, found: false, message: c.modo === "link" || c.modo === "desligado" ? "Este modo só envia o link; não há consulta automática." : "Faltam dados para consultar: informe a nota e o CNPJ da empresa emissora, ou a chave da NF-e." });
    const reading = await readTracking(sb, { key: "teste", link: "", code: "", carrier: c.nome, lookups }, "", 40_000);
    return json({ ok: true, link, found: !!reading, message: reading ? `${TRACK_LABEL[reading.stage]}: ${reading.event}` : "A consulta não devolveu nenhum movimento. A nota pode não existir nessa empresa, ou a página não permite leitura automática." });
  }

  // Transportadoras que já aparecem nas notas do último ano, das mais usadas às menos.
  const since = new Date(Date.now() - 365 * 86400_000).toISOString().slice(0, 10);
  const use = new Map<string, { nome: string; notas: number }>(), companies = new Set<string>();
  for (let at = 0; at < 60_000; at += 1000) {
    const { data, error } = await sb.from("freight_records").select("id, transportadora, empresa").gte("data_emissao", since).order("id").range(at, at + 999);
    if (error) return json({ error: error.message }, 500);
    for (const r of data || []) {
      if (r.empresa) companies.add(String(r.empresa).trim());
      if (!realCarrier(r.transportadora)) continue;
      const k = carrierKey(r.transportadora), cur = use.get(k) || { nome: String(r.transportadora).trim(), notas: 0 };
      cur.notas++; use.set(k, cur);
    }
    if ((data || []).length < 1000) break;
  }
  const { data: catalog } = await sb.from("transportadoras_catalog").select("nome");
  for (const r of catalog || []) if (realCarrier(r.nome) && !use.has(carrierKey(r.nome))) use.set(carrierKey(r.nome), { nome: r.nome, notas: 0 });
  for (const n of ["RODONAVES", "BRASPRESS", "EXPRESSO SAO MIGUEL", "DAYTONA", "AZURELOG", "CARVALIMA", "CORREIOS"]) {
    if (!findCarrier({ empresas: {}, transportadoras: [...use.values()].map((u) => ({ nome: u.nome, modo: "link", link: "", consulta: "" })) }, n)) use.set(n, { nome: n, notas: 0 });
  }
  for (const c of cfg.transportadoras) if (!use.has(carrierKey(c.nome))) use.set(carrierKey(c.nome), { nome: c.nome, notas: 0 });
  const saved = new Map(cfg.transportadoras.map((c) => [carrierKey(c.nome), c]));
  return json({
    empresas: Object.fromEntries([...new Set([...companies, ...Object.keys(cfg.empresas)])].sort().map((n) => [n, cfg.empresas[n] || ""])),
    transportadoras: [...use.entries()].sort((a, b) => b[1].notas - a[1].notas).map(([k, u]) => ({ ...suggestion(u.nome), ...(saved.get(k) || {}), nome: u.nome, notas: u.notas, salva: saved.has(k) })),
  });
}));
