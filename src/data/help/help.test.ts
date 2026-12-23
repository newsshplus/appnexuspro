import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { GUIDE } from "@/lib/intelligence/guide";
import { HELP_GROUPS, HELP_TOPICS, searchHelp, topicsForPage } from "./index";

const first = (u: string, tabs: string[] = []) => { const [p, q = ""] = u.split("?"); return topicsForPage(p, q ? `?${q}` : "", tabs)[0]?.id; };
const read = (f: string) => readFileSync(f, "utf8");

describe("Central de Ajuda", () => {
  it("não repete código e todo tópico tem conteúdo de verdade", () => {
    expect(new Set(HELP_TOPICS.map((t) => t.id)).size).toBe(HELP_TOPICS.length);
    for (const t of HELP_TOPICS) { expect(t.what.length, t.id).toBeGreaterThan(30); expect(t.steps.length, t.id).toBeGreaterThan(2); expect(t.ask, t.id).toBeTruthy(); }
  });
  it("abre primeiro a ajuda da própria página", () => {
    for (const t of HELP_TOPICS) if (t.url && t.group !== "Primeiros passos" && !["cfg-outras", "ven-inteligencia"].includes(t.id)) expect(first(t.url, t.tab ? [t.tab] : []), t.id).toBe(t.id);
  });
  it("entende a página sem aba no endereço e a aba com contagem", () => {
    expect(first("/")).toBe("p-dash");
    expect(first("/vendas")).toBe("ven-meu-dia");
    expect(first("/vendas?tab=inteligencia")).toBe("i-briefing");
    expect(first("/atendimento")).toBe("ate-metricas");
    expect(first("/crm")).toBe("p-crm");
    expect(first("/admin")).toBe("adm-users");
    expect(first("/link/abc")).toBe("adm-links");
    expect(first("/operacoes?tab=compras-china", ["Alertas & erros (3)"])).toBe("ch-alertas");
  });
  it("tem tutorial de todas as análises", () => {
    for (const v of Object.keys(GUIDE)) expect(HELP_TOPICS.some((t) => t.id === `i-${v}`), v).toBe(true);
  });
  it("tem tutorial de todas as abas das páginas com seletor", () => {
    const pages: Record<string, string> = { "/vendas": "src/pages/hubs/VendasHub.tsx", "/atendimento": "src/pages/hubs/AtendimentoHub.tsx", "/ia": "src/pages/hubs/IAHub.tsx", "/operacoes": "src/pages/hubs/OperacoesHub.tsx" };
    for (const [path, file] of Object.entries(pages)) {
      const keys = [...read(file).matchAll(/\b(?:value|key|id): "([a-z0-9-]+)"/g)].map((m) => m[1]);
      expect(keys.length, file).toBeGreaterThan(3);
      for (const k of keys) { const top = topicsForPage(path, `?tab=${k}`)[0]; expect(`${top?.url || ""} ${(top?.also || []).join(" ")}`, `${path} ${k}`).toContain(`tab=${k}`); }
    }
  });
  it("todas as imagens e vídeos citados existem, e nenhum sobra", () => {
    const telas = new Set(readdirSync("public/help/telas")), gifs = new Set(readdirSync("public/help/gif"));
    const usedT = new Set(HELP_TOPICS.flatMap((t) => (t.img ?? [[t.id]]).map((x) => `${x[0]}.webp`))), usedG = new Set(HELP_TOPICS.flatMap((t) => (t.gif || []).map((x) => `${x[0]}.gif`)));
    expect([...usedT].filter((x) => !telas.has(x))).toEqual([]);
    expect([...usedG].filter((x) => !gifs.has(x))).toEqual([]);
    expect([...telas].filter((x) => !usedT.has(x))).toEqual([]);
    expect([...gifs].filter((x) => !usedG.has(x))).toEqual([]);
  });
  it("procura sem acento e põe o título na frente", () => {
    expect(searchHelp("comissao").length).toBeGreaterThan(0);
    expect(searchHelp("curva abc")[0].id).toBe("i-abc");
    expect(searchHelp("resumo diario")[0].id).toBe("ate-resumo-diario");
    expect(searchHelp("xyzabc")).toEqual([]);
    expect(HELP_GROUPS[0]).toBe("Primeiros passos");
  });
});
