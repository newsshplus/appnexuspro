// CORS restrito ao(s) domínio(s) oficial(is). Configure no serviço de funções:
//   ALLOWED_ORIGIN=https://app.seudominio.com            (um domínio)
//   ALLOWED_ORIGIN=https://app.seudominio.com,https://preview.seudominio.com   (vários)
// Sem a variável, as funções continuam abertas ("*") e registram um aviso no log: defina-a o quanto antes.

const parse = (raw: string | undefined) =>
  String(raw ?? "").split(",").map((s) => s.trim().replace(/\/+$/, "")).filter(Boolean);

export const ALLOWED_ORIGINS: string[] = parse(Deno.env.get("ALLOWED_ORIGIN"));

if (ALLOWED_ORIGINS.length === 0) {
  console.warn("[cors] ALLOWED_ORIGIN não definido: CORS aberto (*). Defina ALLOWED_ORIGIN=https://seu-dominio no serviço de funções.");
}

/** Valor padrão usado nos objetos corsHeaders de cada função (o guard ajusta por requisição quando há vários domínios). */
export const ALLOWED_ORIGIN: string = ALLOWED_ORIGINS[0] ?? "*";

/** Origem a devolver para esta requisição: a própria origem se estiver na lista; senão a primeira permitida. */
export function pickOrigin(req: Request): string {
  if (ALLOWED_ORIGINS.length === 0) return "*";
  const origin = (req.headers.get("origin") || "").replace(/\/+$/, "");
  return ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
}
