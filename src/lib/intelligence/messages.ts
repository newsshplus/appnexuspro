const first = (name?: string | null) => (name || "").trim().split(/\s+/)[0] || "";

/** Mensagem de recuperação de carrinho. Usa o modelo da régua ({{name}}, {{products}}, {{checkout_url}}) quando existe. */
export function cartRecoveryMessage(opts: { name?: string | null; items?: { name?: string }[]; template?: string | null; checkoutUrl?: string | null }): string {
  const products = (opts.items || []).map((i) => i?.name).filter(Boolean).slice(0, 2).join(" e ") || "seus itens";
  if (opts.template && opts.template.trim()) {
    return opts.template
      .replace(/{{\s*name\s*}}/g, first(opts.name) || "")
      .replace(/{{\s*products\s*}}/g, products)
      .replace(/{{\s*checkout_url\s*}}/g, opts.checkoutUrl || "")
      .replace(/\s{2,}/g, " ").trim();
  }
  const fn = first(opts.name);
  return `Olá${fn ? ` ${fn}` : ""}, tudo bem? Vi que você deixou ${products} no carrinho. Ficou com alguma dúvida ou posso te ajudar a finalizar a compra com condição especial?`;
}

/** Últimos 8 dígitos: casa telefones com/sem DDI e com/sem o 9º dígito. */
export const phoneKey = (p?: string | null) => String(p || "").replace(/\D/g, "").slice(-8);
