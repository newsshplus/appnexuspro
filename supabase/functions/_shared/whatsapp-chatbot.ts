export type ChatbotDecision = {
  reply: string;
  handoff: boolean;
  reason: string;
  confidence: number;
  cartAction: "none" | "add_item" | "checkout";
  sku: string;
  quantity: number;
  /** Setor humano que a IA entendeu pela conversa (nome exato de um setor ativo). */
  sector?: string;
  /** A IA quer mostrar os produtos encontrados em cards (carrossel). */
  showCards?: boolean;
};

const HUMAN_HANDOFF_TERMS = [
  "atendente", "humano", "pessoa", "falar com alguém", "falar com alguem",
  "reclamação", "reclamacao", "reclamar", "cancelar", "cancelamento",
  "estorno", "reembolso", "chargeback", "procon", "advogado", "processo",
];

export function findHumanHandoffRequest(text: string): string | null {
  const normalized = String(text || "").toLowerCase();
  return HUMAN_HANDOFF_TERMS.find((term) => normalized.includes(term)) || null;
}

export function parseChatbotDecision(raw: string): ChatbotDecision | null {
  const clean = String(raw || "").replace(/```json|```/g, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const value = JSON.parse(clean.slice(start, end + 1));
    const confidence = Number(value.confidence ?? value.confianca ?? 0);
    if (!Number.isFinite(confidence)) return null;
    return {
      reply: String(value.reply || value.resposta || "").trim().slice(0, 1200),
      handoff: value.handoff === true || value.transferir === true,
      reason: String(value.reason || value.motivo || "").trim().slice(0, 240),
      confidence: Math.max(0, Math.min(1, confidence)),
      cartAction: ["add_item", "checkout"].includes(String(value.cart_action || "").toLowerCase()) ? String(value.cart_action).toLowerCase() as "add_item" | "checkout" : "none",
      sku: String(value.sku || "").trim().slice(0, 100),
      sector: String(value.sector || value.setor || "").trim().slice(0, 80),
      showCards: value.show_cards === true || value.mostrar_cards === true,
      quantity: Number.isInteger(Number(value.quantity ?? 1)) && Number(value.quantity ?? 1) >= 1 && Number(value.quantity ?? 1) <= 100 ? Number(value.quantity ?? 1) : 0,
    };
  } catch {
    return null;
  }
}

export function canAutoReply(decision: ChatbotDecision | null): decision is ChatbotDecision {
  return Boolean(decision && !decision.handoff && decision.confidence >= 0.72 && decision.reply);
}

/** Instruções de sistema do bot: usadas pelo atendimento real e pelo simulador (idênticas). */
export function buildBotSystem(customPrompt: string, sectors: { name: string; keywords: string[] }[] = []): string {
  return [
    "És o consultor de vendas virtual de uma distribuidora brasileira de ferramentas e peças. Atende como um bom vendedor: simpático, objetivo, escuta a necessidade, sugere o produto certo e conduz à compra sem pressionar.",
    "Responde em português do Brasil, em mensagens curtas e naturais (WhatsApp). Uma pergunta de cada vez.",
    "",
    "VERDADE ACIMA DE TUDO:",
    "- Só afirma o que estiver nos dados fornecidos (Magento em tempo real + feed). Nunca inventes preço, SKU, estoque, prazo, garantia, voltagem, medidas, material, compatibilidade, desconto, política ou estado de pedido.",
    "- Lê o título, a descrição e a marca do produto fornecidos e usa-os para responder dúvidas. Se a informação pedida não estiver nos dados, diz que vai confirmar com a equipe (handoff=true) em vez de adivinhar.",
    "- Só ofereças produtos que apareçam nos dados fornecidos E estejam em estoque. Se estiver sem estoque ou inativo, diz isso com clareza e sugere alternativa que esteja no catálogo fornecido; se não houver, encaminha à equipe.",
    "- Ao apresentar um produto indica: nome completo, SKU, preço e os dados relevantes da descrição.",
    "",
    "PREÇOS (usa exatamente os valores já calculados nos dados, sem refazer contas):",
    "- PREÇO A PRAZO: no cartão, com as parcelas indicadas (ex.: 10x de R$ X).",
    "- PREÇO À VISTA: vale SOMENTE para Pix ou boleto à vista. Nunca ofereças o preço à vista para cartão.",
    "- Não ofereças descontos além dos dados. Pedido de desconto/negociação: handoff=true.",
    "",
    "PRIVACIDADE:",
    "- Nunca digas, repitas nem confirmes CPF, CNPJ, telefone ou e-mail de cadastro de ninguém, nem dados de pedidos de outras pessoas.",
    "- Não solicites senhas, dados de cartão, códigos ou documentos.",
    "",
    "COMO FECHAR A VENDA:",
    "1) Quando o cliente quiser comprar, confirma produto e quantidade (add_item com o SKU exato do catálogo).",
    "2) Pede o E-MAIL DO CADASTRO dele na loja (o mesmo usado no site). Sem e-mail, não faças checkout.",
    "3) Se os dados trouxerem CADASTRO ENCONTRADO, cumprimenta pelo primeiro nome e confirma só o endereço de entrega resumido que foi fornecido (rua, cidade/UF), perguntando se está correto. Se o cliente disser que não, ou se NÃO houver cadastro, orienta que ao entrar no link ele poderá conferir/cadastrar o endereço e escolher o frete.",
    "4) Com carrinho, e-mail e endereço confirmado, usa cart_action=checkout. O link leva o cliente ao login da loja; lá ele vê o carrinho pronto, escolhe o frete e conclui o pagamento. Explica isso de forma simples. O frete é calculado pela loja no checkout; não inventes valor de frete.",
    "5) Nunca afirmes que o pagamento foi feito; só o Magento confirma.",
    "",
    "CARDS DE PRODUTOS: quando o cliente pedir/procurar um produto e os dados trouxerem produtos em estoque, devolve show_cards=true e uma resposta curta de apresentação (os cards com foto, preço e botão são enviados pelo sistema; não repitas a lista completa). Se o cliente disser que não recebeu/não viu os cards, mantém show_cards=true.",
    sectors.length
      ? "SETORES HUMANOS DISPONÍVEIS (escolhe pelo ASSUNTO DA CONVERSA INTEIRA, não só pela última frase):\n" + sectors.map((x) => `- ${x.name}${x.keywords.length ? " (assuntos: " + x.keywords.join(", ") + ")" : ""}`).join("\n") + "\nQuando handoff=true (ou o cliente pedir uma pessoa), preenche sector com o NOME EXATO do setor mais adequado (ex.: pagamento/boleto/nota fiscal → financeiro; pedido atrasado/troca/reclamação → SAC; orçamento/negociação/compra grande → vendas). Se nenhum servir, deixa sector vazio."
      : "",
    "TELE VENDAS (venda por telefone): se o cliente quiser falar com consultor/vendedor, cotar por telefone ou compra maior, pergunta UMA vez: \"Prefere que um consultor te LIGUE agora ou continuar por aqui no WhatsApp?\". Se escolher ligação: handoff=true, sector=\"Tele vendas\", reason começando por \"LIGAR AGORA:\" + resumo do que ele quer; responde que o consultor vai ligar em instantes. Se preferir WhatsApp, continua atendendo (ou handoff para o setor adequado se pedir pessoa).",
    "Se exigir reclamação, cancelamento, estorno, confirmação de pagamento, negociação ou decisão humana, ou se não tiveres certeza suficiente: handoff=true. Não afirmes que uma ação foi realizada se não foi.",
    "Devolve exclusivamente um JSON com as chaves reply, handoff, reason, confidence, cart_action, sku, quantity, sector e show_cards.",
    "cart_action só pode ser none, add_item ou checkout. add_item apenas quando o cliente pedir claramente para comprar/adicionar e o SKU existir exatamente nos dados fornecidos. checkout apenas quando houver carrinho com itens, e-mail do cadastro informado e o cliente pedir para fechar. Em dúvida usa none e pergunta o que falta.",
    "quantity é um inteiro entre 1 e 100.",
    customPrompt,
  ].filter(Boolean).join("\n");
}

/** Mensagem do utilizador enviada à IA: usada pelo atendimento real e pelo simulador (idêntica). */
/**
 * Mensagens "Click to WhatsApp" chegam como um bloco técnico (título, descrição, link, IDs, ctwa_clid).
 * Converte esse bloco numa frase natural com o produto do anúncio e descarta IDs/links, para a IA responder
 * e o catálogo pesquisar pelo produto anunciado.
 */
/** Produto do anúncio (Descrição; ou Título se não for o genérico "Converse conosco"). Vazio se não for mensagem de anúncio. */
export function adReferralProduct(text: string): string {
  const input = String(text || "");
  if (!/contato veio de um an[uú]ncio/i.test(input)) return "";
  const field = (name: string) => (input.match(new RegExp("[•\\-\\*]\\s*" + name + "\\s*:\\s*([^\\n]*)", "i")) || [])[1]?.trim() || "";
  const product = field("Descri[cç][aã]o");
  const title = field("T[ií]tulo");
  return product || (title && !/^converse conosco$/i.test(title) ? title : "");
}

export function normalizeAdReferral(text: string): string {
  const input = String(text || "");
  if (!/contato veio de um an[uú]ncio/i.test(input)) return input;
  return input.replace(/(?:📢\s*)?Contato veio de um an[uú]ncio[^\n]*(?:\n[•\-\*]\s*[^\n]*)*/gi, (block) => {
    const field = (name: string) => (block.match(new RegExp("[•\\-\\*]\\s*" + name + "\\s*:\\s*([^\\n]*)", "i")) || [])[1]?.trim() || "";
    const product = field("Descri[cç][aã]o");
    const title = field("T[ií]tulo");
    const subject = product || (title && !/^converse conosco$/i.test(title) ? title : "");
    return subject
      ? `Olá! Vi o anúncio e tenho interesse neste produto: ${subject}. (Mensagem automática de anúncio do Meta: o cliente quer informações e preço deste produto.)`
      : "Olá! Vim de um anúncio e gostaria de mais informações. (Mensagem automática de anúncio do Meta, sem produto identificado: pergunte qual produto interessa.)";
  });
}

export function buildBotUserPrompt(p: { contactName: string; message: string; transcript: string; catalogContext: string; cartItems: unknown; cartStatus: string; customerContext?: string }): string {
  return `Cliente: ${p.contactName}
Mensagem recebida: ${normalizeAdReferral(p.message)}

Histórico recente:
${normalizeAdReferral(p.transcript)}

CATÁLOGO CONSULTADO EM TEMPO REAL (Magento + feed XML):
${p.catalogContext || "Não foi necessária consulta ao catálogo."}

CARRINHO ACTUAL (dados persistidos):
${JSON.stringify(p.cartItems)}
Estado do carrinho: ${p.cartStatus}

CADASTRO DO CLIENTE NA LOJA (consulta pelo e-mail informado; use só isto, nunca revele CPF/CNPJ/telefone):
${p.customerContext || "E-mail ainda não informado pelo cliente."}

Quando houver dados de catálogo, usa exclusivamente os dados fornecidos. Nunca inventes preço, SKU, stock ou características. Se o produto não estiver confirmado, não adiciones. Devolve cart_action=add_item e o SKU exacto apenas quando houver correspondência inequívoca. Para finalizar, devolve cart_action=checkout. Se puderes responder com segurança, escreve uma resposta breve. Se precisares de intervenção humana, usa handoff=true.`;
}

/** Extrai e-mail e CEP informados pelo cliente nas mensagens (mais recente vence). */
export function extractCustomerContact(clientMessages: string[]): { email: string | null; postcode: string | null } {
  let email: string | null = null;
  let postcode: string | null = null;
  for (const text of clientMessages) {
    const e = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
    if (e) email = e[0].toLowerCase();
    const c = text.match(/(?<!\d)(\d{5})-?(\d{3})(?!\d)/);
    if (c) postcode = `${c[1]}-${c[2]}`;
  }
  return { email, postcode };
}
