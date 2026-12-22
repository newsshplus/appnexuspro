// Nota do atendimento (sem rede), para poder ser testada.
export interface Coaching { score: number; checks: { label: string; points: number }[]; good: string[]; improve: string[]; next: string }
const CHECKS: Record<string, string> = { necessidade: "Entendeu o que o cliente precisa", resposta: "Respondeu o que foi perguntado", objecao: "Tratou dúvidas e objeções", avanco: "Conduziu para o próximo passo", clareza: "Foi claro e cordial" };

/** A IA dá 0, 1 ou 2 por item (null = não se aplica); a nota de 0 a 10 é calculada aqui, sempre do mesmo jeito. */
export function parseCoaching(raw: string): Coaching | null {
  let p: any;
  try { p = JSON.parse(raw.slice(raw.indexOf("{"), raw.lastIndexOf("}") + 1)); } catch (_) { return null; }
  const checks = Object.entries(CHECKS).filter(([k]) => [0, 1, 2].includes(p?.itens?.[k])).map(([k, label]) => ({ label, points: p.itens[k] as number }));
  if (checks.length < 2) return null;
  const list = (v: unknown) => (Array.isArray(v) ? v : []).map((x) => String(x).trim().slice(0, 300)).filter(Boolean).slice(0, 3);
  return { score: Math.round((checks.reduce((a, c) => a + c.points, 0) / (checks.length * 2)) * 100) / 10, checks, good: list(p.acertos), improve: list(p.melhorar), next: typeof p.proxima_mensagem === "string" ? p.proxima_mensagem.trim().slice(0, 800) : "" };
}
