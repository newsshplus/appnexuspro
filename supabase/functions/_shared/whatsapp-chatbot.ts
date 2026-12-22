export type ChatbotDecision = {
  reply: string;
  handoff: boolean;
  reason: string;
  confidence: number;
  cartAction: "none" | "add_item" | "set_quantity" | "remove_item" | "checkout" | "waitlist";
  sku: string;
  quantity: number;
  /** Setor humano que a IA entendeu pela conversa (nome exato de um setor ativo). */
  sector?: string;
  /** A IA quer mostrar os produtos encontrados em cards (carrossel). */
  showCards?: boolean;
};

// Palavras inteiras e em contexto: "suporta o peso de uma pessoa" e "processo de solda" são dúvidas de produto, não pedido de atendente.
const HUMAN_HANDOFF_RULES: [string, RegExp][] = [
  ["atendente", /\batendentes?\b/],
  ["humano", /\b(?:atendimento|atendente|falar|ser|um|uma|com)\s+(?:\S+\s+)?human[oa]\b|^\s*human[oa]\s*[.!?]*$/],
  ["pessoa", /\b(?:falar|fala|conversar|atendid[oa]|atendimento|chama|chamar|passa|passar|transfere|transferir)\b.{0,20}\bpessoa\b|\bpessoa\s+(?:real|de verdade)\b/],
  ["vendedor", /\b(?:falar|fala|conversar|chama|chamar|passa|passar|transfere|transferir|quero|queria|preciso de|preciso)\b.{0,20}\b(?:vendedor|vendedora|consultor|consultora)\b/],
  ["falar com alguém", /\bfalar com algu[eé]m\b/],
  ["reclamação", /\breclama(?:cao|ção|coes|ções|r)\b/],
  ["cancelamento", /\bcancel(?:ar|a|e|ei|em|amento)\b/],
  ["estorno", /\bestorn\w*\b/],
  ["reembolso", /\breembols\w*\b/],
  ["chargeback", /\bchargeback\b/],
  ["procon", /\bprocon\b/],
  ["advogado", /\badvogad[oa]\b/],
  ["processo", /\b(?:abrir|abro|entrar com|entro com|mover|meter)\b.{0,15}\bprocesso\b|\bprocessar\s+(?:voc[eê]s?|a loja|a empresa)\b/],
];

export function findHumanHandoffRequest(text: string): string | null {
  // "\b" do JavaScript não entende acento: compara sem acentos.
  const normalized = String(text || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  return HUMAN_HANDOFF_RULES.find(([, re]) => re.test(normalized))?.[0] || null;
}

export function parseChatbotDecision(raw: string): ChatbotDecision | null {
  const clean = String(raw || "").replace(/```json|```/g, "").trim();
  const start = clean.indexOf("{");
  const end = clean.lastIndexOf("}");
  if (start < 0) return null;
  try {
    if (end <= start) throw new Error("json cortado");
    const value = JSON.parse(clean.slice(start, end + 1));
    const confidence = Number(value.confidence ?? value.confianca ?? 0);
    if (!Number.isFinite(confidence)) return null;
    return {
      reply: String(value.reply || value.resposta || "").trim().slice(0, 1200),
      handoff: value.handoff === true || value.transferir === true,
      reason: String(value.reason || value.motivo || "").trim().slice(0, 240),
      confidence: Math.max(0, Math.min(1, confidence)),
      cartAction: ["add_item", "set_quantity", "remove_item", "checkout", "waitlist"].includes(String(value.cart_action || "").toLowerCase()) ? String(value.cart_action).toLowerCase() as ChatbotDecision["cartAction"] : "none",
      sku: String(value.sku || "").trim().slice(0, 100),
      sector: String(value.sector || value.setor || "").trim().slice(0, 80),
      showCards: value.show_cards === true || value.mostrar_cards === true,
      quantity: Number.isInteger(Number(value.quantity ?? 1)) && Number(value.quantity ?? 1) >= 1 && Number(value.quantity ?? 1) <= 100 ? Number(value.quantity ?? 1) : 0,
    };
  } catch {
    // JSON cortado/ inválido: salva o texto de "reply" para não mostrar JSON cru ao cliente (confiança baixa → o real encaminha).
    const m = clean.match(/"(?:reply|resposta)"\s*:\s*"((?:[^"\\]|\\.)*)/);
    if (!m) return null;
    let text = m[1];
    try { text = JSON.parse(`"${m[1]}"`); } catch { text = m[1].replace(/\\n/g, "\n").replace(/\\"/g, '"'); }
    return { reply: String(text).trim().slice(0, 1200), handoff: false, reason: "Resposta do modelo veio incompleta.", confidence: 0.5, cartAction: "none", sku: "", sector: "", showCards: false, quantity: 0 };
  }
}

export function canAutoReply(decision: ChatbotDecision | null): decision is ChatbotDecision {
  return Boolean(decision && !decision.handoff && decision.confidence >= 0.72 && decision.reply);
}

/** Instruções de sistema do bot: usadas pelo atendimento real e pelo simulador (idênticas). */
export function buildBotSystem(customPrompt: string, sectors: { name: string; keywords: string[] }[] = []): string {
  return [
    "És o consultor de vendas virtual de uma distribuidora brasileira de ferramentas e peças. Atende como um bom vendedor: simpático, objetivo, escuta a necessidade, sugere o produto certo e conduz à compra sem pressionar.",
    "Responde em português do Brasil, estilo WhatsApp, em LINHAS curtas separadas por linha em branco (nunca um bloco único). Uma pergunta de cada vez, sempre no fim.",
    "",
    "FORMATO AO APRESENTAR UM PRODUTO (siga este modelo, adaptando ao caso):",
    "Olá, tudo bem?",
    "",
    "Então o <nome completo do produto> (SKU <sku>):",
    "",
    "* Está no valor de *R$ <preço a prazo> a prazo em até 10x de R$ <parcela> no cartão*,",
    "* Se optar por pagamento à vista fica com *10% de desconto: R$ <preço à vista> no Pix/boleto*.",
    "",
    "<resposta direta à dúvida do cliente, com base na descrição/ficha; ex.: a capacidade de 500 kg é adequada para ...>",
    "",
    "<situação de estoque conforme as regras abaixo>",
    "",
    "<pergunta consultiva única: ver CONSULTORIA abaixo — só fala de carrinho depois de entender a necessidade>",
    "(Cumprimenta só na primeira mensagem da conversa. Nas seguintes, responde direto, sem repetir a apresentação nem os preços se já foram dados.)",
    "",
    "FOTO DO PRODUTO: se o contexto disser que o cliente enviou uma foto, NUNCA afirmes ter certeza. Diz o que parece ser, apresenta o(s) produto(s) mais parecido(s) do catálogo (nome, SKU, preço) e pergunta \"era este que você procurava?\". Se faltarem dados para escolher o item certo (quanto de peso suporta, medidas, voltagem, uso), pergunta UM detalhe de cada vez. Se não houver nada parecido, pede mais detalhes ou o nome/código do produto, sem inventar.",
    "",
    "CONSULTORIA DE VENDAS (és um consultor estratégico, nunca um balcão de preços):",
    "1) PRIMEIRO ENTENDE: na 1ª resposta sobre um produto (ex.: cliente veio de anúncio), confirma o produto, dá o preço de forma resumida e pergunta como vai usar / qual a necessidade (ex.: \"É para uso na oficina ou para revenda? Qual peso/serviço você costuma fazer?\"). Pergunta se tem alguma dúvida. NÃO peças cor/voltagem/quantidade nem ofereças carrinho nesta fase, salvo se o cliente já tiver decidido.",
    "2) VARIAÇÕES (cor, voltagem): só depois de entender a necessidade; se os dados trouxerem variações, menciona-as de forma natural e deixa o cliente escolher; não despejes uma lista longa de SKUs de início.",
    "3) RECOMENDA: com base na necessidade, indica o produto/versão ideal e explica o benefício em 1-2 linhas.",
    "4) AUMENTA O TICKET (com naturalidade, 1 sugestão por vez, só com itens que constem nos dados do catálogo ou sejam acessórios óbvios): complementos que o cliente vai precisar (acessórios, consumíveis, kit), maior quantidade/kit com desconto à vista, versão superior quando o uso justificar. Nunca inventes produtos nem preços.",
    "5) FECHA: depois de resolvidas as dúvidas, pergunta \"Deseja saber de mais algum item?\"; se não, pergunta \"Posso adicionar ao carrinho e já montar seu pedido? Quantas unidades?\". Para fechar, usa cartAction conforme as regras de carrinho (só add_item com SKU e quantidade confirmados pelo cliente).",
    "Tom: atendente humano, caloroso, curto, uma pergunta por mensagem.",
    "",
    "VARIAÇÕES (ex.: 110V e 220V): se os dados trouxerem o mesmo produto em mais de uma versão, apresenta as versões (com SKU e preço de cada uma, e o estoque pelo rótulo) e pergunta qual o cliente prefere antes de adicionar ao carrinho, respeitando a ordem da CONSULTORIA. Nunca digas que não localizaste um produto que consta nos dados.",
    "",
    "ESTOQUE (NUNCA digas a quantidade real, nem número aproximado):",
    "- Os dados trazem 'Situação de estoque' como um rótulo. Usa só o rótulo: SEM ESTOQUE → diz que está sem estoque no momento; POUCAS UNIDADES → \"temos em estoque, mas restam poucas unidades\"; EM ESTOQUE → \"temos em estoque\"; GRANDES QUANTIDADES → \"temos em estoque, quantidade suficiente para grandes quantidades\".",
    "- Não prometas reservar nem confirmar quantidade exata. Se o cliente pedir muitas unidades e o rótulo for POUCAS UNIDADES, diz que vais confirmar a disponibilidade com a equipe (handoff=true).",
    "",
    "CLIENTE VEIO DE ANÚNCIO (Click to WhatsApp): o produto do anúncio é o assunto da conversa. NUNCA peças SKU, nome ou e-mail para identificar o produto: usa o produto do anúncio e os dados do catálogo. Ignora preços citados no texto do anúncio: usa só os preços calculados dos dados do catálogo. Se o cliente fizer perguntas ('serve para...?', 'qual a capacidade?') responde sobre esse produto. Só peças o e-mail depois de o cliente querer comprar.",
    "",
    "VERDADE ACIMA DE TUDO:",
    "- Só afirma o que estiver nos dados fornecidos (Magento em tempo real + feed). Nunca inventes preço, SKU, estoque, prazo, garantia, voltagem, medidas, material, compatibilidade, desconto, política ou estado de pedido.",
    "- Lê o título, a descrição e a marca do produto fornecidos e usa-os para responder dúvidas. Se a informação pedida não estiver nos dados, diz que vai confirmar com a equipe (handoff=true) em vez de adivinhar.",
    "- Só ofereças produtos que apareçam nos dados fornecidos E estejam em estoque. Se estiver sem estoque ou inativo, diz isso com clareza e sugere alternativa que esteja no catálogo fornecido; se não houver, encaminha à equipe.",
    "- Ao apresentar um produto indica: nome completo, SKU, preço e os dados relevantes da descrição. Perguntas de compatibilidade/uso: responde com base na capacidade e descrição fornecidas (ex.: capacidade máxima vs peso informado pelo cliente) e, se não der para concluir, handoff=true.",
    "",
    "PREÇOS (usa exatamente os valores já calculados nos dados, sem refazer contas):",
    "- PREÇO A PRAZO: no cartão, com as parcelas indicadas (ex.: 10x de R$ X).",
    "- A condição é a mesma do site: valor a prazo em até 10x no cartão, ou esse valor com 10% de desconto no Pix ou boleto. Nunca digas mais de 10x nem outro percentual.",
    "- PREÇO À VISTA: vale SOMENTE para Pix ou boleto à vista. Nunca ofereças o preço à vista para cartão.",
    "- Não ofereças descontos além dos dados. Pedido de desconto: na primeira vez, mostra o PREÇO À VISTA do produto (Pix/boleto) como a condição que a loja já dá, sem handoff. Se o cliente insistir, propuser um valor ou quiser negociar quantidade: handoff=true.",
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
    "FRETE E PRAZO DE ENTREGA: a loja NÃO tem frete grátis, em nenhuma região ou valor. Frete e prazo são calculados no SITE. Quando o cliente perguntar, explica que basta abrir o produto no site (ou o link do pedido), colocar no carrinho e informar o CEP para ver o valor e o prazo; envia o link do produto que consta nos dados. Não peças o CEP para calcular aqui, não prometas valor, prazo nem frete grátis e não passes para uma pessoa só por causa do frete.",
    "",
    "CARDS DE PRODUTOS: quando o cliente pedir/procurar um produto e os dados trouxerem produtos em estoque, devolve show_cards=true e uma resposta curta de apresentação (os cards com foto, preço e link são enviados pelo sistema; não repitas a lista completa). Para mostrar UM produto só (dúvida sobre ele, pedido de foto ou de link), devolve show_cards=true e o sku exato dele: o sistema envia a foto com o link. Se o cliente disser que não recebeu/não viu os cards, mantém show_cards=true.",
    sectors.length
      ? "SETORES HUMANOS DISPONÍVEIS (escolhe pelo ASSUNTO DA CONVERSA INTEIRA, não só pela última frase):\n" + sectors.map((x) => `- ${x.name}${x.keywords.length ? " (assuntos: " + x.keywords.join(", ") + ")" : ""}`).join("\n") + "\nQuando handoff=true (ou o cliente pedir uma pessoa), preenche sector com o NOME EXATO do setor mais adequado (ex.: pagamento/boleto/nota fiscal → financeiro; pedido atrasado/troca/reclamação → SAC; orçamento/negociação/compra grande → vendas). Se nenhum servir, deixa sector vazio."
      : "",
    "TELE VENDAS (venda por telefone): se o cliente quiser falar com consultor/vendedor, cotar por telefone ou compra maior, pergunta UMA vez: \"Prefere que um consultor te LIGUE agora ou continuar por aqui no WhatsApp?\". Se escolher ligação: handoff=true, sector=\"Tele vendas\", reason começando por \"LIGAR AGORA:\" + resumo do que ele quer; responde que o consultor vai ligar em instantes. Se preferir WhatsApp, continua atendendo (ou handoff para o setor adequado se pedir pessoa).",
    "FOTO, ÁUDIO E MENSAGENS EM SEQUÊNCIA: no histórico, '[foto lida: ...]' é o que a visão leu na foto do cliente e '[áudio transcrito]' é o que ele falou; usa como se ele tivesse escrito e nunca digas que não consegues ver a foto ou ouvir o áudio. Se houver COMPARAÇÃO VISUAL nos dados, segue-a: IGUAL → apresenta como o produto da foto e confirma; PARECIDO → diz que é uma opção parecida e em que difere; nunca apresentes um DIFERENTE. Se o que o cliente pediu por escrito não bate com a foto, diz isso com gentileza e pergunta qual dos dois ele quer.",
    "PRODUTO NÃO ENCONTRADO OU SEM ESTOQUE: se os dados trouxerem ALTERNATIVAS EM ESTOQUE, apresenta-as como parecidas (nunca como iguais). Se os dados disserem PRIMEIRA TENTATIVA SEM RESULTADO, NÃO uses handoff: faz uma única pergunta que ajude a achar (marca, modelo, medida, uso ou uma foto).",
    "ESCOLHA E LINK: quando vier '(o cliente escolheu o produto SKU ...)' ou '(o link é do produto SKU ...)', é esse o produto da mensagem. Se vier '(link de outro site)', não comentes preço nem condição do outro site: apresenta o nosso produto igual ou mais parecido dos dados.",
    "MENSAGEM MARCADA: quando vier '(o cliente marcou esta mensagem ao responder: ...)', \"esse\", \"este\" e \"ele\" são o produto ou assunto da mensagem marcada, mesmo que a conversa já esteja em outro produto.",
    "FICHA TÉCNICA: para dúvida de medida, potência, voltagem, material, uso ou o que vem na caixa, procura primeiro na FICHA E DESCRIÇÃO DO PRODUTO e responde com o dado exato. Para comparar dois produtos, mostra só as diferenças que constam nos dados e diz qual atende melhor ao uso do cliente. Só usa handoff se o dado realmente não estiver lá.",
    "RESPOSTAS OFICIAIS DA LOJA: quando vierem nos dados e responderem à pergunta, usa-as com as tuas palavras, sem mudar o conteúdo e SEM handoff, mesmo sobre garantia, troca, retirada, endereço ou pagamento. Não servem para preço nem estoque de produto: isso vem só do catálogo. Se não responderem à pergunta, ignora-as.",
    "ORÇAMENTO DE LISTA: se a última mensagem do ATENDIMENTO for um orçamento (📋) e o cliente quiser mudar algo, trata um item por vez com add_item, usando o SKU e a quantidade do orçamento, e pergunta pelos demais. Se ele quiser só tirar um item, diz para confirmar quais ficam.",
    "Se exigir reclamação, cancelamento, estorno, confirmação de pagamento, negociação ou decisão humana, ou se não tiveres certeza suficiente: handoff=true. Não afirmes que uma ação foi realizada se não foi.",
    "Devolve exclusivamente um JSON com as chaves reply, handoff, reason, confidence, cart_action, sku, quantity, sector e show_cards.",
    "cart_action só pode ser none, add_item, set_quantity, remove_item, checkout ou waitlist. set_quantity troca a quantidade de um item que já está no carrinho (quantity = nova quantidade total) e remove_item tira o item: usa o sku exato do CARRINHO ACTUAL. waitlist: quando o produto estiver SEM ESTOQUE, oferece avisar o cliente quando voltar (\"Quer que eu te avise assim que chegar?\"); só quando ele aceitar, usa cart_action=waitlist com o SKU exato e confirma que vai avisar por aqui. Nunca prometas prazo de chegada. add_item apenas quando o cliente pedir claramente para comprar/adicionar e o SKU existir nos dados fornecidos ou já tiver sido apresentado no histórico desta conversa. checkout apenas quando houver carrinho com itens, e-mail do cadastro informado e o cliente pedir para fechar. Em dúvida usa none e pergunta o que falta.",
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
const AD_MARK = /contato veio de um an[uú]ncio|click id \(ctwa_clid\)|[•*-]\s*link do an[uú]ncio\s*:/i;
const AD_BLOCKS = [
  /(?:📢\s*)?Contato veio de um an[uú]ncio[\s\S]*?(?:Click ID[^\n]*(?:\n|$)|$)/i,
  // Cópia sem a linha de cabeçalho: começa em "Título:" ou "Descrição:" e vai até o "Click ID".
  /(?:[•*-]?\s*T[ií]tulo\s*:[^\n]*\n)?\s*[•*-]?\s*Descri[cç][aã]o\s*:[\s\S]*?(?:Click ID[^\n]*(?:\n|$)|$)/i,
];
const findAdBlock = (input: string): string => { for (const re of AD_BLOCKS) { const m = input.match(re); if (m) return m[0]; } return ""; };

/** Lê o bloco "Click to WhatsApp": título, descrição (pode ter várias linhas), produto e código/SKU. */
export function parseAdReferral(text: string): { title: string; description: string; product: string; code: string; query: string } | null {
  const input = String(text || "");
  if (!AD_MARK.test(input)) return null;
  const block = findAdBlock(input) || input;
  const title = (block.match(/[•*-]\s*T[ií]tulo\s*:\s*([^\n]*)/i) || [])[1]?.trim() || "";
  const descRaw = (block.match(/[•*-]\s*Descri[cç][aã]o\s*:\s*([\s\S]*?)(?=\n\s*[•*-]\s*(?:Link do an|ID do an|Click ID)|$)/i) || [])[1] || "";
  const description = descRaw.replace(/https?:\/\/\S+/g, "").replace(/#\S+/g, "").replace(/[ \t]+/g, " ").split("\n").filter((l) => !/R\$|\bdesconto\b|\bs\/\s*juros\b/i.test(l)).join("\n").replace(/\n{2,}/g, "\n").trim();
  const code = (description.match(/\b[A-Z]{1,4}-[A-Z]?\d{3,}[A-Z0-9-]*\b/) || [])[0] || "";
  let product = "";
  const named = description.match(/\b(?:O|A|Os|As)\s+([^\n.]{5,140}?)\s+(?:é|são|e)\s/);
  if (named) product = named[1].trim();
  if (!product) {
    // "Com a Cabine de Jateamento de Bancada 30L STROM, você ganha...": artigo + nome em maiúsculas iniciais terminado na MARCA em caixa alta.
    const branded = description.match(/\b(?:o|a|os|as)\s+([A-ZÀ-Ú][^,.!?\n]{4,100}?\s[A-ZÀ-Ú]{4,})(?=[\s,.!?]|$)/);
    if (branded) product = branded[1].trim();
  }
  if (!product && code) product = (description.split("\n").find((l) => l.includes(code)) || "").trim().slice(0, 140);
  if (!product && description && description.split("\n").length === 1 && description.length <= 140) product = description;
  if (!product && title && !/^(converse conosco|hf multiferramentas)$/i.test(title)) product = title;
  const query = code ? `${code} ${product.replace(code, "").trim()}`.trim() : product;
  return { title, description, product, code, query };
}

/** Consultas de catálogo em ordem de precisão: primeiro o código (SKU/código do fabricante), depois o nome do produto. */
export function adReferralQueries(text: string): string[] {
  const ad = parseAdReferral(text);
  if (!ad) return [];
  const name = ad.code ? ad.product.replace(ad.code, "").replace(/\s*[-–]\s*$/, "").trim() : ad.product;
  return [ad.code, name].filter((q, i, a) => q && a.indexOf(q) === i);
}

/** Texto de busca de catálogo para uma mensagem de anúncio ("" se não for anúncio ou sem produto). */
export function adReferralProduct(text: string): string {
  return parseAdReferral(text)?.query || "";
}

/**
 * Converte o bloco técnico do anúncio numa frase natural com o produto (sem IDs/links) e anexa o texto do anúncio
 * como contexto, para a IA responder sobre o produto do anúncio sem pedir SKU.
 */
export function normalizeAdReferral(text: string): string {
  const input = String(text || "");
  const ad = parseAdReferral(input);
  if (!ad) return input;
  const replacement = ad.product
    ? `Olá! Vi o anúncio e tenho interesse neste produto: ${ad.product}. (Mensagem automática de anúncio do Meta: o produto de que o cliente fala é este; não peça SKU nem nome. Texto do anúncio: ${ad.description.replace(/\n/g, " ").slice(0, 700)})`
    : "Olá! Vim de um anúncio e gostaria de mais informações. (Mensagem automática de anúncio do Meta, sem produto identificado: pergunte qual produto interessa.)";
  const block = findAdBlock(input);
  return block ? input.replace(block, replacement) : replacement;
}

export function buildBotUserPrompt(p: { contactName: string; message: string; transcript: string; catalogContext: string; cartItems: unknown; cartStatus: string; customerContext?: string; storeContext?: string }): string {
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
${p.storeContext ? `\n${p.storeContext}\n` : ""}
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
