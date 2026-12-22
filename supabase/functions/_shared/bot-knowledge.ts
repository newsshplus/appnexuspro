// Respostas oficiais da loja (cadastradas pelo gestor) e horário da equipe, para o robô não passar adiante o que já tem resposta.
import { stemWord } from "./whatsapp-magento-catalog.ts";

export type Faq = { id: string; q: string; a: string };
export const FAQ_KEY = "chatbot_faq", FAQ_MAX = 80;
const STOP = new Set("a o as os um uma de da do das dos e ou em no na nos nas para pra por com sem que qual quais como quando onde quanto voce voces vcs vc eu me meu minha seu sua tem tenho ter e ser sao esta isso esse essa este bom boa dia tarde noite ola oi loja produto dao fazem faz pode posso gostaria saber quero".split(" "));
const words = (t: string) => [...new Set(String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w) && !STOP.has(w.replace(/s$/, ""))).map(stemWord))];

export async function loadFaq(sb: any): Promise<Faq[]> {
  try {
    const { data } = await sb.from("system_settings").select("value").eq("key", FAQ_KEY).maybeSingle();
    const list = JSON.parse(data?.value || "[]");
    return Array.isArray(list) ? list.filter((f) => f?.q && f?.a) : [];
  } catch { return []; }
}
/** As respostas que têm a ver com a mensagem. `sure`: a pergunta é praticamente a mesma que foi cadastrada. */
export function matchFaq(list: Faq[], text: string): { items: Faq[]; sure: boolean } {
  const said = words(text);
  if (!said.length) return { items: [], sure: false };
  const ranked = list.map((f) => {
    const q = words(f.q), hit = q.filter((w) => said.includes(w)).length, inAnswer = words(f.a).filter((w) => said.includes(w)).length;
    return { f, share: q.length ? hit / q.length : 0, covers: hit / said.length, score: hit * 3 + inAnswer };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score || b.share - a.share);
  return { items: ranked.slice(0, 5).map((x) => x.f), sure: ranked.some((x) => x.share >= 0.6 && x.covers >= 0.5) };
}

export type Hours = Record<number, { open: boolean; opens: number; closes: number }>; // 1=seg..7=dom, minutos do dia em Brasília
/** null = horário não cadastrado: o robô não promete hora nenhuma. */
export async function loadTeamHours(sb: any): Promise<Hours | null> {
  try {
    const { data } = await sb.from("crm_business_hours").select("weekday,is_open,opens_at,closes_at");
    if (!data?.length) return null;
    const m = (t: unknown) => { const [h, x] = String(t || "0:0").split(":"); return Number(h) * 60 + Number(x || 0); };
    return Object.fromEntries(data.map((r: any) => [r.weekday, { open: !!r.is_open && m(r.closes_at) > m(r.opens_at), opens: m(r.opens_at), closes: m(r.closes_at) }]));
  } catch { return null; }
}
const DAYS = ["", "segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];
/** Quando a equipe volta ("hoje às 13h30", "segunda-feira às 8h"). null = está aberta agora ou sem horário cadastrado. */
export function teamReturns(h: Hours | null, now = Date.now()): string | null {
  if (!h) return null;
  const l = new Date(now - 3 * 3600_000), wd = ((l.getUTCDay() + 6) % 7) + 1, min = l.getUTCHours() * 60 + l.getUTCMinutes();
  if (h[wd]?.open && min >= h[wd].opens && min < h[wd].closes) return null;
  for (let d = 0; d <= 7; d++) {
    const day = ((wd - 1 + d) % 7) + 1, w = h[day];
    if (!w?.open || (d === 0 && min >= w.opens)) continue;
    const at = `${Math.floor(w.opens / 60)}h${w.opens % 60 ? String(w.opens % 60).padStart(2, "0") : ""}`;
    return `${d === 0 ? "hoje" : d === 1 ? "amanhã" : DAYS[day]} às ${at}`;
  }
  return null;
}
export function storeContext(items: Faq[], returns: string | null): string {
  return [
    items.length ? `RESPOSTAS OFICIAIS DA LOJA (escritas pela equipe, são verdade):\n${items.map((f) => `P: ${f.q}\nR: ${f.a}`).join("\n")}` : "",
    returns ? `EQUIPE HUMANA: fora do horário agora, volta ${returns}. Continua atendendo normalmente; se precisar de uma pessoa ou de ligação, diz que será quando a equipe voltar, nunca "agora" ou "em instantes".` : "",
  ].filter(Boolean).join("\n\n");
}
/** Tira contatos do texto antes de sugerir como pergunta ou resposta pronta. */
export const scrub = (t: unknown) => String(t ?? "").replace(/\S+@\S+/g, "").replace(/\+?\d[\d\s()./-]{8,}\d/g, "").replace(/[ \t]+/g, " ").trim();
