// Radar de licitações: busca no Portal Nacional de Contratações Públicas (PNCP) os editais abertos que pedem os produtos da loja.
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { mergeTenders, readItems, readTender, type Tender } from "../_shared/tenders.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const cache = new Map<string, { until: number; value: any }>();
async function get(url: string): Promise<any> {
  const hit = cache.get(url); if (hit && hit.until > Date.now()) return hit.value;
  const r = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`PNCP HTTP ${r.status}`);
  const value = await r.json(); if (cache.size > 200) cache.clear(); cache.set(url, { until: Date.now() + 30 * 60_000, value }); return value;
}

serve(withAuth("user", async (req) => {
  const body = await req.json().catch(() => ({})) as Record<string, any>;
  const terms = [...new Set((Array.isArray(body.terms) ? body.terms : []).map((t: unknown) => String(t).trim().slice(0, 60)).filter((t: string) => t.length > 2))].slice(0, 8) as string[];
  try {
    if (body.action === "items") {
      const cnpj = String(body.cnpj || ""), year = String(body.year || ""), seq = String(body.seq || "");
      if (!/^\d{14}$/.test(cnpj) || !/^\d{4}$/.test(year) || !/^\d{1,8}$/.test(seq)) return json({ error: "Edital inválido." }, 400);
      const list: any[] = [];
      for (let page = 1; page <= 4; page++) { const d = await get(`https://pncp.gov.br/api/pncp/v1/orgaos/${cnpj}/compras/${year}/${seq}/itens?pagina=${page}&tamanhoPagina=50`), part = Array.isArray(d) ? d : d?.data || []; list.push(...part); if (part.length < 50) break; }
      return json({ items: readItems(list, terms), more: list.length === 200 });
    }
    if (!terms.length) return json({ error: "Informe pelo menos um produto para procurar." }, 400);
    const uf = /^[A-Z]{2}$/.test(String(body.uf || "")) ? String(body.uf) : "", found: Tender[] = [], failed: string[] = [], todo = [...terms]; let total = 0;
    const work = async () => { for (let t = todo.shift(); t; t = todo.shift()) {
      try {
        const p = new URLSearchParams({ q: t, tipos_documento: "edital", status: "recebendo_proposta", ordenacao: "-data", pagina: "1", tam_pagina: "50" }); if (uf) p.set("uf", uf);
        const d = await get(`https://pncp.gov.br/api/search/?${p}`); if (!Array.isArray(d?.items)) throw new Error("formato inesperado"); total += Number(d.total) || d.items.length;
        for (const r of d.items) { const x = readTender(r, t); if (x) found.push(x); }
      } catch (e) { console.error("[tender-radar]", t, e instanceof Error ? e.message : e); failed.push(t); }
    } };
    await Promise.all([work(), work()]);
    if (failed.length === terms.length) return json({ error: "O portal de licitações do governo não respondeu agora. Tente de novo em alguns minutos." }, 502);
    return json({ tenders: mergeTenders(found), total, failed });
  } catch (e) { console.error("[tender-radar]", e instanceof Error ? e.message : e); return json({ error: "O portal de licitações do governo não respondeu agora. Tente de novo em alguns minutos." }, 502); }
}));
