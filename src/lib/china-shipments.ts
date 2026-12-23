import { brDate } from "../../supabase/functions/_shared/china-codes";
/** Embarques da China lidos da aba IMPORTAÇÕES. Mesma leitura no dashboard e em Compras China. */
export const IMPORTS_CSV = "https://docs.google.com/spreadsheets/d/1_3-HqgglVEQw37jICmjvFT_XX6z9bccyjOgoML2SSg4/export?format=csv&gid=348555235";
export const shipmentPath = (ref: string) => `/operacoes?tab=compras-china&pedido=${encodeURIComponent(ref)}`;
const DAY = 86_400_000, txt = (v: unknown) => String(v ?? "").trim(), plain = (v: unknown) => txt(v).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const day = (br: string) => { const m = br.match(/^(\d{2})\/(\d{2})\/(\d{4})$/); return m ? Date.UTC(+m[3], +m[2] - 1, +m[1]) / DAY : null; };
const br = (d: number) => new Date(d * DAY).toISOString().slice(0, 10).split("-").reverse().join("/");
/** "33.345,44" e "11232" em dólar. */
const usd = (v: unknown) => { const s = txt(v).replace(/[^\d.,]/g, ""); if (!s) return null; const n = Number(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : /\.\d{3}$/.test(s) ? s.replace(/\./g, "") : s); return Number.isFinite(n) && n > 0 ? n : null; };

/** Linha de pedido: nome com número do pedido. Os pedidos mais novos ainda não têm número na primeira coluna. */
export const isOrderRow = (r: string[]) => !!txt(r[1]) && plain(r[1]) !== "fornecedor" && (/^\d+$/.test(txt(r[0])) || (/[a-z]/i.test(txt(r[1])) && /\d/.test(txt(r[1])) && [3, 13, 16, 18].some((j) => !!txt(r[j]))));
export function orderOf(ref: string): { name: string; orders: string[] } {
  const m = txt(ref).match(/^(.*?)\s*(\d[\d,\se?]*)(.*)$/i); return m ? { name: plain(m[1]), orders: m[2].match(/\d+/g) || [] } : { name: plain(ref), orders: [] };
}
/** "DONG 2" é o bloco "2ª" da aba DONG. Os nomes variam: "XIANXIAN" e "XIAN XIAN Joy", "WINNER Longarina" e "Longarina Winner". */
export function sameOrder(ref: string, sheet: string, quote: string): boolean {
  const { name, orders } = orderOf(ref), q = txt(quote).match(/\d+/)?.[0]; if (!name || !q || !orders.includes(q)) return false;
  const words = name.split(" "), tab = plain(sheet), tight = tab.replace(/ /g, ""); if (name.length < 3) return tab.split(" ")[0] === name;
  return tight.startsWith(name.replace(/ /g, "")) || words.every((w) => w.length > 2 && tab.split(" ").includes(w));
}

export interface Shipment {
  ref: string; empresa: string; invoice: string; trade: string; usd: number | null; cbm: string; containers: string;
  shipped: string; /** Dias desde o embarque; negativo = ainda vai embarcar. */ sailing: number | null;
  eta: string; /** Dias até o navio chegar; negativo = a previsão já passou. */ days: number | null;
  /** Chegada provável no galpão: previsão do navio mais a demora de costume dos últimos pedidos. */ store: string; storeDays: number | null;
  stage: "mar" | "embarcar" | "sem-previsao" | "pedido"; note: string; paid30: boolean; paid70: boolean;
}
export interface Shipments { list: Shipment[]; /** Mediana de dias entre a previsão do navio e o galpão. */ usual: number | null; sample: number }

/** Data com ano digitado errado ("17/01/0207"): usa o ano que faz sentido depois do embarque. */
function fixed(v: unknown, after: number | null, today: number): { at: string; typo: boolean } {
  const ok = brDate(v); if (ok) return { at: ok, typo: false };
  const m = txt(v).match(/^(\d{1,2})\/(\d{1,2})\/\d{3,4}$/); if (!m || +m[1] > 31 || +m[2] > 12 || !+m[1] || !+m[2]) return { at: "", typo: false };
  const base = after ?? today, year = new Date(base * DAY).getUTCFullYear(), d = [year, year + 1].map((y) => Date.UTC(y, +m[2] - 1, +m[1]) / DAY).find((x) => x >= base); return d === undefined ? { at: "", typo: false } : { at: br(d), typo: true };
}

export function readShipments(rows: string[][], now = new Date()): Shipments {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / DAY, orders = rows.filter(isOrderRow), gaps: number[] = [];
  for (const r of orders) { const e = day(brDate(r[21])), g = day(brDate(r[23])); if (e !== null && g !== null && today - g < 730 && g - e > -30 && g - e < 90) gaps.push(g - e); }
  gaps.sort((a, b) => a - b); const usual = gaps.length >= 5 ? Math.max(0, gaps[Math.floor(gaps.length / 2)]) : null;
  const list = orders.flatMap((r): Shipment[] => {
    if (brDate(r[23]) || (brDate(r[22]) && day(brDate(r[22]))! <= today - 60)) return []; // já chegou, ou importação antiga sem a data do galpão
    const doubt = /\?/.test(txt(r[20])), s = doubt ? { at: "", typo: false } : fixed(r[20], null, today), shipped = day(s.at), e = fixed(r[21], shipped, today), eta = day(e.at); if ((eta !== null && today - eta > 200) || (eta === null && (shipped === null ? /^\d+$/.test(txt(r[0])) : today - shipped > 300))) return []; // antigo, só faltou dar baixa
    const notes = [e.typo && `Na planilha a previsão está como "${txt(r[21])}". Considerei ${e.at}.`, s.typo && `Na planilha o embarque está como "${txt(r[20])}". Considerei ${s.at}.`, doubt && `Na planilha o embarque está como "${txt(r[20])}", com interrogação. Não contei como embarcado.`, eta !== null && eta < today && "A previsão já passou e não há data de chegada no galpão."].filter(Boolean) as string[];
    const store = eta !== null && usual !== null ? eta + usual : null;
    return [{ ref: txt(r[1]), empresa: txt(r[13]), invoice: txt(r[18]), trade: txt(r[19]), usd: usd(r[3]), cbm: txt(r[15]), containers: txt(r[16]), shipped: s.at, sailing: shipped === null ? null : today - shipped, eta: e.at, days: eta === null ? null : eta - today, store: store === null ? "" : br(store), storeDays: store === null ? null : store - today, stage: shipped !== null && shipped > today ? "embarcar" : eta !== null ? "mar" : shipped !== null ? "sem-previsao" : "pedido", note: notes.join(" "), paid30: !!brDate(r[4]), paid70: !!brDate(r[7]) }];
  });
  const rank = { mar: 0, embarcar: 1, "sem-previsao": 2, pedido: 3 }; return { list: list.sort((a, b) => rank[a.stage] - rank[b.stage] || (a.days ?? 1e6) - (b.days ?? 1e6)), usual, sample: gaps.length };
}
export const dueText = (d: number) => (d > 1 ? `chega em ${d} dias` : d === 1 ? "chega amanhã" : d === 0 ? "chega hoje" : `previsão passou há ${-d} ${d === -1 ? "dia" : "dias"}`);
