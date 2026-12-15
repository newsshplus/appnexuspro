import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const LOVABLE_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY")!;

type CadastralData = {
  razao_social: string | null;
  nome_fantasia: string | null;
  cnpj: string | null;
  situacao_cadastral: string | null;
  data_abertura: string | null;
  capital_social: number | null;
  natureza_juridica: string | null;
  socios: Array<{ nome: string; qualificacao?: string }>;
  fonte: "brasilapi" | "receitaws" | null;
  // Localização e contato cadastrados na Receita (permitem ver a empresa no mapa).
  logradouro?: string | null; numero?: string | null; complemento?: string | null; bairro?: string | null;
  cidade?: string | null; uf?: string | null; cep?: string | null;
  telefone?: string | null; email?: string | null; porte?: string | null;
  cnae_fiscal?: string | null; cnae_fiscal_descricao?: string | null;
};

const EMPTY_CADASTRAL: CadastralData = {
  razao_social: null,
  nome_fantasia: null,
  cnpj: null,
  situacao_cadastral: null,
  data_abertura: null,
  capital_social: null,
  natureza_juridica: null,
  socios: [],
  fonte: null,
};

function formatCnpj(cnpj: string): string {
  const c = cnpj.replace(/\D/g, "").padStart(14, "0");
  return `${c.slice(0, 2)}.${c.slice(2, 5)}.${c.slice(5, 8)}/${c.slice(8, 12)}-${c.slice(12, 14)}`;
}

async function fetchBrasilAPI(cnpj: string): Promise<CadastralData | null> {
  try {
    const r = await fetch(`https://brasilapi.com.br/api/cnpj/v1/${cnpj}`);
    if (!r.ok) return null;
    const d = await r.json();
    if (!d || !d.cnpj) return null;
    return {
      razao_social: d.razao_social ?? null,
      nome_fantasia: d.nome_fantasia ?? null,
      cnpj: formatCnpj(String(d.cnpj)),
      situacao_cadastral: d.descricao_situacao_cadastral ?? null,
      data_abertura: d.data_inicio_atividade ?? null,
      capital_social: d.capital_social != null ? Number(d.capital_social) : null,
      natureza_juridica: d.natureza_juridica ?? null,
      socios: Array.isArray(d.qsa)
        ? d.qsa.map((s: any) => ({
            nome: s.nome_socio ?? s.nome ?? "",
            qualificacao: s.qualificacao_socio ?? s.codigo_qualificacao_socio ?? undefined,
          })).filter((s: any) => s.nome)
        : [],
      fonte: "brasilapi",
      logradouro: [d.descricao_tipo_de_logradouro, d.logradouro].filter(Boolean).join(" ").trim() || null,
      numero: d.numero ?? null,
      complemento: d.complemento || null,
      bairro: d.bairro ?? null,
      cidade: d.municipio ?? null,
      uf: d.uf ?? null,
      cep: d.cep ? String(d.cep).replace(/\D/g, "") : null,
      telefone: d.ddd_telefone_1 ? String(d.ddd_telefone_1) : null,
      email: d.email ? String(d.email).toLowerCase() : null,
      porte: d.porte ?? d.descricao_porte ?? null,
      cnae_fiscal: d.cnae_fiscal != null ? String(d.cnae_fiscal) : null,
      cnae_fiscal_descricao: d.cnae_fiscal_descricao ?? null,
    };
  } catch {
    return null;
  }
}

async function fetchReceitaWS(cnpj: string): Promise<{ data: CadastralData | null; rateLimited: boolean }> {
  try {
    const r = await fetch(`https://receitaws.com.br/v1/cnpj/${cnpj}`);
    if (r.status === 429) return { data: null, rateLimited: true };
    if (!r.ok) return { data: null, rateLimited: false };
    const d = await r.json();
    if (!d || d.status === "ERROR" || !d.cnpj) return { data: null, rateLimited: false };
    return {
      data: {
        razao_social: d.nome ?? null,
        nome_fantasia: d.fantasia ?? null,
        cnpj: d.cnpj ?? null,
        situacao_cadastral: d.situacao ?? null,
        data_abertura: d.abertura ?? null,
        capital_social: d.capital_social ? Number(String(d.capital_social).replace(/\./g, "").replace(",", ".")) : null,
        natureza_juridica: d.natureza_juridica ?? null,
        socios: Array.isArray(d.qsa)
          ? d.qsa.map((s: any) => ({ nome: s.nome ?? "", qualificacao: s.qual ?? undefined })).filter((s: any) => s.nome)
          : [],
        fonte: "receitaws",
        logradouro: d.logradouro || null,
        numero: d.numero || null,
        complemento: d.complemento || null,
        bairro: d.bairro || null,
        cidade: d.municipio || null,
        uf: d.uf || null,
        cep: d.cep ? String(d.cep).replace(/\D/g, "") : null,
        telefone: d.telefone || null,
        email: d.email ? String(d.email).toLowerCase() : null,
        porte: d.porte || null,
        cnae_fiscal: d.atividade_principal?.[0]?.code ? String(d.atividade_principal[0].code).replace(/\D/g, "") : null,
        cnae_fiscal_descricao: d.atividade_principal?.[0]?.text || null,
      },
      rateLimited: false,
    };
  } catch {
    return { data: null, rateLimited: false };
  }
}

async function lookupCadastral(cleanCnpj: string): Promise<{ data: CadastralData; error?: string }> {
  if (!cleanCnpj || cleanCnpj.length !== 14) {
    return { data: EMPTY_CADASTRAL, error: "CNPJ inválido" };
  }
  const brasil = await fetchBrasilAPI(cleanCnpj);
  if (brasil) return { data: brasil };
  const receita = await fetchReceitaWS(cleanCnpj);
  if (receita.data) return { data: receita.data };
  if (receita.rateLimited) {
    return { data: EMPTY_CADASTRAL, error: "ReceitaWS atingiu o limite de requisições (429). Tente novamente em instantes." };
  }
  return { data: EMPTY_CADASTRAL, error: "Dados cadastrais não encontrados nas fontes públicas gratuitas (BrasilAPI/ReceitaWS)." };
}

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { cnpj, razao_social, type, cadastralOnly } = await req.json();
    if (!cnpj && !razao_social) throw new Error("CNPJ or Razão Social is required");

    const cleanCnpj = cnpj ? String(cnpj).replace(/\D/g, "") : "";

    // 1) Busca cadastral real e gratuita (BrasilAPI → ReceitaWS)
    const { data: cadastral, error: cadastralError } = await lookupCadastral(cleanCnpj);
    const cadastraisEncontrados = cadastral.fonte !== null;

    const empresaNome = cadastral.razao_social || razao_social || (cleanCnpj ? `CNPJ ${formatCnpj(cleanCnpj)}` : "Empresa");

    if (cadastralOnly) {
      return new Response(JSON.stringify({ cadastral }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // 2) Análise de crédito qualitativa via IA — SEM inventar números financeiros
    //    A IA apenas devolve pontos positivos/atenção baseados no que foi informado.
    //    Score, faturamento, ativos etc. NÃO são gerados pela IA.
    const credit_assessment: {
      score: number | null;
      positive_points: string[];
      attention_points: string[];
      observacao: string;
    } = {
      score: null,
      positive_points: [],
      attention_points: [],
      observacao: cadastraisEncontrados
        ? "Score numérico não disponível em fontes gratuitas. Avaliação qualitativa baseada em dados cadastrais públicos."
        : "Dados insuficientes para avaliação de crédito.",
    };

    if (cadastraisEncontrados) {
      try {
        const prompt = `Você é um analista de crédito. Com base APENAS nos dados cadastrais reais abaixo, gere uma avaliação QUALITATIVA (sem inventar números).
NÃO invente faturamento, score numérico, ativos ou dívidas. Se algo não estiver nos dados, NÃO cite.

Dados cadastrais reais (fonte: ${cadastral.fonte}):
${JSON.stringify(cadastral, null, 2)}

Retorne APENAS JSON no formato:
{
  "positive_points": ["texto curto baseado em fatos dos dados"],
  "attention_points": ["texto curto baseado em fatos dos dados"]
}`;

        const response = await fetch(LOVABLE_GATEWAY_URL, {
          method: "POST",
          headers: { Authorization: `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model: "google/gemini-2.0-flash-exp",
            messages: [
              { role: "system", content: "Responda APENAS com JSON puro. Nunca invente dados numéricos." },
              { role: "user", content: prompt },
            ],
            temperature: 0.1,
          }),
        });
        if (response.ok) {
          const aiData = await response.json();
          const content = aiData?.choices?.[0]?.message?.content?.trim() || "";
          const jsonMatch = content.match(/\{[\s\S]*\}/);
          if (jsonMatch) {
            const parsed = JSON.parse(jsonMatch[0]);
            credit_assessment.positive_points = Array.isArray(parsed.positive_points) ? parsed.positive_points : [];
            credit_assessment.attention_points = Array.isArray(parsed.attention_points) ? parsed.attention_points : [];
          }
        }
      } catch (e) {
        console.error("AI qualitative assessment failed:", e);
      }
    }

    const result: Record<string, unknown> = {
      empresa_identificada: {
        razao_social: cadastral.razao_social || razao_social || null,
        nome_fantasia: cadastral.nome_fantasia,
        cnpj: cadastral.cnpj || (cleanCnpj ? formatCnpj(cleanCnpj) : null),
        confirmado: cadastraisEncontrados,
      },
      cadastral,
      credit_assessment,
      // Campos que a IA gerava fictícios foram REMOVIDOS.
      // financial_data e reclame_aqui não são preenchidos aqui:
      //  - Dados financeiros reais não estão disponíveis via APIs gratuitas.
      //  - Reclame Aqui deve ser buscado pela função scrape-reclame-aqui (source="direct").
      financial_data: [],
      reclame_aqui: null,
      data_status: {
        cadastrais_encontrados: cadastraisEncontrados,
        fonte_cadastral: cadastral.fonte,
        mensagem: cadastralError || null,
      },
    };

    // Info: type e razao_social continuam aceitos para compatibilidade, mas
    // a análise agora é sempre baseada em dados cadastrais reais.
    void type;

    return new Response(JSON.stringify(result), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
