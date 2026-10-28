/** Normaliza telefone brasileiro para o formato E.164 sem "+" (ex.: 5511999998888). */
export function normalizeBrPhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (!d) return "";
  // 10/11 dígitos = DDD + número (sem DDI): prefixa 55.
  if ((d.length === 10 || d.length === 11) && !d.startsWith("55")) d = `55${d}`;
  // 55 + DDD + 8 dígitos de celular antigo (sem o 9): insere o 9 para celulares.
  if (d.startsWith("55") && d.length === 12 && /^[6-9]/.test(d[4])) d = `${d.slice(0, 4)}9${d.slice(4)}`;
  return d;
}
