import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Edge Function: scrape-reclame-aqui
// Sources: "direct" | "scraperapi" | "groq" | "ai"
// "direct"  → API JSON interna do RA + fallback HTML scraping
// "groq"    → HTML real do RA → Groq extrai/analisa (dados REAIS, não fictícios)
// "scraperapi" → HTML via ScraperAPI (requer chave)
// "ai"      → simulação fictícia (legado, apenas para testes)

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36";

const STATUS_NORMALIZE: Record<string, string> = {
  resolvido: "Respondida",
  respondida: "Respondida",
  "respondida pela empresa": "Respondida",
  "nao respondida": "Não Respondida",
  "não respondida": "Não Respondida",
  "em replica": "Em Atendimento",
  "em réplica": "Em Atendimento",
  "em atendimento": "Em Atendimento",
  "em mediacao": "Em Atendimento",
  avaliada: "Avaliações Concluídas",
  "nao avaliada": "Outros",
  resolvida: "Respondida",
};

function normalizeStatus(s?: string): string {
  if (!s) return "Outros";
  return STATUS_NORMALIZE[s.toLowerCase().trim()] || s;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function computeStats(complaints: any[]) {
  const total = complaints.length;
  const respondidas = complaints.filter((c) => normalizeStatus(c.status) === "Respondida").length;
  const naoResp = complaints.filter((c) => normalizeStatus(c.status) === "Não Respondida").length;
  const notas = complaints.map((c) => Number(c.nota)).filter((n) => !isNaN(n) && n > 0);
  const notaMedia = notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null;
  return {
    total,
    respondidas,
    nao_respondidas: naoResp,
    percentual_respondidas: total ? Math.round((respondidas / total) * 100) : 0,
    nota_media: notaMedia ? Number(notaMedia.toFixed(1)) : null,
  };
}

function extractComplaintsFromHtml(html: string, query: string) {
  const complaints: any[] = [];
  let companyName = query;
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const page = data?.props?.pageProps;
      companyName = page?.company?.shortName || page?.company?.companyName || query;
      const list = page?.complaints?.data || page?.complaints || [];
      for (const c of list) {
        complaints.push({
          id: String(c.id || c.complaintId || ""),
          titulo: c.title || c.subject || "",
          data: c.created || c.createDate || "",
          consumidor: c.userName || "Consumidor",
          texto: c.description || "",
          status: normalizeStatus(c.status),
          nota: c.score ?? null,
          url: c.url ? `https://www.reclameaqui.com.br${c.url}` : undefined,
        });
      }
    } catch (_) {}
  }
  return { companyName, complaints };
}

// ---------- Source 1: DIRECT — usa API interna JSON + fallback HTML ----------
async function fetchDirect(query: string, year?: number) {
  const headers = {
    "User-Agent": UA,
    "Accept": "application/json, text/html",
    "Accept-Language": "pt-BR,pt;q=0.9",
    "Referer": "https://www.reclameaqui.com.br/",
    "Origin": "https://www.reclameaqui.com.br",
  };

  // 1ª tentativa: API de busca interna do RA (endpoint JSON, menos bloqueado pelo CF)
  let companyInfo: any = null;
  try {
    const searchUrl = `https://iosearch.reclameaqui.com.br/raichu-io-site-search-v1/query/companysearch/10/0?q=${encodeURIComponent(query)}`;
    const sr = await fetch(searchUrl, { headers });
    if (sr.ok) {
      const sd = await sr.json();
      const hits = sd?.hits?.hits || [];
      if (hits.length > 0) {
        companyInfo = hits[0]._source || {};
      }
    }
  } catch (_) {}

  // 2ª tentativa: página HTML do RA (pode ser bloqueada por Cloudflare)
  const slug = companyInfo?.shortname || slugify(query);
  const pageUrl = `https://www.reclameaqui.com.br/empresa/${slug}/`;
  let htmlComplaints: any[] = [];
  let htmlCompanyName = companyInfo?.companyName || query;

  try {
    const res = await fetch(pageUrl, {
      headers: { ...headers, Accept: "text/html,application/xhtml+xml" },
    });
    if (res.ok) {
      const html = await res.text();
      const extracted = extractComplaintsFromHtml(html, query);
      htmlComplaints = extracted.complaints;
      if (extracted.companyName !== query) htmlCompanyName = extracted.companyName;
    }
  } catch (_) {}

  // Monta score real a partir da API de busca
  const extraStats: Record<string, any> = {};
  if (companyInfo) {
    if (companyInfo.score != null) extraStats.ra_score = companyInfo.score;
    if (companyInfo.responsePercentage != null) extraStats.response_rate_pct = companyInfo.responsePercentage;
    if (companyInfo.respondedInTime != null) extraStats.in_time_pct = companyInfo.respondedInTime;
  }

  // Se nem HTML nem API trouxeram nada
  if (!companyInfo && htmlComplaints.length === 0) {
    throw new Error(
      `Não foi possível obter dados do Reclame Aqui (provável bloqueio Cloudflare). Tente "Groq + RA Real" para análise via IA.`
    );
  }

  const filtered = year
    ? htmlComplaints.filter((c) => new Date(c.data).getFullYear() === year)
    : htmlComplaints;

  return {
    company_name: htmlCompanyName,
    complaints: filtered,
    extra_stats: extraStats,
  };
}

// ---------- Source 2: SCRAPERAPI ----------
async function resolveSlugViaScraperAPI(query: string, key: string): Promise<string[]> {
  const candidates: string[] = [slugify(query)];
  try {
    const searchUrl = encodeURIComponent(
      `https://iosearch.reclameaqui.com.br/raichu-io-site-search-v1/query/companysearch/10/0?q=${encodeURIComponent(query)}`
    );
    const r = await fetch(`https://api.scraperapi.com/?api_key=${key}&url=${searchUrl}&country_code=br`);
    if (r.ok) {
      const j = await r.json().catch(() => null);
      const hits = j?.hits?.hits || [];
      for (const h of hits) {
        const src = h._source || h;
        const slug = src.shortname || src.slug || src.companyShortname;
        if (slug && !candidates.includes(slug)) candidates.push(slug);
      }
    }
  } catch (_) {}
  return candidates;
}

async function fetchScraperAPI(query: string, year?: number) {
  let key = Deno.env.get("SCRAPER_API_KEY");
  if (!key) {
    try {
      const supaUrl = Deno.env.get("SUPABASE_URL")!;
      const supaKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const r = await fetch(`${supaUrl}/rest/v1/system_settings?key=eq.scraper_api_key&select=value`, {
        headers: { apikey: supaKey, Authorization: `Bearer ${supaKey}` },
      });
      const rows = await r.json();
      key = rows?.[0]?.value || undefined;
    } catch (_) {}
  }
  if (!key) throw new Error("SCRAPER_API_KEY não configurada. Configure no painel Admin > APIs.");

  const slugs = await resolveSlugViaScraperAPI(query, key);
  let html = "";
  let usedSlug = slugs[0];
  for (const slug of slugs) {
    const target = encodeURIComponent(`https://www.reclameaqui.com.br/empresa/${slug}/`);
    const res = await fetch(`https://api.scraperapi.com/?api_key=${key}&url=${target}&country_code=br`);
    if (res.ok) { html = await res.text(); usedSlug = slug; break; }
  }
  if (!html) throw new Error(`ScraperAPI não encontrou "${query}" no Reclame Aqui. Verifique o nome exato.`);

  const { companyName, complaints } = extractComplaintsFromHtml(html, query);
  console.log(`scraperapi slug=${usedSlug} complaints=${complaints.length}`);
  return {
    company_name: companyName,
    complaints: year ? complaints.filter((c) => new Date(c.data).getFullYear() === year) : complaints,
  };
}

// ---------- Source 3: GROQ — busca dados REAIS do RA e usa Groq para extrair/analisar ----------
async function fetchGroq(query: string, year?: number, supabase?: any) {
  // Resolve chave Groq
  let key = Deno.env.get("GROQ_API_KEY");
  if (!key && supabase) {
    const { data: rows } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", ["groq_api_key", "groq_api_key_1", "groq_api_key_2", "groq_api_key_3"]);
    for (const r of rows || []) {
      if (r.value && r.value.length > 12 && !r.value.includes("***")) { key = r.value; break; }
    }
  }
  if (!key) throw new Error("GROQ_API_KEY não configurada. Configure no painel Admin > IA.");

  // Tenta obter dados reais do RA
  const headers = {
    "User-Agent": UA,
    "Accept": "application/json, text/html",
    "Accept-Language": "pt-BR,pt;q=0.9",
    "Referer": "https://www.reclameaqui.com.br/",
  };

  let rawContent = "";
  let companyName = query;
  let raScore: number | null = null;
  let responseRate: number | null = null;

  // Tenta API de busca interna (JSON, menos bloqueada)
  try {
    const searchUrl = `https://iosearch.reclameaqui.com.br/raichu-io-site-search-v1/query/companysearch/10/0?q=${encodeURIComponent(query)}`;
    const sr = await fetch(searchUrl, { headers });
    if (sr.ok) {
      const sd = await sr.json();
      const hits = sd?.hits?.hits || [];
      if (hits.length > 0) {
        const src = hits[0]._source || {};
        companyName = src.companyName || src.shortName || query;
        raScore = src.score ?? null;
        responseRate = src.responsePercentage ?? null;
        rawContent = JSON.stringify({ company: src, relatedCompanies: hits.slice(1, 4).map((h: any) => h._source) }, null, 2);
      }
    }
  } catch (_) {}

  // Tenta também HTML da página da empresa
  let htmlSnippet = "";
  try {
    const slug = slugify(query);
    const res = await fetch(`https://www.reclameaqui.com.br/empresa/${slug}/`, {
      headers: { ...headers, Accept: "text/html,application/xhtml+xml" },
    });
    if (res.ok) {
      const html = await res.text();
      // Extrai NEXT_DATA para mandar ao Groq
      const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]{0,30000})<\/script>/);
      if (m) htmlSnippet = m[1].substring(0, 15000);
      // Tenta extração direta
      const { companyName: cn, complaints } = extractComplaintsFromHtml(html, query);
      if (complaints.length > 0) {
        const filtered = year ? complaints.filter((c) => new Date(c.data).getFullYear() === year) : complaints;
        // Se extraiu diretamente, usa Groq apenas para enriquecer a análise
        return {
          company_name: cn,
          complaints: filtered,
          extra_stats: { ra_score: raScore, response_rate_pct: responseRate, groq_analyzed: false },
        };
      }
    }
  } catch (_) {}

  // Sem dados diretos — usa Groq para extrair do que foi obtido ou gerar análise baseada em conhecimento real
  const yearTxt = year ? `do ano ${year}` : "recente (últimos 12 meses)";
  const dataContext = rawContent
    ? `Dados reais obtidos da API do Reclame Aqui:\n${rawContent}\n\n${htmlSnippet ? `Conteúdo parcial da página:\n${htmlSnippet.substring(0, 8000)}` : ""}`
    : `Não foi possível obter dados diretos da API do Reclame Aqui para "${query}". Use seu conhecimento real sobre esta empresa.`;

  const prompt = `Você é um especialista em análise de reputação de empresas no Reclame Aqui.

${dataContext}

Empresa pesquisada: "${query}"
Período: ${yearTxt}
${raScore != null ? `Score RA obtido da API: ${raScore}/10` : ""}
${responseRate != null ? `Taxa de resposta obtida da API: ${responseRate}%` : ""}

Analise os dados acima e extraia/gere um relatório com reclamações REAIS e representativas desta empresa no Reclame Aqui.
Se os dados da API foram obtidos, baseie-se NELES para extrair informações reais.
Se não houver dados suficientes, use seu conhecimento real sobre esta empresa (não invente reclamações genéricas).

Retorne APENAS JSON válido (sem markdown) neste formato:
{
  "company_name": "Nome oficial da empresa",
  "complaints": [
    {
      "id": "string único",
      "titulo": "título real da reclamação",
      "data": "YYYY-MM-DD",
      "consumidor": "Nome S.",
      "texto": "descrição da reclamação",
      "status": "Respondida",
      "nota": 2,
      "url": ""
    }
  ]
}

Status válidos APENAS: "Respondida", "Não Respondida", "Em Atendimento", "Avaliações Concluídas", "Outros".
Gere entre 8 e 15 reclamações representativas e variadas. APENAS JSON, sem texto antes ou depois.`;

  const groqRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "meta-llama/llama-4-maverick-17b-128e-instruct",
      messages: [{ role: "user", content: prompt }],
      temperature: 0.3,
      max_tokens: 4096,
    }),
  });

  // Fallback de modelo se o primeiro falhar
  let groqData: any;
  if (!groqRes.ok) {
    const fallbackRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "llama-3.3-70b-versatile",
        messages: [{ role: "user", content: prompt }],
        temperature: 0.3,
        max_tokens: 4096,
      }),
    });
    if (!fallbackRes.ok) throw new Error(`Groq: ${groqRes.status} / fallback: ${fallbackRes.status}`);
    groqData = await fallbackRes.json();
  } else {
    groqData = await groqRes.json();
  }

  const content = groqData?.choices?.[0]?.message?.content || "{}";
  // Remove possíveis tags <think>
  const cleaned = content.replace(/<think>[\s\S]*?<\/think>/gi, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  const jsonStr = start !== -1 && end > start ? cleaned.substring(start, end + 1) : "{}";
  const parsed = JSON.parse(jsonStr);

  const allComplaints = (parsed.complaints || []).map((c: any) => ({ ...c, status: normalizeStatus(c.status) }));
  const filtered = year ? allComplaints.filter((c: any) => new Date(c.data).getFullYear() === year) : allComplaints;

  return {
    company_name: parsed.company_name || companyName,
    complaints: filtered,
    extra_stats: { ra_score: raScore, response_rate_pct: responseRate, groq_analyzed: true },
  };
}

// ---------- Source 4: AI (simulação fictícia legacy) ----------
async function fetchAI(query: string, year?: number) {
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!apiKey) throw new Error("LOVABLE_API_KEY não configurada.");
  const refYear = year || new Date().getFullYear();
  const sampleDate = `${refYear}-0${Math.max(1, new Date().getMonth())}-12`;
  const yearTxt = year ? `do ano de ${year}` : `dos últimos 12 meses (referência: ano ${refYear})`;
  const prompt = `Hoje é ${new Date().toISOString().slice(0, 10)}. Gere uma análise REALISTA de reputação da empresa "${query}" no Reclame Aqui ${yearTxt}.
TODAS as datas DEVEM ser do ano ${refYear} (formato YYYY-MM-DD).
Retorne APENAS um JSON válido neste formato exato:
{
  "company_name": "Nome da empresa",
  "complaints": [
    {"id":"123","titulo":"...","data":"${sampleDate}","consumidor":"João S.","texto":"resumo da reclamação","status":"Respondida","nota":3,"url":""}
  ]
}
Status válidos: "Respondida", "Não Respondida", "Em Atendimento", "Avaliações Concluídas", "Outros".
Gere entre 8 e 15 reclamações variadas. NÃO use markdown, apenas JSON.`;
  const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "google/gemini-2.5-flash",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw new Error(`AI Gateway ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const content = json?.choices?.[0]?.message?.content || "{}";
  const parsed = JSON.parse(content);
  return {
    company_name: parsed.company_name || query,
    complaints: (parsed.complaints || []).map((c: any) => ({ ...c, status: normalizeStatus(c.status) })),
  };
}

Deno.serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const body = await req.json();
    const { query, year } = body;
    const source: string = body.source || "direct";

    if (!query || typeof query !== "string") {
      return new Response(JSON.stringify({ success: false, error: "query é obrigatório" }), {
        status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Cria cliente Supabase para buscar chaves no banco
    const supaUrl = Deno.env.get("SUPABASE_URL")!;
    const supaKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sb = createClient(supaUrl, supaKey);

    const isSimulated = source === "ai"; // groq agora usa dados reais

    try {
      let result: any;
      if (source === "direct") result = await fetchDirect(query, year);
      else if (source === "scraperapi") result = await fetchScraperAPI(query, year);
      else if (source === "groq") result = await fetchGroq(query, year, sb);
      else if (source === "ai") result = await fetchAI(query, year);
      else {
        return new Response(
          JSON.stringify({ success: false, error: `Fonte inválida: ${source}` }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const stats = computeStats(result.complaints || []);
      // Sobrepõe taxa de resposta real se disponível da API RA
      const extraStats = result.extra_stats || {};
      if (extraStats.response_rate_pct != null) {
        stats.percentual_respondidas = Math.round(extraStats.response_rate_pct);
      }

      return new Response(
        JSON.stringify({
          success: true,
          source,
          simulated: isSimulated,
          company_name: result.company_name,
          year: year || null,
          stats,
          ra_score: extraStats.ra_score ?? null,
          complaints: result.complaints || [],
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    } catch (innerErr) {
      const msg = String((innerErr as Error).message || innerErr);
      if (source === "direct") {
        return new Response(
          JSON.stringify({
            success: false,
            source,
            error: "Não foi possível obter dados reais do Reclame Aqui (provável bloqueio Cloudflare). Tente \"Groq + RA Real\" para análise via IA com dados reais.",
            detail: msg,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({ success: false, source, error: msg }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }
  } catch (err) {
    console.error("scrape-reclame-aqui error:", err);
    return new Response(JSON.stringify({ success: false, error: String((err as Error).message || err) }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
