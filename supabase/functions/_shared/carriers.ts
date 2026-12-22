// Rastreio por transportadora (sem rede): monta o link e as consultas com nota, CPF/CNPJ, CT-e, chave da NF-e ou código.
import type { Track } from "./order-status.ts";

export type CarrierMode = "ssw" | "pagina" | "link" | "desligado";
/** link: o que o cliente recebe. consulta: página que o robô lê (GET) ou "POST endereço | campo={nf}&outro={doc}". */
export type Carrier = { nome: string; modo: CarrierMode; link: string; consulta: string };
export type CarrierConfig = { empresas: Record<string, string>; transportadoras: Carrier[] };
export type Lookup = { danfe: string } | { url: string; body?: string };
export type Freight = { numero_nf?: string | null; transportadora?: string | null; numero_conhecimento?: string | null; empresa?: string | null };
export type TrackData = { nf?: string; doc?: string; cte?: string; chave?: string; codigo?: string; cnpj_loja?: string };

export const CARRIER_KEY = "carrier_tracking_config";
const SSW_LINK = "https://ssw.inf.br/app/tracking/{cnpj_loja}/{nf}";
export const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");
export const carrierKey = (v: unknown) => String(v ?? "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .replace(/\b(LTDA|S\/?A|EIRELI|ME|EPP|TRANSPORTES?|TRANSPORTADORA|LOGISTICA|RODOVIARIOS?|ENCOMENDAS|URGENTES)\b/g, " ").replace(/[^A-Z0-9]+/g, " ").trim();
/** "0", "RETIRA", "O MESMO" etc. não são transportadoras. */
export const realCarrier = (v: unknown) => { const k = carrierKey(v); return k.length >= 3 && !/^\d+$/.test(k) && !/RETIRA|O MESMO|SEM FRETE|PROPRI|^N A$|NAO INFORM|DESTINATARIO|REMETENTE|MERCADO|AMAZON|MAGALU|SHOPEE/.test(k); };

export function findCarrier(cfg: CarrierConfig, name: unknown): Carrier | null {
  const k = carrierKey(name);
  if (!k) return null;
  return cfg.transportadoras.find((c) => carrierKey(c.nome) === k)
    || cfg.transportadoras.find((c) => { const n = carrierKey(c.nome); return n.length >= 5 && (` ${k} `.includes(` ${n} `) || ` ${n} `.includes(` ${k} `)); }) || null;
}

/** Preenche {nf}, {doc}, {cte}, {chave}, {codigo} e {cnpj_loja}. Faltou um dado: devolve vazio, nunca um link quebrado. */
export function fill(template: string, d: TrackData): string {
  let missing = false;
  const out = String(template || "").trim().replace(/\{(nf|doc|cte|chave|codigo|cnpj_loja)\}/g, (_m, k: keyof TrackData) => { const v = String(d[k] || "").trim(); if (!v) missing = true; return encodeURIComponent(v); });
  return missing ? "" : out;
}

export function lookupsOf(c: Carrier, d: TrackData): Lookup[] {
  const list: Lookup[] = [];
  if (c.modo === "ssw") {
    if (digits(d.chave).length === 44) list.push({ danfe: digits(d.chave) });
    const url = fill(SSW_LINK, d);
    if (url) list.push({ url });
  }
  if (c.modo === "ssw" || c.modo === "pagina") {
    const q = fill(c.consulta, d);
    const post = q.match(/^POST\s+(https?:\/\/\S+)\s*\|\s*(.+)$/i);
    if (post) list.push({ url: post[1], body: post[2] });
    else if (/^https?:\/\//i.test(q)) list.push({ url: q });
  }
  return list;
}

export function companyCnpj(cfg: CarrierConfig, empresa: unknown, chave = ""): string {
  if (digits(chave).length === 44) return digits(chave).slice(6, 20); // o CNPJ de quem emitiu está na própria chave
  const list = Object.entries(cfg.empresas).filter(([, c]) => digits(c).length === 14);
  const hit = list.find(([n]) => carrierKey(n) === carrierKey(empresa)) || (list.length === 1 ? list[0] : null);
  return hit ? digits(hit[1]) : "";
}

/** Junta o que o vendedor escreveu no Magento com a nota e a transportadora do módulo de fretes. */
export function resolveTrack(magento: Track | null, freight: Freight | null, cfg: CarrierConfig, doc: string, chave: string): Track | null {
  const c = findCarrier(cfg, freight?.transportadora || magento?.carrier);
  if (!c || c.modo === "desligado") return magento;
  const nf = digits(freight?.numero_nf).replace(/^0+/, "") || (chave ? String(Number(chave.slice(25, 34))) : "");
  const cte = String(freight?.numero_conhecimento || "").trim();
  const data: TrackData = { nf, doc: digits(doc), cte, chave, codigo: magento?.code || "", cnpj_loja: companyCnpj(cfg, freight?.empresa, chave) };
  const lookups = lookupsOf(c, data);
  if (magento?.link) return { ...magento, carrier: magento.carrier || c.nome, nf, lookups };
  const link = fill(c.link, data) || (c.modo === "ssw" ? fill(SSW_LINK, data) : "");
  if (!magento && !(nf && link)) return null;
  return { key: magento?.key || `${carrierKey(c.nome)}|${nf}`, link, code: magento?.code || "", carrier: c.nome, nf, lookups };
}

/** Sugestões de partida. Endereços tirados de busca pública: conferir com o botão Testar antes de salvar. */
export const CARRIER_HINTS: { re: RegExp; carrier: Omit<Carrier, "nome">; note: string }[] = [
  { re: /CORREIOS|SEDEX|\bPAC\b/, carrier: { modo: "link", link: "https://rastreamento.correios.com.br/app/index.php?objeto={codigo}", consulta: "" }, note: "Exige captcha: o robô envia o link, mas não consegue ler o trajeto. Precisa do código do objeto." },
  { re: /SAO MIGUEL/, carrier: { modo: "link", link: "https://portaldocliente.expressosaomiguel.com.br:2041/track", consulta: "" }, note: "O cliente informa CPF/CNPJ e o número da nota ou do CT-e." },
  { re: /CARVALIMA/, carrier: { modo: "ssw", link: "https://cliente.carvalima.com.br/rastrear", consulta: "" }, note: "O cliente informa CPF/CNPJ. Teste se a SSW encontra a nota." },
  { re: /BRASPRESS/, carrier: { modo: "ssw", link: "https://www.braspress.com/", consulta: "" }, note: "O cliente informa CPF/CNPJ e a nota. Teste se a SSW encontra a nota." },
  { re: /RODONAVES|\bRTE\b/, carrier: { modo: "ssw", link: "https://www.rodonaves.com.br/", consulta: "" }, note: "O cliente informa CPF/CNPJ e a nota ou o CT-e. Teste se a SSW encontra a nota." },
];
export function suggestion(nome: string): Carrier & { note: string } {
  const h = CARRIER_HINTS.find((x) => x.re.test(carrierKey(nome)) || x.re.test(nome.toUpperCase()));
  return { nome, ...(h?.carrier || { modo: "ssw" as const, link: "", consulta: "" }), note: h?.note || "Endereço não encontrado: teste pela SSW ou cole o link de rastreio da empresa." };
}
