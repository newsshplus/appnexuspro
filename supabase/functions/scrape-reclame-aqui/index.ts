// Edge Function: scrape-reclame-aqui
// Three sources: "direct" | "scraperapi" | "ai"
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
  const key = s.toLowerCase().trim();
  return STATUS_NORMALIZE[key] || s;
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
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

// ---------- Source 1: DIRECT ----------
async function fetchDirect(query: string, year?: number) {
  const slug = slugify(query);
  const url = `https://www.reclameaqui.com.br/empresa/${slug}/`;
  const res = await fetch(url, {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36",
      Accept: "text/html,application/xhtml+xml",
      "Accept-Language": "pt-BR,pt;q=0.9",
    },
  });
  if (!res.ok) throw new Error(`Reclame Aqui retornou ${res.status} (provavelmente bloqueio Cloudflare).`);
  const html = await res.text();
  // Try to extract __NEXT_DATA__ JSON payload
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const complaints: any[] = [];
  let companyName = query;
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const page = data?.props?.pageProps;
      companyName = page?.company?.shortName || page?.company?.companyName || query;
      const list = page?.complaints?.data || page?.complaints || [];
      for (const c of list) {
        complaints.push({
          id: c.id || c.complaintId,
          titulo: c.title || c.subject,
          data: c.created || c.createDate,
          consumidor: c.userName || "Consumidor",
          texto: c.description || "",
          status: normalizeStatus(c.status),
          nota: c.score,
          url: c.url ? `https://www.reclameaqui.com.br${c.url}` : undefined,
        });
      }
    } catch (_) {}
  }
  return {
    company_name: companyName,
    complaints: year ? complaints.filter((c) => new Date(c.data).getFullYear() === year) : complaints,
  };
}

// ---------- Source 2: SCRAPERAPI ----------
async function resolveSlugViaScraperAPI(query: string, key: string): Promise<string[]> {
  // Try RA autocomplete search to find real slugs for the query
  const candidates: string[] = [slugify(query)];
  try {
    const searchUrl = encodeURIComponent(
      `https://iosearch.reclameaqui.com.br/raichu-io-site-search-v1/query/companysearch/10/0?q=${encodeURIComponent(query)}`,
    );
    const url = `https://api.scraperapi.com/?api_key=${key}&url=${searchUrl}&country_code=br`;
    const r = await fetch(url);
    if (r.ok) {
      const j = await r.json().catch(() => null);
      const hits = j?.companies || j?.hits?.hits || [];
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
  let lastStatus = 0;
  let html = "";
  let usedSlug = slugs[0];
  for (const slug of slugs) {
    const target = encodeURIComponent(`https://www.reclameaqui.com.br/empresa/${slug}/`);
    const url = `https://api.scraperapi.com/?api_key=${key}&url=${target}&country_code=br`;
    const res = await fetch(url);
    lastStatus = res.status;
    if (res.ok) {
      html = await res.text();
      usedSlug = slug;
      break;
    }
  }
  if (!html) {
    throw new Error(
      `ScraperAPI não encontrou a empresa "${query}" no Reclame Aqui (status ${lastStatus}). Verifique o nome exato ou tente a fonte IA.`,
    );
  }

  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  const complaints: any[] = [];
  let companyName = query;
  if (m) {
    try {
      const data = JSON.parse(m[1]);
      const page = data?.props?.pageProps;
      companyName = page?.company?.shortName || page?.company?.companyName || query;
      const list = page?.complaints?.data || page?.complaints || [];
      for (const c of list) {
        complaints.push({
          id: c.id || c.complaintId,
          titulo: c.title || c.subject,
          data: c.created || c.createDate,
          consumidor: c.userName || "Consumidor",
          texto: c.description || "",
          status: normalizeStatus(c.status),
          nota: c.score,
          url: c.url ? `https://www.reclameaqui.com.br${c.url}` : undefined,
        });
      }
    } catch (_) {}
  }
  console.log(`scraperapi resolved slug=${usedSlug} complaints=${complaints.length}`);
  return {
    company_name: companyName,
    complaints: year ? complaints.filter((c) => new Date(c.data).getFullYear() === year) : complaints,
  };
}

// ---------- Source 3: AI ----------
async function fetchAI(query: string, year?: number) {
  const apiKey = Deno.env.get("LOVABLE_API_KEY");
  if (!apiKey) throw new Error("LOVABLE_API_KEY não configurada.");
  const refYear = year || new Date().getFullYear();
  const sampleDate = `${refYear}-0${Math.max(1, new Date().getMonth())}-12`;
  const yearTxt = year ? `do ano de ${year}` : `dos últimos 12 meses (referência: ano ${refYear})`;
  const prompt = `Hoje é ${new Date().toISOString().slice(0, 10)}. Gere uma análise REALISTA de reputação da empresa "${query}" no Reclame Aqui ${yearTxt}.
TODAS as datas DEVEM ser do ano ${refYear} (formato YYYY-MM-DD). NÃO use datas anteriores a ${refYear}.
Retorne APENAS um JSON válido neste formato exato:
{
  "company_name": "Nome da empresa",
  "complaints": [
    {"id":"123","titulo":"...","data":"${sampleDate}","consumidor":"João S.","texto":"resumo da reclamação","status":"Respondida","nota":3,"url":""}
  ]
}
Status válidos: "Respondida", "Não Respondida", "Em Atendimento", "Avaliações Concluídas", "Outros".
Gere entre 8 e 15 reclamações variadas, todas datadas em ${refYear}. NÃO use markdown, apenas JSON.`;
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

// ---------- Source 4: GROQ ----------
async function fetchGroq(query: string, year?: number) {
  let key = Deno.env.get("GROQ_API_KEY");
  if (!key) {
    try {
      const supaUrl = Deno.env.get("SUPABASE_URL")!;
      const supaKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
      const r = await fetch(`${supaUrl}/rest/v1/system_settings?key=eq.groq_api_key&select=value`, {
        headers: { apikey: supaKey, Authorization: `Bearer ${supaKey}` },
      });
      const rows = await r.json();
      key = rows?.[0]?.value || undefined;
    } catch (_) {}
  }
  if (!key) throw new Error("GROQ_API_KEY não configurada. Configure no painel Admin > APIs.");
  const refYear = year || new Date().getFullYear();
  const sampleDate = `${refYear}-0${Math.max(1, new Date().getMonth())}-12`;
  const yearTxt = year ? `do ano de ${year}` : `dos últimos 12 meses (referência: ano ${refYear})`;
  const prompt = `Hoje é ${new Date().toISOString().slice(0, 10)}. Gere uma análise REALISTA de reputação da empresa "${query}" no Reclame Aqui ${yearTxt}.
TODAS as datas DEVEM ser do ano ${refYear} (formato YYYY-MM-DD). NÃO use datas anteriores a ${refYear}.
Retorne APENAS JSON válido (sem markdown) no formato:
{"company_name":"...","complaints":[{"id":"1","titulo":"...","data":"${sampleDate}","consumidor":"João S.","texto":"...","status":"Respondida","nota":3,"url":""}]}
Status válidos: "Respondida","Não Respondida","Em Atendimento","Avaliações Concluídas","Outros". Gere 8-15 reclamações variadas, todas datadas em ${refYear}.`;
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: prompt }],
      response_format: { type: "json_object" },
      temperature: 0.5,
    }),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${await res.text()}`);
  const json = await res.json();
  const content = json?.choices?.[0]?.message?.content || "{}";
  const parsed = JSON.parse(content);
  return {
    company_name: parsed.company_name || query,
    complaints: (parsed.complaints || []).map((c: any) => ({ ...c, status: normalizeStatus(c.status) })),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  try {
    const body = await req.json();
    const { query, year } = body;
    // Default é "direct" (raspagem real). "ai" e "groq" são SIMULAÇÕES manuais e
    // só devem ser usadas quando explicitamente selecionadas pelo usuário.
    const source: string = body.source || "direct";
    if (!query || typeof query !== "string") {
      return new Response(JSON.stringify({ success: false, error: "query é obrigatório" }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const isSimulated = source === "ai" || source === "groq";

    try {
      let result;
      if (source === "direct") result = await fetchDirect(query, year);
      else if (source === "scraperapi") result = await fetchScraperAPI(query, year);
      else if (source === "groq") result = await fetchGroq(query, year);
      else if (source === "ai") result = await fetchAI(query, year);
      else {
        return new Response(
          JSON.stringify({ success: false, error: `Fonte inválida: ${source}` }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }

      const stats = computeStats(result.complaints || []);
      return new Response(
        JSON.stringify({
          success: true,
          source,
          simulated: isSimulated,
          company_name: result.company_name,
          year: year || null,
          stats,
          complaints: result.complaints || [],
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    } catch (innerErr) {
      const msg = String((innerErr as Error).message || innerErr);
      // NUNCA cair silenciosamente para fontes simuladas quando "direct" falha.
      // Retornamos erro explícito para o frontend orientar o usuário.
      if (source === "direct") {
        return new Response(
          JSON.stringify({
            success: false,
            source,
            error:
              "Não foi possível obter dados reais do Reclame Aqui no momento (provável bloqueio Cloudflare). Tente novamente mais tarde.",
            detail: msg,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      return new Response(
        JSON.stringify({ success: false, source, error: msg }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
  } catch (err) {
    console.error("scrape-reclame-aqui error:", err);
    return new Response(JSON.stringify({ success: false, error: String((err as Error).message || err) }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});


