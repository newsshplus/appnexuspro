import { INTELIGENCIA } from "./inteligencia";
import { VENDAS } from "./vendas";
import { OPERACAO } from "./operacao";
import { GERAIS, GESTAO } from "./gestao";
import type { HelpTopic } from "./types";

export type { HelpTopic } from "./types";
const inicio = GERAIS.filter((t) => t.group === "Primeiros passos"), erros = GERAIS.filter((t) => t.group !== "Primeiros passos");
export const HELP_TOPICS: HelpTopic[] = [...inicio, ...VENDAS, ...INTELIGENCIA, ...OPERACAO, ...GESTAO, ...erros];
export const HELP_GROUPS = [...new Set(HELP_TOPICS.map((t) => t.group))];

/** Tela que abre quando o endereço não diz a aba. */
const DEFAULTS: Record<string, Record<string, string>> = {
  "/vendas": { tab: "meu-dia" }, "/atendimento": { tab: "metricas" }, "/ia": { tab: "estudio" }, "/operacoes": { tab: "importar" },
  "/admin": { tab: "users" }, "/crm": { tab: "contacts" }, "/fiscal": { tab: "simulador" },
  "/vendas?inteligencia": { painel: "briefing" }, "/operacoes?ecommerce": { sub: "auditoria" }, "/operacoes?catalogo": { sub: "catalogo" },
};
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const clean = (s: string) => plain(s).replace(/\s*\(\d+\)\s*$/, "").trim();

/** Tópicos da tela aberta, do mais específico para o mais geral. `tabs` são os textos das abas internas abertas. */
export function topicsForPage(pathname: string, search: string, tabs: string[] = []): HelpTopic[] {
  const path = pathname.replace(/\/+$/, "") || "/", here = new URLSearchParams(search);
  const fill = (d?: Record<string, string>) => { for (const [k, v] of Object.entries(d || {})) if (!here.get(k)) here.set(k, v); };
  fill(DEFAULTS[path]); fill(DEFAULTS[`${path}?${here.get("tab")}`]);
  const open = new Set(tabs.map(clean));
  const score = (t: HelpTopic) => {
    let best = 0;
    for (const u of [t.url, ...(t.also || [])]) {
      if (!u) continue;
      const [p, q = ""] = u.split("?"), want = [...new URLSearchParams(q)];
      if (path !== p && !(p !== "/" && path.startsWith(p + "/"))) continue;
      if (want.some(([k, v]) => here.get(k) !== v)) continue;
      best = Math.max(best, 1 + want.length * 2 + (u === t.url ? 0.5 : 0));
    }
    return best && t.group !== "Primeiros passos" ? best + (t.tab && open.has(clean(t.tab)) ? 5 : 0) : best / 10;
  };
  return HELP_TOPICS.map((t) => ({ t, s: score(t) })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.t);
}

const INDEX = HELP_TOPICS.map((t) => ({ t, title: plain(`${t.title} ${t.ask || ""}`), all: plain([t.title, t.ask, t.menu, t.what, t.when, ...t.steps, ...(t.read || []).flat(), ...(t.problems || []).flat(), ...(t.tips || [])].join(" ")) }));
/** Busca sem depender de acento. Quem tem a palavra no título vem antes. */
export function searchHelp(query: string): HelpTopic[] {
  const words = plain(query).split(/\s+/).filter((w) => w.length > 2 || /\d/.test(w));
  if (!words.length) return [];
  return INDEX.map((x) => ({ t: x.t, s: words.every((w) => x.all.includes(w)) ? 1 + words.filter((w) => x.title.includes(w)).length : 0 })).filter((x) => x.s).sort((a, b) => b.s - a.s).map((x) => x.t);
}
