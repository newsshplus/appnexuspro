// Regras puras: problema para pagar, "vou pensar", preço visto em outra loja, confiança na loja e "você é um robô?".
const bare = (t: unknown) => String(t ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
export type Help = { kind: string; reply: string; handoff?: string; sector?: string };

const HELP_MARK = "Se ainda não der certo, me avise que eu chamo nossa equipe.";
export const MATCH_ASK = "Me mande o *link ou o valor* que você encontrou";
function trouble(t: string): Help | null {
  if (/\b(?:paguei|pago|pagamos|site de voces|estorn\w*|reembols\w*|se (?:o|a|der))\b/.test(t)) return null;
  const late = /\b(pix|boleto)\b(?: \w+){0,3}? (?:venceu|vencid[oa]|expirou|expirad[oa])\b/.exec(t) || /\b(?:segunda|2a?) via (?:d[eo] )?(boleto|pix)\b/.exec(t) || /\bnao (?:recebi|chegou|gerou|veio) o (?:meu )?(boleto|pix)\b/.exec(t);
  if (late) { const what = late[1] === "pix" ? "Pix" : "boleto"; return { kind: "new_payment", reply: `Vou pedir um novo ${what} para você. Não pague o anterior se ele já venceu. `, handoff: `Cliente precisa de um novo ${what} (vencido ou não recebido).`, sector: "financeiro" }; }
  const end = `\n\n${HELP_MARK}`;
  if (/\bcartao\b.*\b(?:recusad[oa]|recusou|negad[oa]|negou|nao (?:passou|passa|foi aprovado|aprovou|aceita|aceitou))\b|\b(?:recusou|recusaram|negou|negaram|nao (?:aceita|aceitou|passou)) (?:o |no )?(?:meu )?cartao\b/.test(t))
    return { kind: "card_refused", reply: `Que pena! Quem aprova é o banco do cartão. Vale conferir:\n• número, validade, código e nome iguais aos do cartão\n• limite disponível para o valor total\n• se o banco pediu para liberar a compra no aplicativo\n\nOutra saída é pagar no *Pix ou boleto*, que tem 10% de desconto.${end}` };
  if (/\b(?:esqueci|perdi|nao (?:lembro|sei)|recuperar|trocar|redefinir)\b(?: \w+){0,3} senha\b|\bsenha (?:nao (?:funciona|entra|vai)|incorreta|errada)\b|\bnao consigo (?:entrar|logar|fazer (?:o )?login|acessar) ?(?:n[ao] (?:site|conta|minha conta))?$/.test(t))
    return { kind: "password", reply: `Sem problema! Na tela de login do site, toque em *Esqueceu a senha?* e informe o e-mail do cadastro. Chega um link para criar uma senha nova.\n\nSe não aparecer em alguns minutos, olhe o spam e confira se o e-mail é o mesmo do cadastro.${end}` };
  if (/\blink\b.*\bnao (?:abre|abriu|funciona|funcionou|vai|esta (?:abrindo|funcionando)|ta (?:abrindo|funcionando))\b|\bnao (?:consigo|consegui) abrir o link\b|\blink (?:quebrado|com erro|deu erro)\b/.test(t))
    return { kind: "link_broken", reply: `Vamos resolver! Segure o dedo no link, escolha *copiar* e cole no navegador do celular (Chrome ou Safari).\n\nSe pedir login, use o e-mail do seu cadastro na loja.${end}` };
  if (/\b(?:deu|da|dando|esta dando|aparece|apareceu) (?:um )?erro\b.*\b(?:pag\w*|finaliz\w*|compra\w*|site|pedido|carrinho|cupom)\b|\bnao (?:consigo|consegui|estou conseguindo|to conseguindo|da para) (?:finalizar|concluir|fechar|pagar|fazer o (?:pedido|pagamento))\b|\bcupom\b.*\b(?:nao (?:funciona|funcionou|entra|aceita)|invalido)\b/.test(t))
    return { kind: "checkout_error", reply: `Vamos resolver! Atualize a página, confira o endereço e o CEP, escolha a entrega e só depois o pagamento. Se estiver dentro do WhatsApp, abrir no navegador costuma ajudar.\n\nEm qual parte parou: login, endereço, entrega ou pagamento? Se aparecer uma mensagem de erro, me mande.${end}` };
  return null;
}
export const MISSING = "Falta cadastrar:";
const FACTS: [string, RegExp, RegExp][] = [
  ["endereço ou loja física", /\b(?:onde (?:voces |vcs )?(?:ficam?|estao)|onde (?:fica|e) a loja|(?:voces|vcs|a loja) (?:sao|e|ficam?) (?:de|em|da) (?:onde|qual (?:cidade|estado|lugar))|de (?:onde|qual cidade) (?:voces |vcs )?(?:sao|falam)|(?:qual|em que) (?:a )?cidade (?:da loja|de voces|voces ficam)|(?:qual (?:e )?(?:o )?)?endereco (?:da loja|de voces)|(?:tem|teem|possuem?) lojas? fisicas?|loja fisica)\b/, /\b(?:rua|avenida|av|rodovia|loja fisica|endereco)\b/],
  ["retirada na loja", /\b(?:tem|fazem?|da (?:pra|para)|aceitam?|posso) (?:opcao de )?(?:fazer )?(?:a )?(?:retirada|retirar)$|\b(?:retir(?:ar|o|ada|a)|buscar|pegar)\b.*\b(?:loja|local|ai|pessoalmente|balcao)\b/, /\bretir\w+\b/],
  ["Instagram ou redes sociais", /\b(?:instagram|insta|facebook|redes? socia(?:l|is))\b/, /\b(?:instagram|facebook)\b/],
  ["CNPJ da loja", /\bcnpj (?:da loja|de voces|da empresa)\b|\bqual (?:e )?(?:o )?cnpj\b/, /\d{2}\.?\d{3}\.?\d{3}\/?\d{4}/],
];
/** Dado da loja que ninguém escreveu nas instruções nem nas respostas: não inventa e avisa a equipe para cadastrar. */
export function missingFact(text: string, written: string): { reply: string; reason: string } | null {
  const t = bare(text), fact = t.split(" ").length <= 12 && !/\b(?:quero saber do|anuncio|vi no|vi n[ao])\b/.test(t) ? FACTS.find(([, ask]) => ask.test(t)) : null;
  if (!fact || fact[2].test(fact[0].startsWith("CNPJ") ? written : bare(written))) return null;
  return { reason: `${MISSING} ${fact[0]}.`, reply: "Essa informação eu não tenho confirmada por aqui, e prefiro não te passar algo errado.\n\nSe quiser, escreva *atendente* que a nossa equipe te responde. Enquanto isso, posso ajudar com algum produto?" };
}
/** Só uma saudação, sem pedido junto. */
export const isGreeting = (text: string): boolean => /^(?:(?:oi+e?|ola|opa|e ai|bom dia|boa tarde|boa noite|tudo bem|tudo bom|como vai|voltei|pessoal|gente|amig[oa])\s*)+$/.test(bare(text));
/** Cliente que volta com produtos no carrinho: continua de onde parou. */
export const welcomeBack = (summary: string): string => `Olá, que bom te ver de volta! 😊 Guardei seu carrinho:\n\n${summary}\n\nQuer continuar e montar o pedido ou procura outro produto?`;
const HOW = "1. Me diga o produto e a quantidade\n2. Eu monto o carrinho e te mando o link do site\n3. Você entra com o seu login, informa o CEP e vê o frete\n4. Paga no cartão em até 10x, ou no Pix ou boleto com *10% de desconto*";
const READY = "Seu carrinho já está pronto: escreva *montar pedido* que eu te mando o link.";
const LAW = "Em compra pela internet você pode desistir em até *7 dias* depois de receber, pelo Código de Defesa do Consumidor";
function offTopic(t: string, ready = false): Help | null {
  if (t.split(" ").length > 18) return null;
  if (!/\b(?:pedido \d+|comprei|recebi|veio|chegou|quero (?:trocar|devolver)|oleo|broca|disco|bateria|endereco)\b/.test(t) && (/\b(?:aceita\w*|fazem?|como funciona|qual|tem|posso|da (?:pra|para)|pode)\b.*\b(?:troca|trocar|devolucao|devolver)\b/.test(t) || /\bse (?:eu )?(?:nao (?:gostar|servir|der certo|quiser mais)|me arrepender)\b/.test(t)) && t.split(" ").length <= 12)
    return { kind: "return_policy", reply: `Pode ficar tranquilo(a). ${LAW}. É só avisar a equipe dentro do prazo, de preferência com a embalagem original.\n\nProduto com defeito é outro caso: nossa equipe verifica com você pela garantia.\n\nSe já comprou e quer trocar, me mande o número do pedido. Posso ajudar com mais alguma coisa?` };
  if (/^(?:(?:oi|o|meu|cep|e|eh|aqui|para|pra|do)\s)*\d{5} ?\d{3}$/.test(t))
    return { kind: "cep", reply: "Obrigado! O frete é calculado no site, com esse CEP, antes de você pagar. 🚚\n\nMe diga o produto e a quantidade que eu deixo o carrinho pronto e te mando o link." };
  const n = t.split(" ").length, amount = Number(t.match(/\b(\d{1,4})\b(?! ?(?:x|v|vezes|w|mm|reais)\b)/)?.[1] || 0);
  if (n <= 14 && !/\bfrete\b/.test(t) && ((/\b(?:descont\w+|preco (?:melhor|especial|menor)|condicao (?:melhor|especial)|mais barato)\b/.test(t) && ((amount >= 5 && /\b(?:levar|levando|comprar|comprando|pegar|pegando|unidades?|pecas?|caixas?|pra|para|compra de)\b/.test(t) && !/\bpor \d/.test(t)) || /\b(?:por|pra|para|em|na|maior|grande) (?:maior |grande )?(?:quantidade|volume)\b/.test(t))) || /\bpreco (?:por|pra|para|de) (?:quantidade|volume|caixa fechada)\b/.test(t)))
    return { kind: "volume_price", reply: "Para quantidade, quem prepara a condição é um vendedor. Se puder, já me diga os produtos, as quantidades e a cidade de entrega. ", handoff: `Cliente pediu condição por quantidade: ${t.slice(0, 150)}`, sector: "vendas" };
  if (n <= 12 && /\b(?:trocar|mudar|alterar|troco|mudo)\b.{0,12}\b(?:forma|meio|modo) de pagamento\b|\b(?:trocar|mudar) (?:de |do |o |para |pra )?(?:pix|boleto|cartao) (?:para|pra|pro|por) (?:o )?(?:pix|boleto|cartao)\b/.test(t))
    return { kind: "change_payment", reply: "Se você ainda não finalizou no site, é só voltar à tela de pagamento e escolher outra forma: cartão em até 10x, ou Pix e boleto com *10% de desconto*.\n\nSe o pedido já foi feito, não pague duas vezes: escreva *atendente* com o número do pedido que a equipe vê com você." };
  if (n <= 10 && /\b(?:tem|teem|manda|mandar|envia|enviar|passa|quero|queria|ver|voces|me)\b.*\bcatalogo\b|^(?:o )?catalogo$/.test(t))
    return { kind: "catalog", reply: "Eu consulto o catálogo do site na hora, com preço e estoque de agora. 😊\n\nMe diga o que você procura (produto, uso ou marca), ou mande uma foto ou a sua lista, que eu te mostro as opções." };
  if (n <= 7 && /^(?:(?:oi|ola|opa|bom dia|boa tarde|boa noite)\s)*(?:tem alguem (?:ai|aqui|online|atendendo|na linha)|alguem (?:ai|ai\?|online|me responde|pode me atender)|voces estao ai|vc ta ai|esta ai|ta ai)$/.test(t))
    return { kind: "here", reply: "Estou aqui! 😊 Consulto produtos, preços, estoque e pedidos na hora.\n\nComo posso ajudar? Se preferir uma pessoa, escreva *atendente*." };
  if (/\b(?:nota|nf|nfe)\b.*\b(?:no|com|em nome|para o|pro|do) (?:meu |o |da )?(?:cnpj|empresa|cpf)\b/.test(t) && !/\b(?:pedido|errad\w*|corrig\w*|recebi|veio)\b/.test(t))
    return { kind: "invoice_data", reply: "A nota sai com os dados do cadastro usado na compra. 🧾\n\nAntes de pagar, confira no site se o cadastro está com o CPF ou CNPJ certo, porque depois de emitida é difícil mudar.\n\nSe precisar de ajuda com isso, escreva *atendente*. Posso montar o pedido?" };
  if (/\borcamento\b.*\b(?:pdf|e ?mail|timbrado|formal|assinado|cnpj)\b/.test(t))
    return { kind: "formal_quote", reply: "Combinado, um vendedor prepara o orçamento formal. Para adiantar, me mande o nome ou CNPJ, o e-mail e os produtos com as quantidades. ", handoff: `Cliente pediu orçamento formal: ${t.slice(0, 150)}`, sector: "vendas" };
  if (/^(?:oi |ola |por favor |entao |voces |vcs |voce |vc |alguem |tem como |quero que |queria que |gostaria que )*(?:pode(?:m|ria|riam)? |consegue(?:m)? )?(?:me )(?:lig(?:a|ar|ue|uem|am)|telefona\w*)\b/.test(t) || /\b(?:quero|prefiro|queria|posso) (?:falar )?(?:uma ligacao|por (?:telefone|ligacao)|ser atendid[oa] por telefone)\b/.test(t))
    return { kind: "call_me", reply: "Combinado, vou pedir para um vendedor te ligar. ", handoff: `📞 Cliente pediu uma ligação: ${t.slice(0, 150)}`, sector: "vendas" };
  if (t.split(" ").length <= 10 && /\b(?:aceita\w*|posso|pode|da (?:pra|para)|consigo|pag\w*|passa\w*|tem|fica|sai)\b/.test(t) && (/\b(?:debito|dinheiro|especie|cheque|crediario|carne|fiado|vale (?:alimentacao|refeicao|compra)|picpay|paypal|mercado pago|consorcio|financiamento)\b/.test(t) || /\b(?:dois|2|mais de um|varios) cartoes\b|\bmetade\b.*\b(?:pix|cartao|boleto)\b/.test(t)))
    return { kind: "other_payment", reply: "As formas de pagamento são as do site: cartão de crédito em até 10x, ou Pix e boleto com *10% de desconto*. O que não aparecer na tela de pagamento eu não consigo confirmar por aqui.\n\nSe precisar combinar de outro jeito, escreva *atendente* que um vendedor vê com você." };
  if (/\b(?:manda|envia|passa|qual|me da|quero|tem|cade)\b.*\b(?:chave (?:do |de )?pix|pix de voces)\b|^(?:me )?(?:passa|manda|envia) (?:o |a )?(?:pix|chave)$/.test(t))
    return { kind: "pix_key", reply: `Para sua segurança, não passamos chave Pix pelo chat: o código é gerado no site, no nome da loja, ao finalizar o pedido.\n\n${ready ? READY : `É assim:\n${HOW}\n\nQual produto você quer?`}` };
  if (/^(?:(?:pode|entao|me|sim|ok)\s)*(?:gera|gerar|manda|mandar|envia|enviar|emite|emitir|faz|quero) (?:o |um |meu )?boleto(?: (?:pra mim|para mim|por favor|entao))*$/.test(t))
    return { kind: "boleto_how", reply: `O boleto é gerado no site, ao finalizar o pedido, já com *10% de desconto*.\n\n${ready ? READY : `É assim:\n${HOW}\n\nQual produto você quer?`}` };
  if (t.split(" ").length <= 12 && /\b(?:como|onde|preciso|precisa|tenho que|tem que|nao tenho|nao sei|quero|fazer)\b.*\b(?:cadastr\w+|criar (?:uma |a )?conta)\b/.test(t) && !/\b(?:produto|numero|curriculo|fornecedor|revend\w*|lista|dados|errad\w*)\b/.test(t))
    return { kind: "register", reply: `O cadastro é feito no próprio site, com o seu e-mail, e serve para acompanhar o pedido depois. 😊 Confira se o CPF ou CNPJ e o endereço ficaram certos, porque a nota e a entrega usam esses dados.\n\n${ready ? READY : "Me diga o produto que você quer, que eu monto o carrinho e te mando o link."} Se travar em alguma parte, me conte o que aparece na tela.` };
  if (/\bnao (?:sei|consigo|entendo como) (?:comprar|mexer|usar|fazer (?:o )?pedido)\b.*\b(?:site|internet|online|celular)\b|\bme ajuda a (?:comprar|fazer o pedido)\b/.test(t))
    return { kind: "how_to_buy", reply: `Eu te ajudo, é simples: 🛒\n${HOW}\n\n${ready ? READY : "Qual produto você quer?"} Se preferir ajuda de uma pessoa, escreva *atendente*.` };
  if (t.split(" ").length <= 10 && /\bentreg\w+\b.*\b(?:outro|diferente)\b.*\bendereco\b|\bentreg\w+\b.*\bendereco (?:diferente|de outra pessoa)\b/.test(t))
    return { kind: "other_address", reply: "O endereço de entrega é informado no site, antes de pagar, e é por ele que o frete é calculado. Confira com calma, porque depois do pagamento é mais difícil mudar. 📦\n\nPosso montar seu carrinho?" };
  if (/^(?:(?:oi|ola|eu|gente|mas)\s)*mudei de (?:endereco|casa)(?: (?:agora|recentemente))*$/.test(t))
    return { kind: "moved", reply: "Obrigado por avisar! Se você já tem um pedido a caminho, me mande o número dele e o endereço novo completo, com CEP, e escreva *atendente* para a equipe conferir se ainda dá para mudar.\n\nSe é para uma compra nova, é só atualizar o endereço no site antes de pagar." };
  if (/^(?:(?:oi|ola|eu|acho que|gente|poxa)\s)*(?:comprei|pedi|fiz o pedido) errad[oa](?: (?:e agora|no site|sem querer))*$/.test(t))
    return { kind: "wrong_buy", reply: "Sem problema, vou pedir para a equipe ver isso com você antes do envio. Para adiantar, mande o número do pedido e o que precisa mudar. ", handoff: "Cliente diz que comprou errado: conferir antes do envio.", sector: "sac" };
  if (/^(?:(?:oi|ola|obrigad[oa]|valeu|e|um|para|pra|voces?|a todos|tambem|igualmente|bom dia|boa tarde|boa noite)\s)*(?:feliz (?:natal|ano novo)|boas festas|prospero ano novo)(?: (?:e|um|feliz|prospero|ano novo|natal|boas festas|para|pra|voces?|todos|toda|equipe|tambem|a|obrigad[oa]))*$/.test(t))
    return { kind: "holiday", reply: `${/natal/.test(t) ? "Feliz Natal! 🎄" : "Boas festas! 🎉"} Obrigado pelo carinho. Se precisar de algo, é só me chamar por aqui.` };
  if (t.split(" ").length <= 8 && /^(?:(?:e|mas|ela|ele|voces?|vc|acha que)\s)*(?:(?:e|eh) (?:bom|boa)(?: mesmo)?(?: (?:ess[ea]|est[ea]|o|a) (?:produto|item|modelo|marca))?|vale (?:mesmo )?a pena|(?:tem|qual a) (?:alguma )?(?:avaliac\w+|nota dos clientes)|quem (?:ja )?comprou (?:gostou|recomenda))$/.test(t))
    return { kind: "reviews", reply: "Eu não tenho avaliações de clientes para te mostrar, então prefiro não inventar. O que posso fazer é conferir se serve para o seu uso. 👍\n\nMe conte onde e com que frequência você vai usar, ou pergunte potência, peso, garantia e o que acompanha, que eu vejo no site." };
  if (/\bcomo (?:eu )?(?:faco|faz|funciona|posso fazer)\b.*\b(?:comprar|compra|pedido|pedir)\b|^como (?:eu )?(?:compro|comprar|peco)\b/.test(t))
    return { kind: "how_to_buy", reply: `É simples: 🛒\n${HOW}\n\nQual produto você quer?` };
  const many = t.match(/\b(\d{2}) ?(?:x|vezes|parcelas)\b/);
  if ((many && Number(many[1]) > 10 && Number(many[1]) <= 48 && /\b(?:parcel\w*|divid\w*|cartao|faz(?:em)?|pag\w*|quero|pode|da|em)\b/.test(t) && t.split(" ").length <= 9) || (/\b(?:tem|com|sem|cobra\w*|qual)\b.*\bjuros\b/.test(t) && t.split(" ").length <= 9))
    return { kind: "installments", reply: `No cartão parcelamos em até *10x*${many && Number(many[1]) > 10 ? `, então ${many[1]}x não está disponível` : ""}. As parcelas somam o valor a prazo que aparece no site.\n\nNo Pix ou boleto você tem *10% de desconto* sobre esse valor.\n\nQuer que eu calcule para algum produto?` };
  if (/\bpag\w*\b.*\b(?:na entrega|quando (?:chegar|receber|entregar)|ao receber|para o (?:entregador|motorista))\b/.test(t) && !/\b(?:frete|paguei)\b/.test(t))
    return { kind: "pay_on_delivery", reply: "O pagamento é feito no site, ao finalizar o pedido: cartão em até 10x, ou Pix e boleto com *10% de desconto*. O frete aparece lá quando você informa o CEP.\n\nQuer que eu te ajude a montar o pedido?" };
  if (/\b(?:vagas? (?:de |para )?(?:emprego|trabalho|estagio|vendedor\w*)|(?:tem|teria|ha|abert[oa]s?) vagas?|curriculo|(?:estao|esta) contratando|trabalhar (?:com voces|ai|na loja|na empresa))\b/.test(t) || /\b(?:(?:ser|sou|somos|virar) (?:um |seu |seus )?(?:fornecedor\w*|representante\w*)|setor de compras|falar com (?:o |a )?(?:comprador\w*|compras)|trabalho com representacao|oferecer (?:nossos|meus|um|os nossos) (?:produtos?|servicos?))\b/.test(t))
    return { kind: "not_customer", reply: "Obrigado pelo contato! Por aqui eu cuido do atendimento a clientes e não tenho essa informação.\n\nSe quiser deixar um recado para a equipe, escreva *atendente*." };
  if (/\b(?:voces|vcs|ai|loja) (?:consertam?|arrumam?|fazem (?:conserto|manutencao|assistencia|reparo))\b|\b(?:tem|fazem|preciso de|servico de|quero|onde fica|qual) (?:a |uma )?(?:assistencia(?: tecnica)?|manutencao|conserto)\b|^assistencia tecnica$/.test(t))
    return { kind: "repair", reply: "Vou passar para a equipe, que confirma a assistência. Para adiantar, me diga qual é o produto, o que aconteceu e se comprou aqui. ", handoff: "Cliente pergunta sobre conserto ou assistência técnica.", sector: "SAC" };
  return null;
}
/** Resposta direta. `bot` = últimas falas do robô; `remind` = o canal consegue chamar o cliente depois. */
export function helpAnswer(text: string, o: { bot: string[]; remind: boolean; photo?: boolean }): Help | null {
  const t = bare(text), said = o.bot.at(-1) || "";
  // O cliente mandou o preço da outra loja: quem avalia é um vendedor.
  if (said.includes(MATCH_ASK) && (o.photo || /https?:\/\/|\d{2,}/.test(text))) return { kind: "price_match", reply: "Recebi! Um vendedor vai avaliar para você. ", handoff: `Cliente encontrou preço menor em outra loja: ${String(text).trim().slice(0, 250) || "enviou uma imagem"}`, sector: "vendas" };
  if (o.photo || !t || t.split(" ").length > 25) return null;
  // "Não" depois de uma oferta: não insiste.
  if (/^(?:(?:nao|agora|hoje|por enquanto|ainda|quero|precisa|preciso|vou querer|esse|essa|esta|este|e|ta bom|desse|dessa)\s*)+$/.test(t) && /\bnao\b/.test(t) && /Quer que eu coloque|posso montar o pedido\?|montar o pedido ou/.test(said))
    return { kind: "declined", reply: /carrinho:|montar o pedido/.test(said) ? "Tudo bem! Seu carrinho fica guardado por aqui. 🛒\n\nQuer mudar alguma coisa ou procurar outro produto?" : "Sem problema! O que não serviu: preço, voltagem ou modelo?\n\nMe diga que eu procuro outra opção para você." };
  const lastCart = [...o.bot].reverse().find((b) => /carrinho/i.test(b)) || "";
  const other = offTopic(t, /Seu carrinho:\s*\n\s*•/.test(lastCart));
  if (other) return other;
  const pay = trouble(t);
  if (pay) return !pay.handoff && o.bot.slice(-6).some((b) => b.includes(HELP_MARK)) ? { kind: pay.kind, reply: "Entendi, vou pedir para uma pessoa te ajudar a concluir. ", handoff: `Cliente não consegue concluir a compra: ${String(text).trim().slice(0, 200)}`, sector: "vendas" } : pay;
  if (/\bnao deu certo\b|\b(?:continua|ainda) (?:nao|sem|com|dando)\b/.test(t) && said.includes(HELP_MARK)) return { kind: "checkout_help", reply: "Entendi, vou pedir para uma pessoa te ajudar a concluir. ", handoff: `Cliente não consegue concluir a compra: ${String(text).trim().slice(0, 200)}`, sector: "vendas" };
  if (t.split(" ").length <= 18 && (/\b(?:achei|encontrei|vi|tem|esta|ta|sai)\b.*\bmais (?:barat[oa]|em conta)\b.*\b(?:internet|outr[oa] (?:loja|site|lugar)|concorrente|mercado livre|amazon|shopee|magalu|google)\b/.test(t) || /\b(?:cobre|cobrem|cobrir|iguala|igualam|igualar) (?:o |a |esse |este )?(?:preco|valor|oferta|concorrente)\b/.test(t)))
    return { kind: "price_match_ask", reply: `Obrigado por avisar! ${MATCH_ASK} (pode ser um print), que eu passo para um vendedor avaliar.\n\nVale conferir se é o mesmo modelo e voltagem, se tem nota fiscal e quanto fica com o frete. 😉` };
  if (/^(?:(?:ok|ta|bom|certo|obrigad[oa]|entao|entendi|hum+|ah|e|eu) )*(?:vou (?:pensar|dar uma pensada|ver aqui|analisar|falar com (?:o |a )?(?:meu|minha) \w+|conversar com (?:o |a )?(?:meu|minha) \w+)|preciso pensar|depois (?:eu )?(?:volto|falo|vejo|te (?:falo|chamo|aviso))|mais tarde eu (?:volto|falo|vejo)|qualquer coisa eu (?:volto|chamo|aviso|falo)|(?:amanha|depois|semana que vem|mes que vem|dia \d{1,2}|(?:quando|assim que) (?:eu )?receber(?: o salario| o pagamento)?) (?:eu )?(?:compro|fecho|pago|pego|faco o pedido|finalizo)|(?:compro|fecho|finalizo|faco o pedido) (?:amanha|depois|semana que vem|mes que vem|dia \d{1,2}))(?: (?:e|melhor|um pouco|aqui|direitinho|com calma|depois|te|falo|aviso|volto|qualquer|coisa|ta|ok|obrigad[oa]|valeu))*$/.test(t))
    return { kind: "thinking", reply: `Claro, sem pressa! 😊 Se ficou alguma dúvida sobre preço, uso ou entrega, posso ajudar agora.${o.remind ? "\n\nSe quiser que eu te chame, escreva por exemplo *me chama amanhã às 10h*." : " Quando quiser continuar, é só me chamar por aqui."}` };
  if (t.split(" ").length <= 14 && /\b(?:e|eh|seria|isso e|nao e) (?:um |uma )?(?:golpe|fraude|fake)\b|\b(?:golpe|fraude)$|\b(?:loja|site|voces|empresa)\b.*\b(?:confiave(?:l|is)|segur[oa]|existe mesmo|verdadeir[oa]|de verdade)\b|\b(?:confiavel|seguro|segura) (?:comprar|essa loja|esse site|a loja|o site)\b|^(?:e|eh) (?:confiavel|seguro)$/.test(t))
    return { kind: "trust", reply: "Faz bem em conferir! 👍 Para comprar com segurança aqui:\n• o pagamento é feito só no site da loja, com o seu login\n• antes de pagar, confira se o endereço do site é o da loja\n• nunca pedimos senha nem dados do cartão pelo chat\n\nSe preferir falar com uma pessoa da equipe, escreva *atendente*." };
  if (t.split(" ").length <= 12 && /\b(?:voce|vc|isso|aqui|ai|to falando com|estou falando com|falo com)\b.*\b(?:robo|bot|maquina|inteligencia artificial|ia|chatbot|pessoa de verdade)\b|^(?:e|eh) (?:um )?(?:robo|bot)$|^quem (?:e|eh) (?:voce|vc)$|^com quem (?:eu )?(?:falo|estou falando)$/.test(t) && !/\b(?:vende|tem|aspirador|quero|preciso)\b/.test(t))
    return { kind: "who", reply: "Sou o assistente virtual da loja. 🤖 Consulto produtos, preços, estoque e pedidos na hora.\n\nSe preferir uma pessoa, escreva *atendente*. Como posso ajudar?" };
  return null;
}
