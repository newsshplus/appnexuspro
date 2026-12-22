/** Temas das mensagens recebidas, por palavras-chave. Conta CONVERSAS (cada cliente vale 1 por tema), não mensagens. */
export interface TopicMsg { conversation_id: string; content: string | null }
export interface TopicStat { id: string; label: string; kind: "pergunta" | "objecao"; conversations: number; examples: string[] }

const TOPICS: { id: string; label: string; kind: TopicStat["kind"]; re: RegExp }[] = [
  { id: "preco", label: "Quanto custa", kind: "pergunta", re: /\b(quanto (custa|fica|sai|e|esta|ta)|qual o (preco|valor)|preco|valores?|orcamento|cotacao)\b/ },
  { id: "caro", label: "Achou caro / pediu desconto", kind: "objecao", re: /\b(caro|cara demais|desconto|mais barato|abaixa|melhor preco|melhora o valor|faz por menos)\b/ },
  { id: "frete", label: "Frete e entrega", kind: "pergunta", re: /\b(frete|entregam?|entrega|envio|enviam|cep|transportadora|retirar|retirada)\b/ },
  { id: "prazo", label: "Prazo e atraso", kind: "objecao", re: /\b(prazo|demora|demorando|atras(o|ado|ada|ou)|quando chega|nao chegou|ate quando)\b/ },
  { id: "estoque", label: "Tem em estoque", kind: "pergunta", re: /\b(tem (em )?estoque|disponivel|pronta entrega|tem esse|voces tem|vcs tem)\b/ },
  { id: "pagamento", label: "Forma de pagamento", kind: "pergunta", re: /\b(pix|boleto|cartao|parcela(s|m|do|r)?|a prazo|faturad[oa]|forma de pagamento)\b/ },
  { id: "compat", label: "Serve / é compatível", kind: "pergunta", re: /\b(serve (em|no|na|para|pra)|compativel|encaixa|modelo|voltagem|110|220v?|medidas?)\b/ },
  { id: "garantia", label: "Garantia e troca", kind: "objecao", re: /\b(garantia|troca(r)?|devolu(cao|coes)|devolver|defeito|quebrou|nao funciona)\b/ },
  { id: "confianca", label: "Dúvida de confiança", kind: "objecao", re: /\b(confiavel|golpe|e seguro|loja fisica|cnpj de voces|original)\b/ },
  { id: "nf", label: "Nota fiscal", kind: "pergunta", re: /\b(nota fiscal|nf-?e?|danfe|xml)\b/ },
  { id: "concorrente", label: "Comparou com concorrente", kind: "objecao", re: /\b(concorrente|outra loja|outro lugar|achei por|vi por|mercado livre|shopee|amazon)\b/ },
];

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Tira links, e-mails e sequências longas de números (telefone, CPF, CNPJ, CEP) antes de mostrar ou mandar para a IA. */
export const redact = (s: string) => s.replace(/https?:\/\/\S+/gi, "[link]").replace(/\S+@\S+\.\S+/g, "[e-mail]").replace(/\d[\d.\-/\s()]{6,}\d/g, "[número]").replace(/\s+/g, " ").trim().slice(0, 160);

export function topicStats(msgs: TopicMsg[]): { stats: TopicStat[]; conversations: number } {
  const all = new Set<string>();
  const conv = new Map<string, Set<string>>(TOPICS.map((t) => [t.id, new Set<string>()]));
  const ex = new Map<string, string[]>(TOPICS.map((t) => [t.id, []]));
  for (const m of msgs) {
    all.add(m.conversation_id);
    const text = norm(String(m.content || ""));
    if (!text) continue;
    for (const t of TOPICS) {
      if (!t.re.test(text)) continue;
      const seen = conv.get(t.id)!;
      if (!seen.has(m.conversation_id)) { const e = redact(String(m.content)); const l = ex.get(t.id)!; if (l.length < 4 && e.length > 5 && !l.includes(e)) l.push(e); }
      seen.add(m.conversation_id);
    }
  }
  return {
    conversations: all.size,
    stats: TOPICS.map((t) => ({ id: t.id, label: t.label, kind: t.kind, conversations: conv.get(t.id)!.size, examples: ex.get(t.id)! }))
      .filter((t) => t.conversations > 0).sort((a, b) => b.conversations - a.conversations),
  };
}
