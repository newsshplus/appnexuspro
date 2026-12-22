// Utilitários de CNPJ: extração do texto, validação dos dígitos e consulta à BrasilAPI (gratuita).

export const onlyDigits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

export function isValidCnpj(value: unknown): boolean {
  const c = onlyDigits(value);
  if (c.length !== 14 || /^(\d)\1{13}$/.test(c)) return false;
  const calc = (len: number) => {
    let sum = 0;
    let pos = len - 7;
    for (let i = len; i >= 1; i--) {
      sum += Number(c[len - i]) * pos--;
      if (pos < 2) pos = 9;
    }
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(c[12]) && calc(13) === Number(c[13]);
}

/** Primeiro CNPJ válido encontrado no texto (rodapés de sites quase sempre trazem "CNPJ: 00.000.000/0000-00"). */
export function extractCnpj(text: unknown): string | null {
  const s = String(text ?? "");
  const re = /(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g;
  for (const m of s.matchAll(re)) {
    const d = onlyDigits(m[0]);
    if (isValidCnpj(d)) return d;
  }
  return null;
}

/** Todos os CNPJs válidos do texto, sem repetir, na ordem em que aparecem. */
export function extractCnpjs(text: unknown): string[] {
  const all = String(text ?? "").matchAll(/(?<!\d)\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?!\d)/g);
  return [...new Set([...all].map((m) => onlyDigits(m[0])).filter(isValidCnpj))];
}

export interface CnpjInfo {
  cnpj: string;
  razao_social: string | null;
  situacao: string | null;
  abertura: string | null; // AAAA-MM-DD
  porte: string | null;
  capital: number | null;
  cnae: string | null;
  endereco: string | null; // logradouro, número, bairro, cidade/UF, CEP
  telefone: string | null;
  email: string | null;
}

export type CnpjLookup = { ok: true; info: CnpjInfo } | { ok: false; notFound: boolean; error: string };

export async function fetchCnpjInfo(cnpj: string, fetchImpl: typeof fetch = fetch): Promise<CnpjLookup> {
  const d = onlyDigits(cnpj);
  if (!isValidCnpj(d)) return { ok: false, notFound: true, error: "CNPJ inválido" };
  try {
    const r = await fetchImpl(`https://brasilapi.com.br/api/cnpj/v1/${d}`, { signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { ok: false, notFound: true, error: "CNPJ não encontrado na BrasilAPI" };
    if (!r.ok) return { ok: false, notFound: false, error: `BrasilAPI HTTP ${r.status}` };
    const j = await r.json();
    return {
      ok: true,
      info: {
        cnpj: d,
        razao_social: j.razao_social ?? null,
        situacao: j.descricao_situacao_cadastral ?? null,
        abertura: j.data_inicio_atividade ?? null,
        porte: j.porte ?? j.descricao_porte ?? null,
        capital: j.capital_social != null ? Number(j.capital_social) : null,
        cnae: j.cnae_fiscal_descricao ?? null,
        endereco: formatAddress(j),
        telefone: j.ddd_telefone_1 ? String(j.ddd_telefone_1) : null,
        email: j.email ? String(j.email).toLowerCase() : null,
      },
    };
  } catch (e) {
    return { ok: false, notFound: false, error: String((e as Error)?.message || e) };
  }
}

function formatAddress(j: any): string | null {
  const street = [j.descricao_tipo_de_logradouro, j.logradouro].filter(Boolean).join(" ").trim();
  const line1 = [street, j.numero && j.numero !== "S/N" ? j.numero : null].filter(Boolean).join(", ");
  const parts = [line1, j.complemento, j.bairro, [j.municipio, j.uf].filter(Boolean).join("/"), j.cep ? `CEP ${String(j.cep).replace(/^(\d{5})(\d{3})$/, "$1-$2")}` : null]
    .map((x) => String(x ?? "").trim()).filter(Boolean);
  return parts.length ? parts.join(" - ") : null;
}
