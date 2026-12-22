// Teste A/B do disparo: as duas mensagens vão no mesmo campo, separadas por uma linha "===B===".
// A versão de cada contato sai do telefone, então o envio e o relatório chegam sempre à mesma resposta.
const SEP = /\r?\n===B===\r?\n/;
export const joinAb = (a: string, b?: string | null) => (b?.trim() ? `${a.trim()}\n===B===\n${b.trim()}` : a.trim());
export function splitAb(message: string): { a: string; b: string | null } {
  const [a, ...rest] = String(message || "").split(SEP);
  const b = rest.join("\n").trim();
  return { a: a.trim(), b: b || null };
}
export function abVariant(phone: string): "A" | "B" {
  let h = 2166136261;
  for (const c of String(phone).replace(/\D/g, "").slice(-8)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  return (h >>> 0) % 2 ? "B" : "A";
}
export const messageFor = (message: string, phone: string) => { const { a, b } = splitAb(message); return b && abVariant(phone) === "B" ? b : a; };
