import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { READ_DOC_PROMPT, docTextFromVision, readCreditDocs } from "../_shared/credit-docs.ts";
import { enforceDecision, evaluateCreditPolicy, mergePolicyConfig, policyPromptBlock } from "../_shared/credit-policy.ts";
import { condenseSniperReport } from "../_shared/sniper-report.ts";
import { resolveAiRoute, type AiRouteConfig } from "../_shared/ai-route.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

const DEFAULT_MODEL = "google/gemini-3-flash-preview";
const LOVABLE_GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY") || "";

// Token limits per model (approximate)
const MODEL_TOKEN_LIMITS: Record<string, number> = {
  "google/gemini-3-flash-preview": 1000000,
  "google/gemini-1.5-flash": 1000000,
  "qwen/qwen3.8-27b": 131072,
  "qwen/qwen3.6-27b": 131072,
  "openai/gpt-oss-120b": 131072,
  "openai/gpt-oss-20b": 131072,
  "llama-3.1-8b-instant": 131072,
  "gemma2-9b-it": 8192,
};

// A API da Groq aceita no maximo 3 imagens POR REQUISICAO (docs: qwen3.8-27b),
// mas usamos 2 para ter margem de seguranca e evitar erros de OTPM.
const MAX_IMAGES_PER_REQUEST = 2;

// Total de imagens aceitas na analise. Acima do limite por requisicao, as
// imagens sao enviadas em lotes e as respostas consolidadas numa unica analise.
const MAX_IMAGES_TOTAL = 6;

// Teto de tokens de ENTRADA por minuto (ITPM) no tier `on_demand` da Groq.
// Estourar isso retorna HTTP 413 com `code: rate_limit_exceeded`, e nao e um
// problema de payload: e Orcamento de tokens. Precisa ser considerado no
// dimensionamento do prompt, e nao so depois do erro.
const GROQ_ITPM_LIMIT = Number(Deno.env.get("SCORE_VISION_ITPM_LIMIT") || 7000);

// Custo aproximado de uma imagem em tokens de entrada, ja considerando o
// redimensionamento que o provider faz antes de tokenizar.
const IMAGE_INPUT_TOKENS = 1100;

// Folga de seguranca sobre o ITPM: cobre variacoes do tokenizer e a sobra das
// chamadas de consolidacao.
const ITPM_HEADROOM = 0.75;

// Intervalo entre lotes. Sem isso as chamadas caem todas na mesma janela de
// 1 minuto do ITPM e a ultima sempre estoura o teto.
const BATCH_SPACING_MS = 22_000;

const GROQ_PREFIX_NAME = "groq/";

/** Teto padrao de tokens de resposta na analise de score (a grade pode sobrescrever). */
const DEFAULT_SCORE_MAX_TOKENS = 8192;

function estimateTokens(text: string): number {
  // Rough estimation: 1 token ≈ 4 characters for Portuguese
  return Math.ceil(text.length / 4);
}

function truncateToTokenLimit(text: string, maxTokens: number): string {
  const estimatedTokens = estimateTokens(text);
  if (estimatedTokens <= maxTokens) return text;
  // Truncate proportionally
  const ratio = maxTokens / estimatedTokens;
  const newLength = Math.floor(text.length * ratio * 0.9); // 90% safety margin
  return text.slice(0, newLength) + "\n\n[...TRUNCADO POR LIMITE DE TOKENS...]";
}

// Alguns gateways (9router) respondem em SSE ("data: {...}") mesmo sem stream.
async function readChatCompletion(response: Response): Promise<any> {
  const raw = await response.text();
  try {
    return JSON.parse(raw);
  } catch {
    let content = "";
    for (const line of raw.split("\n")) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const data = t.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      try {
        const choice = JSON.parse(data).choices?.[0];
        content += choice?.delta?.content ?? choice?.message?.content ?? "";
      } catch { /* ignora chunk invalido */ }
    }
    if (!content) throw new Error(`Resposta da IA em formato inesperado: ${raw.slice(0, 200)}`);
    return { choices: [{ message: { content } }] };
  }
}

/** Divide as imagens em lotes de no maximo `size` itens. */
function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Marcador do bloco de instrucoes no prompt. Tudo que vem DEPOIS deste
// marcador e o formato de saida e precisa sobreviver a truncamento: cortar o
// prompt pelo inicio apagaria as instrucoes e a IA deixaria de devolver o
// relatorio estruturado.
const PROMPT_INSTRUCTIONS_MARKER = "## INSTRUÇÕES DE ANÁLISE";

// Mesmo com instrucao, alguns modelos devolvem tabelas Markdown. A tela nao as
// renderiza, entao viram frases corridas aqui.
function humanizeAnalysis(text: string): string {
  const out: string[] = [];
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu;
  for (const raw of String(text || '').replace(emoji, '').split('\n')) {
    const line = raw.trim();
    if (/^[-_*=|:\s]{3,}$/.test(line)) continue;
    if (!line.includes('|')) {
      out.push(raw);
      continue;
    }
    const cells = line
      .split('|')
      .map((c) => c.trim())
      .filter((c) => c && !/^:?-{2,}:?$/.test(c));
    if (cells.length > 0) out.push(cells.join(' — '));
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// Prompt padrao do analista (editavel no Admin: Configuracoes > Prompt: Analise de Credito).
// Formato estruturado em Markdown simples (titulos, marcadores e lista numerada): a tela renderiza com ReactMarkdown.
// Tabelas continuam proibidas porque o ReactMarkdown da tela nao renderiza GFM.
const DEFAULT_CREDIT_ANALYST_PROMPT = `Você é um analista de crédito sênior. Faça uma análise técnica rigorosa da solicitação de crédito do cliente informado, submetendo os dados a um crivo severo e priorizando sempre as evidências dos documentos anexados sobre as estimativas do sistema. O texto é lido pela equipe do financeiro e pela diretoria: precisa ser objetivo, fundamentado em fatos e terminar com uma decisão clara.

## Estrutura obrigatória da resposta (use exatamente estes títulos, nesta ordem)
Comece com um parágrafo curto de abertura (2 a 3 linhas) dizendo que se trata da análise técnica da solicitação de crédito do cliente, citando o nome/razão social, e que os dados foram avaliados priorizando os documentos anexados sobre as estimativas do sistema.

## Pontos Chave da Análise
Lista com marcadores. Cada marcador começa com um rótulo em negrito e dois-pontos, seguido da explicação com números, datas e a fonte (nome do documento e página quando houver). Cubra, quando houver dado:
- **Score Real vs. Estimado**: score do bureau nos anexos (referência principal) contra a estimativa do sistema; diga qual pesou e o que significa o risco de inadimplência informado.
- **Tempo de Maturação**: data de fundação e anos de mercado.
- **Saúde Cadastral**: protestos, cheques sem fundo, REFIN, PEFIN, ações judiciais, recuperação judicial, execuções fiscais, restrições dos sócios.
- **Alavancagem vs. Capital Social**: valor solicitado dividido pelo capital social e pelo faturamento/porte comprovado.
- **Qualidade do Atendimento (Reclame Aqui)**: quantidade e tipo das reclamações e o que isso sinaliza sobre a organização da empresa.
- **Documentos Anexos**: um marcador por documento relevante, citando o arquivo pelo nome e o que ele mostra (valores, datas, saldos, contradições).
- **Operação Solicitada**: entrada (percentual e valor), valor a prazo, parcelas e prazo total frente à política comercial.
Inclua somente os marcadores para os quais exista informação; se algo importante faltar, escreva um marcador dizendo o que não consta e como isso muda a conclusão.

## Riscos e Oportunidades
Lista com marcadores em negrito: os principais riscos (cada um com o motivo e o impacto) e as oportunidades ou mitigadores (entrada, colateral, histórico, objeto financiado).

## Geração de Cenários
Três marcadores, nesta ordem: **Melhor Caso**, **Pior Caso** e **Caso Base**, cada um com 2 a 3 frases concretas sobre este cliente.

## Recomendações Estratégicas
Lista numerada (1., 2., 3....) de ações práticas: garantias adicionais (aval dos sócios citando os nomes quando constarem), validação da entrada antes da liberação, prazo e parcelamento permitidos pela política, documentos a solicitar e monitoramento de bureau.

## Conclusão Geral
Um parágrafo com a síntese dos fatos que pesaram. Termine com a decisão em uma linha própria, em negrito e caixa alta, escolhendo exatamente uma destas: **APROVADO**, **APROVADO COM RESSALVAS**, **EM ATENÇÃO** (faltam documentos ou informações para decidir) ou **REPROVADO**. Quando for APROVADO COM RESSALVAS ou EM ATENÇÃO, escreva logo depois, em uma ou duas frases, as condições exatas para liberar.

## Postura e estilo
- Use somente dados reais fornecidos (cadastro, documentos anexos, bureaus, dossiê, Reclame Aqui). Cite números, datas e fontes. Nunca invente número; se faltar informação, diga.
- Quando houver documento de bureau (Serasa, SPC, Boa Vista) nos anexos, o score do documento vale mais do que a estimativa do sistema.
- Cruze as fontes: faturamento declarado x extratos x balanços; idade da empresa x capital social x valor pedido; reclamações x histórico de pagamento.
- Pesam forte: protestos e restrições, execuções fiscais, recuperação judicial ou falência, empresa recente, capital incompatível com o valor, sócios com restrição, documentos que não batem entre si, reputação ruim em cobrança.
- Postura prudente: diante de dúvida relevante, prefira entrada maior, prazo menor ou garantia a aprovar sem ressalvas.
- Português do Brasil, frases diretas, tom profissional e firme. Sem emojis, sem tabelas, sem barras verticais, sem mencionar que é uma IA.`;

// Prompt salvo no Admin so vale se seguir o formato estruturado (contem "Pontos Chave da Análise").
// Prompts antigos (texto corrido, "analista de banco" etc.) sao substituidos pelo padrao acima.
const isLegacyCreditPrompt = (p: string) => !/Pontos Chave da Análise/i.test(p);

// Regras de pagamento padrao (editaveis no Admin: Configuracoes > Regras de pagamento do Score).
const DEFAULT_CREDIT_PAYMENT_RULES = `Modalidades de pagamento nas vendas (definidas em reunião com a diretoria):

1. Faturamento para pessoa física não está mais disponível na empresa.
2. Faturamento para CNPJ: somente valores acima de R$ 5.000,00, com prazo de pagamento de 30/60 dias e entrada inicial obrigatória.
3. Faturamento para CNPJ com valores entre R$ 5.001,00 e R$ 20.000,00: prazo de pagamento de 30/60/90 dias, também com entrada.
4. Faturamento para CNPJ com valores acima de R$ 10.001,00: prazo avaliado caso a caso, podendo ser 30/60/90/120 dias, com entrada.
5. As condições de pagamento por cartão permanecem inalteradas, seguindo as mesmas regras previamente estabelecidas.
6. Não há desconto na entrada referente ao valor à vista, pois todo o faturamento é realizado a prazo.
7. As condições à vista permanecem inalteradas, seguindo as mesmas políticas anteriormente estabelecidas.`;

// Anexado sempre ao final do prompt: vale mesmo que o prompt salvo no Admin diga outra coisa.
function buildMandatoryRules(grantor: string): string {
  return `## REGRAS OBRIGATÓRIAS (valem mesmo que as instruções acima digam outra coisa)
0. Quem é quem: ${grantor} é a empresa que está CONCEDENDO o crédito (a vendedora/fornecedora). Ela NUNCA é o objeto da análise: não avalie as finanças, a saúde ou o risco de ${grantor}, não a rejeite e não use documentos dela contra o cliente. O que você analisa é o CLIENTE, ou seja, o CNPJ/CPF informado em "Cliente analisado" (quem receberia o prazo). Orçamentos, propostas, pedidos e e-mails emitidos por ${grantor} servem só para entender o que está sendo vendido, o valor e as condições. Editais, pregões e documentos de licitação mostram que o cliente é comprador e qual o objeto; leia-os para entender a operação.
1. Formato: siga a estrutura do prompt (abertura, Pontos Chave da Análise, Riscos e Oportunidades, Geração de Cenários, Recomendações Estratégicas, Conclusão Geral) usando títulos "##", marcadores com rótulo em negrito e lista numerada. É PROIBIDO usar tabelas, barras verticais, linhas de traços, emojis e semáforos de cor.
2. A decisão vai no fim, na Conclusão Geral, em uma linha própria em negrito e caixa alta: APROVADO, APROVADO COM RESSALVAS, EM ATENÇÃO ou REPROVADO. Em APROVADO COM RESSALVAS e EM ATENÇÃO, diga as condições para liberar. Todo o texto anterior deve sustentar essa decisão.
3. Score: o score do Serasa (ou SPC/Boa Vista) encontrado nos anexos é a referência principal. O score estimado pelo sistema é a segunda opinião: compare os dois, diga se divergem e qual pesou na decisão. Se não houver bureau nos anexos, diga isso com clareza, trate o score do sistema como estimativa de menor confiança e peça o relatório.
4. Entrada e prazo: sempre analise o percentual e o valor da entrada, o valor que fica a prazo, o número de parcelas e o prazo total pedidos. Diga se a entrada é suficiente para o risco do cliente e se o prazo cabe na política comercial.
5. Se a operação pedida não for permitida pela política (por exemplo valor abaixo do piso para faturamento a prazo, prazo acima do máximo da faixa, entrada ausente ou pessoa física), a decisão NÃO pode ser APROVADO nem APROVADO COM RESSALVAS. Diga qual regra foi violada e apresente a contraproposta que a política permite (valor, entrada e prazo), ou REPROVADO se não houver saída.
6. A política comercial acima É a política da empresa e deve ser aplicada sempre. Nunca escreva que a política não foi fornecida.
7. Falta de documento do cliente não é motivo para REPROVADO nem para nota zero. Nunca invente score, nota, faturamento ou qualquer valor: diga o que não consta e peça o que falta (relatório Serasa, balanço, extratos, contrato social etc.), classificando como EM ATENÇÃO (condicionada à entrega do que falta). Reprove apenas por fatos concretos: restrições, score baixo, processos graves ou política violada sem alternativa.
8. Se o cliente for órgão ou entidade pública (prefeitura, universidade, autarquia, estado), não exija balanço nem DRE e não aplique critérios de empresa privada. Avalie o risco de recebimento: nota de empenho emitida antes da entrega, dotação orçamentária, histórico de atraso de pagamento e necessidade de contrato, e informe as condições de pagamento da política.
9. Cobertura obrigatória: sua análise precisa usar os dados do sistema (cadastro, composição do score do sistema, Reclame Aqui, dossiê) E todos os documentos anexos, citando cada arquivo pelo nome e o que ele mostra (valores, datas, saldos, restrições, contradições). Nunca ignore os anexos nem os dados do sistema. Se um anexo estiver ilegível ou não puder ser lido, diga qual.
10. O cliente analisado é SEMPRE o documento informado em "Cliente analisado". Se os anexos tratarem de outra pessoa ou empresa (por exemplo, o edital é de uma entidade diferente da consultada), avise isso com clareza logo no início, diga a quem os anexos parecem pertencer e não misture os dados. Documentos de licitação, empenho e contrato firmados com ${grantor} fazem parte da análise do cliente: mostram o objeto, o valor e o prazo da compra.
11. Resultado do motor de regras: o bloco "RESULTADO DO MOTOR DE REGRAS" é calculado pelo sistema e prevalece. Nunca decida acima do teto informado, cite as regras violadas e as exceções autorizadas, e liste os documentos a solicitar quando houver.
12. Informações externas (dossiê, consulta cadastral, Reclame Aqui): cite a fonte e a data da consulta ao usá-las. A ausência de resultado nessas consultas NÃO prova que não existam processos, dívidas, protestos ou restrições; escreva "não localizado na consulta" e nunca "não existe". Capital social é valor registrado, não dinheiro em caixa.
13. Divergências: quando dois documentos ou fontes se contradisserem (QSA x contrato social, endereço, atividade, CNPJ, faturamento x extrato, score do bureau x estimado), liste exatamente o que não coincide, de qual documento (nome e página, quando houver) veio cada informação e como isso pesa na decisão.`;
}

function buildPaymentPolicyBlock(rules: string): string {
  return `## POLÍTICA COMERCIAL DE PAGAMENTO (regras internas da empresa; prevalecem sobre qualquer sugestão genérica)
${rules}

Como aplicar: no trecho de condições de pagamento do seu texto, diga em prosa, de forma natural, em qual regra a operação se enquadra (pelo tipo de documento e pelo valor solicitado), qual o prazo máximo permitido, se exige entrada e se o pedido (entrada, parcelas, forma de pagamento) está de acordo. Se o pedido violar a política (por exemplo, faturamento para pessoa física ou CNPJ abaixo do piso), diga isso com clareza e explique ao financeiro o que fazer. Quando duas faixas se sobrepuserem, aplique a mais restritiva e avise que vale conferir com a diretoria. Nunca invente condições que não estejam na política.`;
}

// Teste de visao do 9Router: o admin envia uma imagem e uma pagina de PDF de
// exemplo (geradas no navegador) e confere se o modelo leu os codigos.
async function runVisionSelfTest(s: Record<string, string>, body: any): Promise<Response> {
  const json = (payload: unknown) =>
    new Response(JSON.stringify(payload), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const key = s.ninerouter_key;
  const url = s.ninerouter_url;
  if (!key || !url) {
    return json({ ok: false, error: "9Router não configurado: preencha URL e chave em Admin > IA > 9Router e salve." });
  }

  const parsed = extractProviderModel(body.model);
  const model = parsed?.provider === "ninerouter"
    ? parsed.modelId
    : String(body.model || "").replace(/^(9router|ninerouter)\//i, "").trim() || "gemini/gemini-2.5-flash";

  const images: string[] = (Array.isArray(body.images) ? body.images : [])
    .filter((img: unknown) => typeof img === "string" && img.startsWith("data:"))
    .slice(0, 4);
  if (images.length === 0) return json({ ok: false, error: "Nenhuma imagem de teste recebida." });

  const question = `Você recebeu ${images.length} anexos de teste. O anexo 1 é uma IMAGEM e o anexo 2 é uma PÁGINA DE PDF. Leia os dois e responda SOMENTE com um JSON, sem texto extra, neste formato:
{"imagem":{"codigo":"<código escrito na imagem>","cor_retangulo":"<cor do retângulo>"},"pdf":{"codigo":"<código do documento no PDF>","total":"<valor total em reais>"}}`;

  const startedAt = Date.now();
  try {
    const resp = await fetch(`${url.replace(/\/+$/, "")}/chat/completions`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        messages: [{
          role: "user",
          content: [
            { type: "text", text: question },
            ...images.map((img) => ({ type: "image_url", image_url: { url: img } })),
          ],
        }],
        max_tokens: 400,
        stream: false,
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text().catch(() => "");
      return json({ ok: false, model, status: resp.status, latency_ms: Date.now() - startedAt, error: errText.slice(0, 500) });
    }

    const data = await readChatCompletion(resp);
    const raw: string = data.choices?.[0]?.message?.content || "";
    let answer: unknown = null;
    const match = raw.match(/\{[\s\S]*\}/);
    if (match) {
      try { answer = JSON.parse(match[0]); } catch { /* resposta fora do formato: o cliente mostra o texto bruto */ }
    }
    return json({ ok: true, model, latency_ms: Date.now() - startedAt, raw, answer });
  } catch (err) {
    return json({ ok: false, model, latency_ms: Date.now() - startedAt, error: err instanceof Error ? err.message : String(err) });
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Trunca o BLOCO DE DADOS do prompt preservando as instrucoes de saida.
 * O volume fica no dossie profundo, no Reclame Aqui e no texto dos PDFs, que
 * sao as partes grandes; o formato de saida nunca pode ser cortado.
 */
function truncatePromptPreservingInstructions(prompt: string, maxTokens: number): string {
  if (estimateTokens(prompt) <= maxTokens) return prompt;

  const splitIndex = prompt.indexOf(PROMPT_INSTRUCTIONS_MARKER);
  if (splitIndex === -1) {
    return truncateToTokenLimit(prompt, maxTokens);
  }

  const dataBlock = prompt.slice(0, splitIndex);
  const instructions = prompt.slice(splitIndex);
  const instructionTokens = estimateTokens(instructions);
  // O bloco de dados fica com o que sobrar do orcamento, com folga para o
  // marcador de truncamento e para a consolidacao.
  const dataBudget = Math.max(300, maxTokens - instructionTokens - 40);

  return `${truncateToTokenLimit(dataBlock, dataBudget)}\n\n${instructions}`;
}

/**
 * Orcamento de tokens de entrada de UMA requisicao, ja descontando as imagens
 * que acompanharem a chamada. Sem isso o provider responde 413 por ITPM.
 */
function inputTokenBudget(imageCount: number): number {
  const total = Math.floor(GROQ_ITPM_LIMIT * ITPM_HEADROOM);
  return Math.max(600, total - imageCount * IMAGE_INPUT_TOKENS);
}

// Modelos Groq com suporte a VISÃO (imagens/PDFs).
const GROQ_VISION_MODELS = new Set([
  "qwen/qwen3.8-27b",
  "qwen/qwen3.6-27b",
]);

// Modelos descontinuadOS na Groq -> substitutos atuais.
// Referencia: https://console.groq.com/docs/deprecations
const GROQ_MODEL_ALIASES: Record<string, string> = {
  // Llama 4 Scout: descontinuado em 17/07/2026
  "meta-llama/llama-4-scout-17b-16e-instruct": "qwen/qwen3.8-27b",
  "meta-llama/llama-4-maverick-17b-128e-instruct": "qwen/qwen3.8-27b",
  // Llama 3.2 vision: descontinuado em 14/04/2025
  "llama-3.2-90b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-90b-vision-preview": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision": "qwen/qwen3.8-27b",
  "llama-3.2-11b-vision-preview": "qwen/qwen3.8-27b",
  // Llama 3.3 / Mixtral: descontinuado em 14/04/2025
  "llama-3.3-70b-specdec": "qwen/qwen3.8-27b",
  "llama-3.3-70b-versatile": "openai/gpt-oss-120b",
  "mixtral-8x7b-32768": "openai/gpt-oss-120b",
  // Qwen 3 32B: descontinuado em 17/07/2026
  "qwen/qwen3-32b": "qwen/qwen3.8-27b",
};

// Fallback usado quando a API de modelos da Groq nao pode ser consultada.
const GROQ_VALID_MODELS = new Set([
  "qwen/qwen3.8-27b",
  "qwen/qwen3.6-27b",
  "openai/gpt-oss-120b",
  "openai/gpt-oss-20b",
  "llama-3.1-8b-instant",
  "gemma2-9b-it",
]);

const DEFAULT_SCORE_MODEL = "openai/gpt-oss-120b";

/**
 * Prompt de extracao usado nos lotes de imagem. Precisa ser CURTO: cada lote
 * e uma chamada separada e todas caem na mesma janela de ITPM. O prompt
 * analitico completo (~1,5k tokens) aqui estoura o limite sozinho.
 */
const OCR_BATCH_SYSTEM_PROMPT =
  "Voce e um OCR de documentos financeiros brasileiros (Serasa, SPC, Boa Vista, "
  + "balancos, extratos, CT-e, notas fiscais). Transcreva com fidelidade os dados "
  + "visiveis nas imagens. Para cada documento informe: tipo, orgao emissor, "
  + "periodo/competencia, CNPJ e os principais numeros (faturamento, receita, "
  + "lucro, dividas, endors, garantia, limites, indices, score bureaus). "
  + "Cite datas e valores exatamente como aparecem. Nao invente dados ausentes e "
  + "nao emita recomendacao, veredito nem analise estrategica: responda so com os "
  + "dados extraidos, em Markdown enxuto.";

// Nomes de modelo corrompidos por traduccao/autocomplete (ex: "groq/a plataforma/a plataformaoss-120b")
const CORRUPTED_MODEL_PATTERN = /plataforma|cchaveftokens|\\n|\\t|undefined|null/i;

function extractProviderModel(rawModel?: string): { provider: 'groq' | 'lovable' | 'ninerouter'; modelId: string } | null {
  if (!rawModel || typeof rawModel !== "string") return null;
  const trimmed = rawModel.trim();
  if (!trimmed || CORRUPTED_MODEL_PATTERN.test(trimmed)) {
    console.warn(`[analyze-credit-score] Modelo invalido ignorado: "${rawModel}"`);
    return null;
  }

  const separatorIndex = trimmed.indexOf("/");
  const provider = (separatorIndex === -1 ? "groq" : trimmed.slice(0, separatorIndex)).toLowerCase();
  const modelId = separatorIndex === -1 ? trimmed : trimmed.slice(separatorIndex + 1);
  if (!modelId) return null;

  if (provider === "groq") {
    return { provider: "groq", modelId: GROQ_MODEL_ALIASES[modelId] || modelId };
  }
  // "9router/PDFImagens" ou "ninerouter/modelo" → provider ninerouter
  if (provider === "9router" || provider === "ninerouter") {
    return { provider: "ninerouter", modelId };
  }
  if (provider === "google" || provider === "gemini") {
    return { provider: "lovable", modelId: `${provider}/${modelId}` };
  }
  return { provider: "lovable", modelId: trimmed };
}

const DEFAULT_SCORE_VISION_MODEL = "qwen/qwen3.8-27b";

// Fonte da verdade: modelos realmente disponiveis na conta, via API da Groq.
// Evita a classe de bug "modelo descontinuado" sem depender de lista hardcoded.
let groqAvailableModelsCache: Set<string> | null = null;
let groqAvailableModelsFetchedAt = 0;
const GROQ_MODELS_TTL_MS = 10 * 60 * 1000;

async function getAvailableGroqModels(groqKey: string): Promise<Set<string> | null> {
  if (!groqKey) return null;
  const now = Date.now();
  if (groqAvailableModelsCache && now - groqAvailableModelsFetchedAt < GROQ_MODELS_TTL_MS) {
    return groqAvailableModelsCache;
  }

  try {
    const response = await fetch("https://api.groq.com/openai/v1/models", {
      headers: { Authorization: `Bearer ${groqKey}`, "Content-Type": "application/json" },
    });
    if (!response.ok) {
      console.warn(`[analyze-credit-score] Nao foi possivel listar modelos da Groq (${response.status})`);
      return null;
    }

    const payload = await response.json();
    const ids = new Set<string>(
      (payload?.data || []).map((m: any) => String(m?.id || "").trim()).filter(Boolean)
    );

    if (ids.size > 0) {
      groqAvailableModelsCache = ids;
      groqAvailableModelsFetchedAt = now;
      console.log(`[analyze-credit-score] ${ids.size} modelos disponiveis na Groq`);
    }
    return ids;
  } catch (err) {
    console.error("[analyze-credit-score] Erro ao listar modelos da Groq:", err);
    return null;
  }
}

function isModelUsable(modelId: string, available: Set<string> | null): boolean {
  if (available) return available.has(modelId);
  return GROQ_VALID_MODELS.has(modelId);
}

function resolveGroqModelId(rawModel?: string, defaultModel: string = DEFAULT_SCORE_MODEL, available: Set<string> | null = null): string {
  const parsed = extractProviderModel(rawModel);
  if (!parsed || parsed.provider !== "groq") return defaultModel;
  // Aplica alias ANTES de verificar disponibilidade: modelos descontinuados
  // podem ainda aparecer na listagem da Groq mas retornam 404 ao serem usados.
  const resolvedId = GROQ_MODEL_ALIASES[parsed.modelId] || parsed.modelId;
  if (isModelUsable(resolvedId, available)) return resolvedId;

  const reason = available ? "nao esta disponivel nesta conta" : "fora da lista valida";
  console.warn(`[analyze-credit-score] Modelo Groq ${resolvedId} ${reason}, usando ${defaultModel}`);
  return defaultModel;
}

// Limite de Output Tokens Por Minuto (OTPM) no tier on_demand da Groq.
// A Groq conta os max_tokens SOLICITADOS, nao os gerados. Se pedirmos 5000
// e o limite e 1000, a chamada falha com 429 mesmo antes de gerar qualquer token.
const GROQ_OTPM_CAPS: Record<string, number> = {
  "qwen/qwen3.8-27b": 900,  // OTPM on_demand = 1000; usamos 900 como margem
  "qwen/qwen3.6-27b": 900,
};

function resolveMaxTokens(modelId: string, cap?: number): number {
  const otpmCap = GROQ_OTPM_CAPS[modelId];
  const limit = MODEL_TOKEN_LIMITS[modelId];
  const ceiling = cap && cap > 0 ? cap : 5000;
  // OTPM cap tem prioridade absoluta para modelos qwen na Groq
  if (otpmCap) return Math.min(ceiling, otpmCap);
  if (!limit) return Math.min(ceiling, 5000);
  return Math.min(ceiling, Math.max(1024, Math.floor(limit * 0.2)));
}

async function executeLLMTask(
  sb: any,
  category: 'vision_ocr' | 'fast_analysis' | 'deep_reasoning',
  messages: any[],
  clientModel?: string,
  systemSettings?: Record<string, string>,
  maxTokensCap?: number,
  preferredRoute?: AiRouteConfig
) {
  const groqKey = systemSettings?.groq_api_key;
  const nineRouterKey = systemSettings?.ninerouter_key;
  const nineRouterUrl = systemSettings?.ninerouter_url;
  const clientParsed = extractProviderModel(clientModel);
  const availableGroqModels = groqKey ? await getAvailableGroqModels(groqKey) : null;

  const { data: registryModels } = await sb
    .from('ai_model_registry')
    .select('*')
    .eq('category', category)
    .eq('is_active', true)
    .order('is_free', { ascending: false });

  const modelsToTry: Array<{ model_id: string; provider: string; _apiUrl?: string; _apiKey?: string; _originalId?: string }> = (registryModels || [])
    .map((m: any) => {
      const originalId = m.model_id;
      const resolvedId = m.provider === 'groq' ? (GROQ_MODEL_ALIASES[originalId] || originalId) : originalId;
      return { model_id: resolvedId, provider: m.provider, _originalId: originalId };
    })
    .filter((m: { model_id: string; provider: string }) => {
      if (m.provider !== "groq") return true;
      return isModelUsable(m.model_id, availableGroqModels);
    });

  // Modelo solicitado pelo cliente tem prioridade, aplicando alias para nao
  // usar modelos descontinuados que ainda aparecem na listagem da Groq.
  if (clientParsed && clientParsed.provider === "groq" && groqKey) {
    const resolvedClientId = GROQ_MODEL_ALIASES[clientParsed.modelId] || clientParsed.modelId;
    if (isModelUsable(resolvedClientId, availableGroqModels)) {
      if (!modelsToTry.some((m) => m.model_id === resolvedClientId)) {
        modelsToTry.unshift({ model_id: resolvedClientId, provider: "groq" });
      }
    }
  }

  // 9router: para visao, insere NO INICIO (sem limite de imagens por request);
  // para texto, insere no final como fallback do Groq.
  if (nineRouterKey && nineRouterUrl) {
    const nineRouterBase = nineRouterUrl.replace(/\/+$/, "");
    // Prioridade: modelo do clientModel ("9router/PDFImagens") > rota > padrão
    // ai-route.ts retorna provider="9router" (nao "ninerouter"), tratamos os dois.
    const clientNineModel = clientParsed?.provider === "ninerouter" ? clientParsed.modelId : null;
    const routeIsNine = preferredRoute?.provider === "ninerouter" || preferredRoute?.provider === "9router";
    const nineRouterModel = clientNineModel
      || (routeIsNine && preferredRoute?.model ? preferredRoute.model : null)
      || "gemini/gemini-2.5-flash";
    if (!modelsToTry.some((m) => m._apiUrl?.includes(nineRouterBase))) {
      const nineRouterEntry = {
        model_id: nineRouterModel,
        provider: "ninerouter",
        _apiUrl: `${nineRouterBase}/chat/completions`,
        _apiKey: nineRouterKey,
      };
      if (category === 'vision_ocr') {
        modelsToTry.unshift(nineRouterEntry);
        console.log(`[analyze-credit-score] 9router adicionado como PRIMEIRO para visao: ${nineRouterModel}`);
      } else {
        modelsToTry.push(nineRouterEntry);
        console.log(`[analyze-credit-score] 9router adicionado como fallback: ${nineRouterModel}`);
      }
    }
  }

  // Analise de score com anexos exige modelo COM VISAO.
  // Garante que o primeiro modelo Groq da lista suporte imagem.
  if (category === 'vision_ocr' && groqKey) {
    let visionModel = DEFAULT_SCORE_VISION_MODEL;
    if (availableGroqModels && !availableGroqModels.has(visionModel)) {
      const discovered = [...availableGroqModels].filter((id) => GROQ_VISION_MODELS.has(id));
      if (discovered.length > 0) {
        visionModel = discovered[0];
        console.log(`[analyze-credit-score] vision_ocr: usando modelo com visao descoberto: ${visionModel}`);
      }
    }

    const firstGroqIndex = modelsToTry.findIndex((m) => m.provider === "groq");
    const firstGroqSupportsVision =
      firstGroqIndex === -1 || GROQ_VISION_MODELS.has(modelsToTry[firstGroqIndex].model_id);

    if (!firstGroqSupportsVision) {
      modelsToTry.splice(firstGroqIndex === -1 ? 0 : firstGroqIndex, 0, {
        model_id: visionModel,
        provider: "groq",
      });
      console.log(`[analyze-credit-score] vision_ocr: priorizando modelo com visao ${visionModel}`);
    }
  }

  for (const modelConfig of modelsToTry) {
    if (!LOVABLE_API_KEY && modelConfig.provider === "lovable") continue;
    if (modelConfig.provider === "groq" && !groqKey) continue;
    if (modelConfig.provider === "ninerouter" && !nineRouterKey) continue;

    try {
      const apiUrl = modelConfig._apiUrl
        || (modelConfig.provider === 'groq'
          ? "https://api.groq.com/openai/v1/chat/completions"
          : LOVABLE_GATEWAY_URL);

      const apiKey = modelConfig._apiKey
        || (modelConfig.provider === 'groq' ? groqKey : LOVABLE_API_KEY);

      const response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: modelConfig.model_id,
          messages,
          max_tokens: resolveMaxTokens(modelConfig.model_id),
          stream: false,
        }),
      });

      if (response.ok) return response;

      const errText = await response.text().catch(() => "");
      console.warn(`[analyze-credit-score] Modelo ${modelConfig.model_id} (${modelConfig.provider}) falhou (${response.status}): ${errText.slice(0, 200)}`);

      if (modelConfig.provider === 'groq' && (response.status === 404 || response.status === 400)) {
        const idToDisable = (modelConfig as any)._originalId || modelConfig.model_id;
        await sb.from('ai_model_registry').update({ is_active: false }).eq('model_id', idToDisable);
        console.warn(`[analyze-credit-score] Desativando modelo no registry: ${idToDisable}`);
      }

      // 429/413 na Groq: tenta 9router antes de abortar
      if (modelConfig.provider === 'groq' && (response.status === 429 || response.status === 413)) {
        console.warn(`[analyze-credit-score] Rate limit Groq (${response.status}), continuando para proximo provider...`);
        continue;
      }

      // Erros de cota/credito nao melhoram de modelo: aborta imediatamente.
      if (response.status === 402 || response.status === 401) {
        return response;
      }
    } catch (err) {
      console.error(`[analyze-credit-score] Erro ao chamar modelo ${modelConfig.model_id}:`, err);
    }
  }

  // Fallback final: Groq quando nao ha chave Next, senao gateway
  if (!LOVABLE_API_KEY && groqKey) {
    const fallbackModel = resolveGroqModelId(
      category === 'vision_ocr' ? undefined : clientModel,
      category === 'vision_ocr' ? DEFAULT_SCORE_VISION_MODEL : DEFAULT_SCORE_MODEL,
      availableGroqModels
    );
    return fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: { "Authorization": `Bearer ${groqKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: fallbackModel, messages, max_tokens: resolveMaxTokens(fallbackModel) }),
    });
  }

  return fetch(LOVABLE_GATEWAY_URL, {
    method: "POST",
    headers: { "Authorization": `Bearer ${LOVABLE_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: DEFAULT_MODEL, messages, max_tokens: resolveMaxTokens(DEFAULT_MODEL) }),
  });
}


Deno.serve(withAuth("user", async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    

    const body = await req.json();
    const {
      document_type,
      document_number,
      score,
      result_data,
      deep_scan_data,

      requested_amount,
      entry_percentage,
      payment_method,
      installments,
      attachment_count,
      attachment_names,
      score_factors,
      images, // base64 images array
      document_extracts: rawDocumentExtracts,
      model: clientModel,
      reclame_aqui_data,
    } = body;

    // Relatórios do Sniper Buscas chegam com dados pessoais de funcionários: condensa antes de usar/enviar à IA.
    const document_extracts = Array.isArray(rawDocumentExtracts)
      ? rawDocumentExtracts.map((x: unknown) => condenseSniperReport(String(x || "")))
      : rawDocumentExtracts;

    const hasVisualAttachments = Array.isArray(images) && images.some((img) => typeof img === "string" && img.startsWith("data:"));
    const hasDocumentExtracts = Array.isArray(document_extracts) && document_extracts.some((extract) => String(extract || "").trim().length > 0);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseKey);

    const { data: settingsData } = await supabase.from("system_settings").select("key, value").in("key", ["ai_model", "score_ai_model", "groq_api_key", "grok_api_key", "openai_api_key", "gemini_api_key", "ninerouter_key", "ninerouter_url"]);
    const s: Record<string, string> = {};
    (settingsData || []).forEach((r: any) => { s[r.key] = r.value; });
    applyEnvSecrets(s);

    if (body.test_mode === "vision") {
      return await runVisionSelfTest(s, body);
    }

    if (!LOVABLE_API_KEY && !s.groq_api_key) {
      throw new Error("Nenhuma IA configurada: cadastre a chave da Groq em Configurações.");
    }

    // Grade do Admin (aba IA): caso de uso "Análise de Imagens / OCR".
    // Fornece provider, modelo e teto de tokens definidos pelo administrador.
    const route = await resolveAiRoute(supabase, "images", `${GROQ_PREFIX_NAME}${DEFAULT_SCORE_VISION_MODEL}`);
    const routeCap = route.maxTokens || DEFAULT_SCORE_MAX_TOKENS;
    console.log(
      `[analyze-credit-score] rota images -> provider=${route.provider} model=${route.model} max_tokens=${routeCap}`
    );

    // Lê um documento em imagem (Serasa, QSA ou orçamento) antes da análise e devolve texto para as regras.
    if (body.mode === "read_document") {
      const pages = (Array.isArray(images) ? images : []).filter((x: unknown) => typeof x === "string" && x.startsWith("data:image/")).slice(0, MAX_IMAGES_PER_REQUEST);
      const reply = (payload: unknown) => new Response(JSON.stringify(payload), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      if (!pages.length) return reply({ text: "", error: "Nenhuma imagem recebida." });
      const r = await executeLLMTask(supabase, "vision_ocr", [{ role: "user", content: [{ type: "text", text: READ_DOC_PROMPT }, ...pages.map((url: string) => ({ type: "image_url", image_url: { url } }))] }], clientModel, s, 1200, route);
      if (!r.ok) return reply({ text: "", error: r.status === 429 ? "A IA atingiu o limite de uso. Tente em 1 minuto." : "A IA não conseguiu ler o arquivo agora." });
      const match = String((await readChatCompletion(r)).choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").match(/\{[\s\S]*\}/);
      let text = ""; try { text = match ? docTextFromVision(JSON.parse(match[0])) : ""; } catch { /* resposta fora do formato */ }
      return reply({ text, error: text ? undefined : "Não encontrei dados de crédito legíveis neste arquivo." });
    }

    const { data: promptRows, error: promptError } = await supabase
      .from("system_settings")
      .select("key, value")
      .in("key", ["prompt_credit_analysis", "prompt_credit_payment_rules", "credit_grantor_name", "credit_grantor_cnpj", "credit_policy_config"]);
    if (promptError) console.warn("Failed to fetch credit analysis prompts:", promptError.message);
    const promptMap: Record<string, string> = {};
    (promptRows || []).forEach((r: any) => { promptMap[r.key] = r.value; });

    const savedPrompt = promptMap.prompt_credit_analysis?.trim() || "";
    const analystPrompt = savedPrompt && !isLegacyCreditPrompt(savedPrompt) ? savedPrompt : DEFAULT_CREDIT_ANALYST_PROMPT;
    const paymentRules = promptMap.prompt_credit_payment_rules?.trim() || DEFAULT_CREDIT_PAYMENT_RULES;
    const grantorName = promptMap.credit_grantor_name?.trim() || "HF Multiferramentas";
    const grantorCnpj = (promptMap.credit_grantor_cnpj || "15718511000110").replace(/\D/g, "");
    if (grantorCnpj && String(document_number || "").replace(/\D/g, "") === grantorCnpj) {
      return new Response(JSON.stringify({
        code: "grantor_selected",
        error: `O documento informado é o da própria ${grantorName}, que é quem concede o crédito.`,
        analysis: `**Documento consultado é o da própria ${grantorName}**\n\nA ${grantorName} é a empresa que concede o crédito e não é analisada aqui. Consulte o CNPJ ou CPF do cliente que está pedindo aprovação (por exemplo, a UNIOESTE) e anexe os documentos dele. Depois é só rodar a análise de novo.`,
      }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const systemPrompt = `${analystPrompt}

${buildPaymentPolicyBlock(paymentRules)}

${buildMandatoryRules(grantorName)}`;

    const normalizedDocumentExtracts = Array.isArray(document_extracts)
      ? document_extracts
          .map((extract, index) => `### Documento ${index + 1}\n${String(extract || "").slice(0, 5000)}`)
          .join("\n\n")
          .slice(0, 20000)
      : "";

    const amountNum = Number(requested_amount) || 0;
    const entryPct = Number(entry_percentage) || 0;
    const entryValue = (amountNum * entryPct) / 100;
    const financedValue = amountNum - entryValue;
    const installmentCount = Number(installments) || 1;
    const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

    // Motor de regras determinístico: define o teto da decisão; a IA só escreve o parecer dentro dele.
    let policyConfigRaw: unknown = null;
    try { policyConfigRaw = promptMap.credit_policy_config ? JSON.parse(promptMap.credit_policy_config) : null; } catch { /* usa o padrão */ }
    const { data: excRows } = await supabase.from("credit_policy_exceptions")
      .select("rule_code, reason, authorized_by_email")
      .eq("document_number", String(document_number || "").replace(/\D/g, ""))
      .gt("expires_at", new Date().toISOString());
    const exceptions = (excRows || []).map((e: any) => ({ code: e.rule_code, by: e.authorized_by_email || "administrador", reason: e.reason }));
    const extractTexts = Array.isArray(document_extracts) ? document_extracts.map((x: unknown) => String(x || "")) : [];
    const inRange = (v: unknown, max: number) => (v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) <= max ? Number(v) : null);
    const checked = body.confirmed_bureau || {};
    const docs = readCreditDocs({
      systemCnpj: String(document_number || ""), grantorCnpj, texts: extractTexts, amount: amountNum,
      partners: Array.isArray((result_data as any)?.qsa) ? (result_data as any).qsa.map((q: any) => String(q?.nome_socio || q?.nome || "")).filter(Boolean) : [],
      confirmed: { score: inRange(checked.score, 1000), limit: inRange(checked.limit, 1e9), restrictions: typeof checked.restrictions === "boolean" ? checked.restrictions : null },
    });
    const policy = evaluateCreditPolicy({
      documentType: String(document_type || ""),
      amount: amountNum,
      entryPct,
      installments: installmentCount,
      systemScore: Number.isFinite(Number(score)) ? Number(score) : null,
      bureauScore: docs.bureauScore,
      bureauLimit: docs.bureauLimit,
      hasRestrictions: docs.restrictions,
      docChecks: docs.docChecks,
      docAlerts: docs.docAlerts,
      availableLimit: inRange(body.available_limit, 1e9),
      openedAt: (result_data as any)?.data_inicio_atividade || null,
      capital: Number((result_data as any)?.capital_social) || null,
      exceptions,
    }, mergePolicyConfig(policyConfigRaw));

    const cadastral = (() => {
      const r: any = result_data || {};
      const pick: Record<string, unknown> = {};
      const keys = ['razao_social', 'nome_fantasia', 'cnpj', 'cpf', 'nome', 'descricao_situacao_cadastral', 'data_situacao_cadastral', 'motivo_situacao_cadastral', 'data_inicio_atividade', 'capital_social', 'porte', 'natureza_juridica', 'cnae_fiscal', 'cnae_fiscal_descricao', 'uf', 'municipio', 'bairro', 'opcao_pelo_simples', 'opcao_pelo_mei', 'situacao_especial', 'regime_tributario'];
      for (const k of keys) { if (r[k] !== undefined && r[k] !== null && r[k] !== '') pick[k] = r[k]; }
      if (Array.isArray(r.qsa)) pick.socios = r.qsa.slice(0, 12).map((q: any) => ({ nome: q.nome_socio || q.nome, qualificacao: q.qualificacao_socio || q.qualificacao, entrada: q.data_entrada_sociedade }));
      if (Array.isArray(r.cnaes_secundarios)) pick.cnaes_secundarios = r.cnaes_secundarios.slice(0, 6).map((c: any) => c.descricao || c);
      return JSON.stringify(pick);
    })();
    const factorsText = Array.isArray(score_factors) && score_factors.length ? score_factors.map((x: string) => `- ${x}`).join('\n') : 'Composição não informada pelo sistema.';
    const namesText = Array.isArray(attachment_names) && attachment_names.length ? attachment_names.map((n: string) => `- ${n}`).join('\n') : 'Nenhum arquivo anexado.';

    const promptText = `## Empresa que concede o crédito (NÃO é o analisado)
- ${grantorName}

## Cliente analisado (quem receberia o crédito)
- Tipo: ${document_type?.toUpperCase()}
- Documento: ${document_number}
- Score ESTIMADO pelo sistema: ${score}/1000. Este é o score secundário. Se houver relatório do Serasa/SPC/Boa Vista nos anexos, o score DO DOCUMENTO é o principal: use-o como referência, compare com esta estimativa e explique qualquer divergência.
${document_type === "cnpj" ? `
- Razão Social: ${result_data?.razao_social || "N/A"}
- Nome Fantasia: ${result_data?.nome_fantasia || "N/A"}
- Situação: ${result_data?.descricao_situacao_cadastral || "N/A"}
- Abertura: ${result_data?.data_inicio_atividade || "N/A"}
- Capital Social: R$ ${(result_data?.capital_social || 0).toLocaleString("pt-BR")}
- Porte: ${result_data?.porte || "N/A"}
- Natureza Jurídica: ${result_data?.natureza_juridica || "N/A"}
` : ""}

${policyPromptBlock(policy)}

## DATA DA CONSULTA
- Consulta realizada em ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}.

## DADOS DO SISTEMA (cadastro e composição do score do sistema)
- Cadastro: ${cadastral}
- Como o score do sistema foi composto:
${factorsText}

## ANEXOS ENVIADOS (cada um deve ser analisado pelo nome)
${namesText}

## Operação Solicitada
- Valor: R$ ${(requested_amount || 0).toLocaleString("pt-BR")}
- Entrada: ${entryPct}% (${brl(entryValue)})
- Valor que fica a prazo: ${brl(financedValue)} em ${installmentCount} parcela(s) de aproximadamente ${brl(financedValue / installmentCount)}
- Pagamento: ${payment_method || "N/A"}
- Parcelas: ${installments || 1}x
- Documentos anexados: ${attachment_count || 0}
- Anexos visuais enviados nesta requisição: ${hasVisualAttachments ? "SIM" : "NÃO"}
- Texto extraído dos PDFs disponível: ${hasDocumentExtracts ? "SIM" : "NÃO"}

${normalizedDocumentExtracts ? `## TEXTO EXTRAÍDO DOS PDFs\n${normalizedDocumentExtracts}\n` : ""}

## DADOS COMPLEMENTARES (DOSSIÊ PROFUNDO)
${deep_scan_data ? JSON.stringify(deep_scan_data) : "Nenhuma informação adicional encontrada na varredura profunda."}
 
 ## RECLAMAÇÕES RECENTES (RECLAME AQUI)
 ${reclame_aqui_data ? JSON.stringify(reclame_aqui_data) : "Nenhuma reclamação recente encontrada."}
 
## INSTRUÇÕES DE ANÁLISE
Escreva a análise técnica seguindo a estrutura obrigatória definida nas instruções do sistema (abertura; Pontos Chave da Análise; Riscos e Oportunidades; Geração de Cenários com Melhor Caso, Pior Caso e Caso Base; Recomendações Estratégicas numeradas; Conclusão Geral com a decisão final em negrito e caixa alta).
- Baseie-se nos dados reais acima e nos anexos; cite números, datas e fontes (nome do documento e página quando houver). Não invente informação ausente: diga o que faltou e como isso pesa na decisão.
- Reclamações sobre vendas a crédito para terceiros ou problemas de cobrança pesam de forma especial.
- Aplique a política comercial de pagamento ao valor solicitado (R$ ${(requested_amount || 0).toLocaleString("pt-BR")}, documento ${document_type?.toUpperCase() || "N/A"}) e diga se a operação pedida (entrada, parcelas, forma de pagamento) está dentro dela; nas Recomendações, apresente a condição que a política permite.
- Cubra obrigatoriamente: o que o sistema mostra do cliente (cadastro, composição do score do sistema, Reclame Aqui e dossiê); o que cada documento anexo mostra, citando cada arquivo pelo nome; o score do bureau dos anexos contra o score do sistema; a relação entre valor pedido, capital social e porte; e a entrada e o prazo frente à política. Se algo não existir, diga que não existe.
- Seja específico para esta empresa; nada de texto genérico.`;

const receivedImageCount = Array.isArray(images) ? images.length : 0;
    const validImages = (images && Array.isArray(images) ? images : [])
      .filter((img: any) => typeof img === "string" && img.startsWith("data:"))
      .slice(0, MAX_IMAGES_TOTAL);

    if (validImages.length < receivedImageCount) {
      console.warn(
        `[analyze-credit-score] ${receivedImageCount} imagens recebidas, processando as primeiras ${MAX_IMAGES_TOTAL}`
      );
    }

    // Tokens do prompt de sistema entram no orcamento de entrada de TODAS as
    // chamadas. Sem descontar isso, o prompt final estoura o ITPM sozinho.
    const systemTokens = estimateTokens(systemPrompt);
    const textBudgetNoImages = Math.max(800, inputTokenBudget(0) - systemTokens);
    const promptForAnalysis = (reserveTokens = 0) =>
      truncatePromptPreservingInstructions(
        promptText,
        Math.max(600, textBudgetNoImages - reserveTokens)
      );

    const category = hasVisualAttachments ? 'vision_ocr' : 'deep_reasoning';

    let response: Response | undefined;

    if (validImages.length === 0) {
      const messages = [
        { role: "system", content: systemPrompt },
        { role: "user", content: promptForAnalysis() },
      ];
      response = await executeLLMTask(supabase, category, messages, clientModel, s, routeCap, route);
    } else {
      // ---------------------------------------------------------------
      // Caminho 1: 9router disponivel → chamada UNICA com todas as imagens.
      // Modelos Gemini/Claude no 9router suportam muitas imagens sem batching.
      // Se o 9router falhar, cai no Caminho 2 (batching Groq) abaixo.
      // ---------------------------------------------------------------
      const nineRouterKey = s.ninerouter_key;
      const nineRouterUrl = s.ninerouter_url;
      let nineRouterSucceeded = false;

      if (nineRouterKey && nineRouterUrl) {
        const nineRouterBase = nineRouterUrl.replace(/\/+$/, "");
        const nineRouterApiUrl = `${nineRouterBase}/chat/completions`;
        // Modelo de visao: prioriza "9router/XXX" do clientModel (score_ai_model),
        // depois a rota "images" configurada pelo admin, depois o padrao.
        const clientParsedForImg = extractProviderModel(clientModel);
        const clientNineModelForImg = clientParsedForImg?.provider === "ninerouter" ? clientParsedForImg.modelId : null;
        const routeImgIsNine = route?.provider === "ninerouter" || route?.provider === "9router";
        const nineRouterModel = clientNineModelForImg
          || (routeImgIsNine && route?.model ? route.model : null)
          || "gemini/gemini-2.5-flash";

        console.log(
          `[analyze-credit-score] 9router: enviando ${validImages.length} imagens em chamada unica via ${nineRouterModel}`
        );

        const imgContent: any[] = [
          {
            type: "text",
            text: `${truncatePromptPreservingInstructions(promptText, 14000)}\n\n---\nSeguem ${validImages.length} páginas do dossiê anexado (documentos do cliente). Extraia os dados reais delas e use-os na análise.`,
          },
          ...validImages.map((img: string) => ({ type: "image_url", image_url: { url: img } })),
        ];

        // Tenta uma lista de modelos no 9router ate um funcionar.
        // Se o combo configurado (ex: PDFImagens) estiver usando um modelo
        // descontinuado internamente, o 9router repassa o 404 da Groq.
        // Nesse caso tentamos gemini/gemini-2.5-flash diretamente.
        const nineRouterModelsToTry = nineRouterModel !== "gemini/gemini-2.5-flash"
          ? [nineRouterModel, "gemini/gemini-2.5-flash"]
          : ["gemini/gemini-2.5-flash"];

        for (const tryModel of nineRouterModelsToTry) {
          try {
            console.log(
              `[analyze-credit-score] 9router: tentando ${tryModel} com ${validImages.length} imagens`
            );
            const nineResp = await fetch(nineRouterApiUrl, {
              method: "POST",
              headers: {
                "Authorization": `Bearer ${nineRouterKey}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                model: tryModel,
                messages: [
                  { role: "system", content: systemPrompt },
                  { role: "user", content: imgContent },
                ],
                max_tokens: routeCap || DEFAULT_SCORE_MAX_TOKENS,
                stream: false,
              }),
            });

            if (nineResp.ok) {
              response = nineResp;
              nineRouterSucceeded = true;
              console.log(`[analyze-credit-score] 9router: sucesso com ${tryModel}`);
              break;
            }

            const errText = await nineResp.text().catch(() => "");
            console.warn(
              `[analyze-credit-score] 9router/${tryModel} falhou (${nineResp.status}): ${errText.slice(0, 200)}`
            );
            // Se o erro nao e de modelo (ex: 429 rate limit), nao tenta outro modelo
            const isModelError = /model_not_found|does not exist|model.*not.*found/i.test(errText);
            if (!isModelError) break;
          } catch (err) {
            console.error(`[analyze-credit-score] 9router/${tryModel} erro de rede:`, err);
            break;
          }
        }

        if (!nineRouterSucceeded) {
          console.warn(`[analyze-credit-score] 9router indisponivel — usando batching Groq`);
        }
      }

      // ---------------------------------------------------------------
      // Caminho 2: sem 9router (ou 9router falhou) → batching Groq.
      // Groq aceita max MAX_IMAGES_PER_REQUEST imagens e tem limite de ITPM;
      // usa OCR_BATCH_SYSTEM_PROMPT (curto) nos lotes e consolida no final.
      // ---------------------------------------------------------------
      if (!nineRouterSucceeded) {
        const batches = chunk(validImages, MAX_IMAGES_PER_REQUEST);
        const batchNotes: string[] = [];

        console.log(
          `[analyze-credit-score] Groq batching: ${validImages.length} imagens em ${batches.length} `
          + `lote(s) de ${MAX_IMAGES_PER_REQUEST}`
        );

        for (let i = 0; i < batches.length; i++) {
          if (i > 0) {
            console.log(
              `[analyze-credit-score] aguardando ${BATCH_SPACING_MS}ms antes do lote ${i + 1} (ITPM)`
            );
            await sleep(BATCH_SPACING_MS);
          }

          const from = i * MAX_IMAGES_PER_REQUEST + 1;
          const to = from + batches[i].length - 1;
          const batchPrompt = `Paginas ${from}-${to} de ${validImages.length} do dossie do solicitante. `
            + `Extraia os dados financeiros visiveis seguindo as instrucoes do sistema.`;

          const content: any[] = [{ type: "text", text: batchPrompt }];
          for (const img of batches[i]) {
            content.push({ type: "image_url", image_url: { url: img } });
          }

          const batchResponse = await executeLLMTask(
            supabase,
            category,
            [
              { role: "system", content: OCR_BATCH_SYSTEM_PROMPT },
              { role: "user", content },
            ],
            clientModel,
            s,
            routeCap,
            route
          );

          if (!batchResponse.ok) {
            response = batchResponse;
            break;
          }

          const batchData = await readChatCompletion(batchResponse);
          const note = batchData.choices?.[0]?.message?.content || "";
          batchNotes.push(
            `### Paginas ${from}-${to}\n\n${truncateToTokenLimit(note, 900)}`
          );
        }

        if (!response) {
          await sleep(BATCH_SPACING_MS);

          const notesText = batchNotes.join("\n\n");
          const consolidation =
            `${promptForAnalysis(estimateTokens(notesText))}\n\n---\n\n`
            + `AS IMAGENS FORAM ENVIADAS EM ${batches.length} LOTE(S) DEVIDO AO LIMITE DE `
            + `${MAX_IMAGES_PER_REQUEST} IMAGENS POR REQUISICAO DA API. `
            + `Abaixo estao os dados EXTRAIDOS de cada lote de paginas. `
            + `Reduza tudo numa unica analise final coerente, cruzando com o dossie e as `
            + `reclamacoes. Atencao: nao some valores que representem o mesmo documento `
            + `em lotes diferentes.\n\n${notesText}`;

          console.log(
            `[analyze-credit-score] consolidando ${batchNotes.length} lote(s), `
            + `~${estimateTokens(consolidation) + systemTokens} tokens de entrada`
          );

          response = await executeLLMTask(
            supabase,
            'deep_reasoning',
            [
              { role: "system", content: systemPrompt },
              { role: "user", content: consolidation },
            ],
            clientModel,
            s,
            routeCap,
            route
          );
        }
      }
    }



    if (!response) throw new Error("A IA não retornou uma resposta para a análise.");
    if (!response.ok) {
      const errText = await response.text();
      // Handle billing/credit errors gracefully
      if (response.status === 402) {
        return new Response(JSON.stringify({
          analysis: "⚠️ **Serviço de IA temporariamente indisponível**\n\nO sistema de inteligência artificial está sem créditos no momento. Por favor, entre em contato com o administrador para recarregar os créditos de IA.\n\nEnquanto isso, os dados básicos do score e do solicitante permanecem disponíveis acima para análise manual.",
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (response.status === 401) {
        return new Response(JSON.stringify({
          code: "unauthorized",
          analysis: "⚠️ **Serviço de IA não autorizado**\n\nA chave de API parece inválida ou expirada. Revise a configuração no painel admin.",
        }), {
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (response.status === 429 || (response.status === 413 && /rate_limit_exceeded|tokens/i.test(errText))) {
        return new Response(JSON.stringify({
          code: "rate_limit",
          error: errText.slice(0, 300),
          analysis: "⚠️ **Limite de uso da IA atingido**\n\nO provider restringe o volume de tokens por minuto na sua conta e a análise passou do teto. Aguarde cerca de 1 minuto e clique em **Analisar com IA** novamente.\n\nPara analyses com muitos anexos, reduza o número de páginas ou divida o envio.",
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (response.status === 404) {
        console.error(`[analyze-credit-score] Nenhum modelo disponivel (404): ${errText.slice(0, 300)}`);
        return new Response(JSON.stringify({
          code: "no_model",
          error: "Nenhum modelo de IA disponível. Verifique o modelo selecionado em Configurações > IA e a chave da Groq.",
          analysis: "⚠️ **Nenhum modelo de IA disponível**\n\nO modelo configurado não existe ou não está acessível. Ajuste o modelo na aba **IA** do Admin (ex.: `groq/qwen/qwen3.8-27b`) e confirme que a chave da Groq está cadastrada.",
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      if (response.status === 400) {
        console.error(`[analyze-credit-score] Rejeicao do provider (400): ${errText.slice(0, 300)}`);
        return new Response(JSON.stringify({
          code: "bad_request",
          error: `O provider de IA rejeitou a requisição: ${errText.slice(0, 300)}`,
          analysis: "⚠️ **O modelo de IA recusou a requisição**\n\nVerifique se o modelo selecionado aceita imagem (visão) e se as páginas anexadas estão legíveis.",
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      throw new Error(`AI API error [${response.status}]: ${errText.slice(0, 500)}`);
    }


    const aiData = await readChatCompletion(response);
    const rawAnalysis = humanizeAnalysis(aiData.choices?.[0]?.message?.content || "") || "Análise não disponível";
    const enforced = rawAnalysis === "Análise não disponível"
      ? { analysis: rawAnalysis, decision: policy.maxDecision, adjusted: false }
      : enforceDecision(rawAnalysis, policy);
    const analysis = enforced.analysis;

    return new Response(JSON.stringify({ analysis, decision: enforced.decision, decision_adjusted: enforced.adjusted, policy }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : "Unknown error";
    console.error("Credit score analysis error:", msg);

    // Retorna status 200 para evitar que o frontend quebre recebendo falha na
    // Edge Function. O `code` permite ao front distinguir a causa real.
    return new Response(JSON.stringify({
      code: "unknown",
      analysis: `⚠️ **Falha na Análise de IA**\n\nNão foi possível processar a avaliação no momento.\n\n**Detalhe Técnico:** ${msg}`,
      error: msg,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
