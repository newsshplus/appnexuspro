import { describe, expect, it } from "vitest";
import { salesRank } from "@/lib/intelligence/salesRank";
import { cleanHtml, compare, dropInvented, finish, gainPct, invented, lostNumbers, mediaOf, plain, readJson, scoreField, seeds, sortTerms, withMedia } from "../../supabase/functions/_shared/seo";

const name = "Alicate Corte Diagonal 7.5 pol. evolv - 10053 Craftsman", html = "<p><strong>Alicate corte diagonal 7.5 pol.&nbsp;</strong></p><p>Fabricado em a&ccedil;o temperado;</p><p>Alta resist&ecirc;ncia;</p>", source = `${name}\n${html}`;
describe("texto do produto", () => {
  it("mostra como a pessoa lê e não deixa passar código", () => {
    expect(plain(html)).toBe("Alicate corte diagonal 7.5 pol.\nFabricado em aço temperado;\nAlta resistência;");
    expect(cleanHtml('<h1 onclick="x()">A</h1><script>alert(1)</script><img src=x onerror=alert(1)><p style="x">B</p><img src=x onerror=alert(1) ')).toBe("<h2>A</h2><p>B</p>&lt;img src=x onerror=alert(1)");
  });
  it("mantém foto, vídeo e arquivo do texto antigo", () => {
    const old = '<p>x</p><img src="a.jpg"><iframe src="https://y"></iframe><a href="m.pdf">Manual</a>', m = mediaOf(old); expect(m).toHaveLength(3);
    const out = withMedia("<p>novo</p>", m); for (const x of m) expect(out).toContain(x); expect(mediaOf(out)).toHaveLength(3);
  });
  it("acha o começo pesquisável do nome e separa outra marca", () => {
    expect(seeds(name)).toEqual(["alicate corte diagonal evolv", "alicate corte diagonal", "alicate corte"]);
    expect(sortTerms(["alicate de corte diagonal", "alicate corte tramontina", "alicate corte diagonal preço", "Alicates de Corte"], source)).toEqual({ use: ["alicate de corte diagonal", "Alicates de Corte"], related: ["alicate corte tramontina"] });
  });
  it("outra medida não serve e o tipo do produto sozinho serve", () => {
    expect(sortTerms(["alicate corte diagonal 8", "alicate corte", "alicate corte diagonal", "alicate", "corte"], source)).toEqual({ use: ["alicate corte diagonal", "alicate"], related: ["alicate corte diagonal 8", "corte"] });
  });
  it("não aceita dado inventado e avisa o que sumiu", () => {
    expect(invented("Aço temperado, 7,5 pol, 10053", source)).toEqual([]); expect(invented("Pesa 300 g e tem garantia", source)).toEqual(["300", "garantia"]);
    expect(dropInvented("<h2>Uso</h2><p>Corta fios. Tem garantia de 2 anos.</p><ul><li>Aço temperado</li><li>Mede 190 mm</li></ul>", source)).toBe("<h2>Uso</h2><p>Corta fios.</p><ul><li>Aço temperado</li></ul>");
    expect(lostNumbers("7.5 pol e 10053", "modelo 10053")).toEqual(["7.5"]);
    expect(finish({ name: "Alicate de Corte Diagonal 200 mm", description: 5 }, source)).toMatchObject({ name: "", description: "" });
  });
  it("nota sobe com texto melhor, vazio vira novo e pior não entra", () => {
    const old = { name, meta_title: "", meta_description: "", short_description: name, description: html };
    const neu = { name: "Alicate de Corte Diagonal 7.5 pol. Evolv 10053 Craftsman", meta_title: "Alicate de Corte Diagonal 7.5 pol. Craftsman Evolv", meta_description: "Alicate de corte diagonal Craftsman Evolv de 7.5 polegadas, em aço temperado, para cortar fios e arames com apoio firme. Confira os detalhes.", short_description: "<ul><li>Alicate de corte diagonal de 7.5 pol.</li><li>Feito em aço temperado</li><li>Marca Craftsman, linha Evolv</li></ul>", description: "" };
    const c = compare(old, neu, ["alicate de corte diagonal"]); expect(c.meta_title).toMatchObject({ before: 0, gain: null, better: true }); expect(c.short_description.gain).toBeGreaterThan(20); expect(c.meta_description.after).toBeGreaterThan(90); expect(c.description.better).toBe(false);
    expect(gainPct(50, 85)).toBe(70); expect(scoreField("name", "ALICATE", [], name).score).toBeLessThan(scoreField("name", name, [], name).score);
  });
  it("lê a resposta da IA mesmo com texto em volta", () => { expect(readJson('Aqui: ```json\n{"name":"x"}\n```')).toEqual({ name: "x" }); expect(readJson("data: nada")).toBeNull(); });
});
it("ordem por vendas: mais, menos e quem parou", () => {
  const now = new Date("2026-12-22T12:00:00"), d = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10), row = (sku: string, n: number, q: number) => ({ sku, descricao: sku, data_pedido: d(n), quantidade: q, valor_faturavel: q * 10, cliente: null, customer_email: null, customer_phone: null });
  const rows = [row("TOP", 10, 50), row("TOP", 200, 40), row("PAROU", 200, 30), row("PAROU", 400, 30), row("POUCO", 20, 1)], stock = new Map([["TOP", 5], ["ZERO", 9], ["POUCO", 2], ["SEM", 0]]);
  expect(salesRank(rows, stock, "mais", now).map((x) => x.sku)).toEqual(["TOP", "PAROU", "POUCO"]); expect(salesRank(rows, stock, "menos", now).map((x) => x.sku)).toEqual(["ZERO", "POUCO", "TOP"]); expect(salesRank(rows, stock, "parou", now).map((x) => x.sku)).toEqual(["PAROU"]);
});
