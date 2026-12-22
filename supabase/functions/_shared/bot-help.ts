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
/** Resposta direta. `bot` = últimas falas do robô; `remind` = o canal consegue chamar o cliente depois. */
export function helpAnswer(text: string, o: { bot: string[]; remind: boolean; photo?: boolean }): Help | null {
  const t = bare(text), said = o.bot.at(-1) || "";
  // O cliente mandou o preço da outra loja: quem avalia é um vendedor.
  if (said.includes(MATCH_ASK) && (o.photo || /https?:\/\/|\d{2,}/.test(text))) return { kind: "price_match", reply: "Recebi! Um vendedor vai avaliar para você. ", handoff: `Cliente encontrou preço menor em outra loja: ${String(text).trim().slice(0, 250) || "enviou uma imagem"}`, sector: "vendas" };
  if (o.photo || !t || t.split(" ").length > 25) return null;
  const pay = trouble(t);
  if (pay) return !pay.handoff && o.bot.slice(-6).some((b) => b.includes(HELP_MARK)) ? { kind: pay.kind, reply: "Entendi, vou pedir para uma pessoa te ajudar a concluir. ", handoff: `Cliente não consegue concluir a compra: ${String(text).trim().slice(0, 200)}`, sector: "vendas" } : pay;
  if (/\bnao deu certo\b|\b(?:continua|ainda) (?:nao|sem|com|dando)\b/.test(t) && said.includes(HELP_MARK)) return { kind: "checkout_help", reply: "Entendi, vou pedir para uma pessoa te ajudar a concluir. ", handoff: `Cliente não consegue concluir a compra: ${String(text).trim().slice(0, 200)}`, sector: "vendas" };
  if (t.split(" ").length <= 18 && (/\b(?:achei|encontrei|vi|tem|esta|ta|sai)\b.*\bmais (?:barat[oa]|em conta)\b.*\b(?:internet|outr[oa] (?:loja|site|lugar)|concorrente|mercado livre|amazon|shopee|magalu|google)\b/.test(t) || /\b(?:cobre|cobrem|cobrir|iguala|igualam|igualar) (?:o |a |esse |este )?(?:preco|valor|oferta|concorrente)\b/.test(t)))
    return { kind: "price_match_ask", reply: `Obrigado por avisar! ${MATCH_ASK} (pode ser um print), que eu passo para um vendedor avaliar.\n\nVale conferir se é o mesmo modelo e voltagem, se tem nota fiscal e quanto fica com o frete. 😉` };
  if (/^(?:(?:ok|ta|bom|certo|obrigad[oa]|entao|entendi|hum+|ah|e|eu) )*(?:vou (?:pensar|dar uma pensada|ver aqui|analisar|falar com (?:o |a )?(?:meu|minha) \w+|conversar com (?:o |a )?(?:meu|minha) \w+)|preciso pensar|depois (?:eu )?(?:volto|falo|vejo|te (?:falo|chamo|aviso))|mais tarde eu (?:volto|falo|vejo)|qualquer coisa eu (?:volto|chamo|aviso|falo))(?: (?:e|melhor|um pouco|aqui|direitinho|com calma|depois|te|falo|aviso|volto|qualquer|coisa|ta|ok|obrigad[oa]|valeu))*$/.test(t))
    return { kind: "thinking", reply: `Claro, sem pressa! 😊 Se ficou alguma dúvida sobre preço, uso ou entrega, posso ajudar agora.${o.remind ? "\n\nSe quiser que eu te chame, escreva por exemplo *me chama amanhã às 10h*." : " Quando quiser continuar, é só me chamar por aqui."}` };
  if (t.split(" ").length <= 14 && /\b(?:e|eh|seria|isso e|nao e) (?:um |uma )?(?:golpe|fraude|fake)\b|\b(?:golpe|fraude)$|\b(?:loja|site|voces|empresa)\b.*\b(?:confiave(?:l|is)|segur[oa]|existe mesmo|verdadeir[oa]|de verdade)\b|\b(?:confiavel|seguro|segura) (?:comprar|essa loja|esse site|a loja|o site)\b|^(?:e|eh) (?:confiavel|seguro)$/.test(t))
    return { kind: "trust", reply: "Faz bem em conferir! 👍 Para comprar com segurança aqui:\n• o pagamento é feito só no site da loja, com o seu login\n• antes de pagar, confira se o endereço do site é o da loja\n• nunca pedimos senha nem dados do cartão pelo chat\n\nSe preferir falar com uma pessoa da equipe, escreva *atendente*." };
  if (t.split(" ").length <= 12 && /\b(?:voce|vc|isso|aqui|ai|to falando com|estou falando com|falo com)\b.*\b(?:robo|bot|maquina|inteligencia artificial|ia|chatbot|pessoa de verdade)\b|^(?:e|eh) (?:um )?(?:robo|bot)$|^quem (?:e|eh) (?:voce|vc)$|^com quem (?:eu )?(?:falo|estou falando)$/.test(t) && !/\b(?:vende|tem|aspirador|quero|preciso)\b/.test(t))
    return { kind: "who", reply: "Sou o assistente virtual da loja. 🤖 Consulto produtos, preços, estoque e pedidos na hora.\n\nSe preferir uma pessoa, escreva *atendente*. Como posso ajudar?" };
  return null;
}
