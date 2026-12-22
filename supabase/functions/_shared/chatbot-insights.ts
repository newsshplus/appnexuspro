const RULES: [RegExp, string][] = [
  [/P[oó]s-venda:/i, "Troca, defeito ou cancelamento"],
  [/^Compra para empresa|^Quantidade grande/i, "Empresa ou quantidade grande"],
  [/insiste em desconto/i, "Desconto ou negociação"],
  [/^Cliente pediu a nota fiscal/i, "Pedido de nota fiscal"],
  [/enviou um documento/i, "Cliente enviou um arquivo"],
  [/PRIORIDADE/, "Cliente irritado"],
  [/n[aã]o entendeu o cliente/i, "Robô não entendeu o cliente"],
  [/repetindo a mesma resposta/i, "Robô se repetiu"],
  [/diz que j[aá] pagou/i, "Cliente diz que já pagou"],
  [/^pedido de atendimento humano/i, "Cliente pediu uma pessoa"],
  [/pedido n[aã]o localizado|consulta de pedido/i, "Pedido não localizado"],
  [/comprovante|nota fiscal|defeito/i, "Foto de comprovante, nota ou defeito"],
  [/^Resposta da IA sem dado confirmado/i, "Robô sem certeza da resposta"],
  [/estoque|stock/i, "Estoque insuficiente ou não confirmado"],
  [/n[aã]o localizado|n[aã]o encontrado|nenhum produto|n[aã]o identificado|cat[aá]logo|magento/i, "Produto não encontrado"],
  [/n[aã]o conseguiu responder|indispon[ií]vel|erro/i, "Falha técnica do robô"],
  [/desconto|negocia/i, "Desconto ou negociação"],
  [/confian/i, "Robô sem certeza da resposta"],
];
/** Junta os motivos escritos em texto livre em poucos grupos, do mais comum ao menos. */
export function groupReasons(reasons: (string | null | undefined)[]): { label: string; count: number; example: string }[] {
  const m = new Map<string, { label: string; count: number; example: string }>();
  for (const raw of reasons) {
    const r = String(raw || "").trim();
    const label = RULES.find(([re]) => re.test(r))?.[1] || "Outros assuntos";
    const cur = m.get(label) || { label, count: 0, example: r.slice(0, 140) };
    cur.count++; m.set(label, cur);
  }
  return [...m.values()].sort((a, b) => b.count - a.count);
}
