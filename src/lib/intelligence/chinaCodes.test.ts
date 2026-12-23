import { describe, expect, it } from "vitest";
import { utils } from "xlsx";
import { exactCells, fillSizes } from "@/pages/ComprasChinaPage";
import { isOrderRow, readShipments, sameOrder } from "@/lib/china-shipments";
import { arrivedOn, blockInfo, dayIn, eanAdvice, fixFor, fixHeader, groupProducts, ncmAdvice, ncmsIn, readAll, readSheet, validEan, volumeIn, type NcmInfo } from "../../../supabase/functions/_shared/china-codes";

const HEAD = (sku = "SKU") => ["FOTO", "PRODUTO", "Caracteristica", "QTY", "VALOR DE COMPRA", "TOTAL QTYxVALOR", "CODIGO FABRICANTE", sku, "BARCODE", "", "", "", "", "", "", "NCM"], Q = ["QUOTE", "IMPORTADOR", "PAGAMENTOS USD"], T = (d: string) => ["", "", "", "", "", "", "", "", "", "", "", "", "", d];
const it1 = (code: string, sku: string, ean: string, ncm: string) => ["", "Motor", "", "10", "5", "50", code, sku, ean, "", "", "", "", "", "", ncm], A = "7908144207114", B = "7908144211401";
const sheet = [HEAD(), Q, ["1ª"], T("5/17/2022"), HEAD("NCM"), it1("M-100", "00966", A, "8501.10.10"), it1("M-200", "77", "85011010", ""), ["TOTAL", "", "", "20"], Q, ["2ª"], T("30/07/23"), HEAD(), it1("M-100", "966", "", "8502.20.11 fiscal pediu 8503.00.10"), it1("M-100", "", "", "")];
describe("códigos da planilha", () => {
  it("decide pelo conteúdo: título NCM sobre SKU, NCM no lugar do EAN, zero à esquerda e linha sem SKU", () => {
    const r = readSheet("X", sheet); expect(r.map((x) => [x.row, x.sku, x.eans.length, x.ncms.join()])).toEqual([[6, "00966", 1, "85011010"], [7, "77", 0, "85011010"], [13, "966", 0, "85022011"], [14, "", 0, ""]]); expect(r[1].ncmInEan).toBe(true);
    const p = groupProducts(r).find((x) => x.rows.length === 3)!; expect(p.ncms.map((n) => n.value)).toEqual(["85022011", "85011010"]); expect(p.lastNcm!.row).toBe(13); expect(p.noEan).toHaveLength(2);
    expect(readAll({ X: sheet, "Ex: Modelo para pesquisa": sheet, DI: sheet }, new Set(["DI"]))).toHaveLength(4);
  });
  it("mesmo código com dois SKUs não junta os produtos", () => { const p = groupProducts(readSheet("X", [HEAD(), it1("W10", "1000", A, ""), it1("W10", "1001", B, ""), it1("W10", "", "", "")])); expect(p).toHaveLength(3); });
  it("grava só o código, preserva a observação e recusa o que é duvidoso", () => {
    const [a, b, c] = readSheet("X", sheet); expect(fixFor(c, "ean", A)).toMatchObject({ cell: "I13", before: "", after: A }); expect(fixFor(a, "ean", A)).toBe("já está certo"); expect(fixFor(b, "ean", A)).toMatch(/ocupado por um NCM/);
    expect(fixFor(c, "ncm", "85011010")).toMatch(/mais de um código/); expect(fixFor({ ...c, ncmCell: "8502.20.11 conferir" }, "ncm", "85011010")).toMatchObject({ cell: "P13", after: "8501.10.10 conferir" });
    expect(fixFor({ ...b, ncmCol: null }, "ncm", "85022011")).toMatchObject({ cell: "I7", after: "8502.20.11" }); expect(fixFor({ ...a, ncmCol: null }, "ncm", "85022011")).toMatch(/não tem coluna/);
  });
  it("valida EAN, NCM e datas", () => { expect(validEan(A)).toBe(true); expect(validEan("7908144207501")).toBe(false); expect(ncmsIn("8203200000")).toEqual([]); expect(ncmsIn("94031000 ipi 3,25")).toEqual(["94031000"]); expect(dayIn("5/17/2022")).toBe(dayIn("17/05/22")); expect(dayIn("$3.844,50")).toBeNull(); });
  it("sugere o último que ainda existe e avisa do imposto menor", () => {
    const p = groupProducts(readSheet("X", sheet)).find((x) => x.rows.length === 3)!, i = (exists: boolean, ii: string): NcmInfo => ({ exists, text: "", ii, ipi: "0" });
    expect(ncmAdvice(p, new Map([["85022011", i(true, "14")], ["85011010", i(true, "2")]]))).toMatchObject({ value: "85022011", why: "foi o último utilizado", note: expect.stringContaining("8501.10.10 paga menos") });
    expect(ncmAdvice(p, new Map([["85022011", i(false, "")]]))!.value).toBe("85011010"); expect(eanAdvice(p, B)!.value).toBe(B); expect(eanAdvice(p, "123")!.value).toBe(A);
  });
});
it("dados do pedido vêm do valor, não do título", () => {
  const l = ["1ª", "HF", "", "", "STATUS", "", "", "", "", "PESO KG", "CBM", "QTY", "INVOICE", "", "", "TRADE", "", "EMBARCADO NA CHINA", "", "PREVISÃO CHEGADA NAVIO", "", "DE CHEGADA NO NOSSO GALPÃO"], v = ["", "", "", "", "", "", "", "", "", "24780", "67,14", "1*40", "C-1", "", "", "WR", "", "14/07/2023 WIND", "", "18/09/2023", "", "C 20/09/2023"];
  expect(blockInfo(l, v)).toMatchObject({ invoice: "C-1", cbm: "67,14", embarque: "14/07/2023 WIND" }); expect(arrivedOn(blockInfo(l, v)!.chegada)).toBe("20/09/2023"); expect(arrivedOn("Pronto desde 01/06/24")).toBe(""); expect(blockInfo(["Q1", "HF"], [])).toBeNull(); expect(fixHeader(["CODIGO FABRICANTE", "NCM", ""])).toEqual(["CODIGO FABRICANTE", "SKU", "BARCODE"]);
});
it("medida que falta sai do total, do texto ou da sobra do contêiner", () => {
  const x = (o: any) => ({ cbm: null, qty: 10, total: 100, unit: 10, size: null, lineCbm: null, ...o }), l = [x({ cbm: 1 }), x({ lineCbm: 5 }), x({ size: 0.5 }), x({}), x({ total: 300 }), x({ cbm: 62 })]; fillSizes(l, { cbm: 60 });
  expect(l.slice(0, 3).map((i) => [i.cbm, !!i.sized])).toEqual([[1, false], [0.5, false], [0.5, true]]); expect(l.reduce((a, i) => a + i.cbm * 10, 0)).toBeCloseTo(60); expect(volumeIn("Size: 72.5 x 47.2 x 82cm")).toBeCloseTo(0.2806, 3); expect(volumeIn("3*75, SL4*100")).toBeNull();
});
it("planilha exportada: data em dia/mês e EAN inteiro", () => { const ws = utils.aoa_to_sheet([["x"]]) as any; ws.A2 = { t: "n", v: 7908144207114, w: "7.90814E+12" }; ws.B2 = { t: "n", v: 45187, z: "m/d/yy", w: "9/18/23" }; ws["!ref"] = "A2:B2"; exactCells(ws); expect(utils.sheet_to_json(ws, { header: 1, raw: false, defval: "" })).toEqual([["x", ""], [A, "18/09/2023"]]); });
describe("embarques da aba IMPORTAÇÕES", () => {
  const row = (o: Record<number, string>) => Array.from({ length: 25 }, (_, j) => o[j] || ""), now = new Date(2026, 11, 23), old = Array.from({ length: 6 }, (_, i) => row({ 0: String(i + 1), 1: `ABC ${i + 1}`, 20: "06/02/2026", 21: "27/05/2026", 23: "02/06/2026" }));
  it("lê os pedidos novos sem número, conta os dias e corrige o ano digitado errado", () => {
    const r = readShipments([...old, row({ 1: "WOXIN 1", 3: "21525,2", 13: "HF", 20: "18/11/2026", 21: "01/02/2027" }), row({ 1: "DONG 1", 3: "11232", 13: "HF/HORUS", 20: "3/12/2026", 21: "17/01/0207" }), row({ 1: "WELFOR 6", 3: "13000", 20: "01/04/2026?" }), row({ 1: "SLN 4", 3: "17648" }), row({ 1: "WELFOR 1", 0: "19", 20: "07/11/2021", 22: "05/01/2022" }), row({ 0: "7", 1: "ABC TOOLS 9", 3: "25360" }), row({ 3: "3234026,12", 12: "248199,9" })], now);
    expect(r.usual).toBe(6); expect(r.list.map((s) => [s.ref, s.stage, s.days])).toEqual([["DONG 1", "mar", 25], ["WOXIN 1", "mar", 40], ["WELFOR 6", "pedido", null], ["SLN 4", "pedido", null]]);
    expect(r.list[0]).toMatchObject({ eta: "17/01/2027", store: "23/01/2027", sailing: 20, usd: 11232 }); expect(r.list[0].note).toContain("17/01/0207"); expect(isOrderRow(row({ 1: "FORNECEDOR", 3: "x" }))).toBe(false);
  });
  it("acha a aba e o bloco do pedido", () => { for (const [a, b, q] of [["DONG 2", "DONG", "2ª"], ["XIANXIAN 12", "XIAN XIAN Joy", "12ª"], ["WINNER Longarina 1", "Longarina Winner", "1ª -"], ["BELLA METANITURE 1", "BELLA_Moveis_Metaniture", "1ª"], ["DONG 4, 5, 6, 7", "DONG", "6ª"], ["JY 1 Churrasqueira", "JY - Churrasqueira Carvao", "1ª"]]) expect(sameOrder(a, b, q)).toBe(true); expect(sameOrder("DONG 2", "DATONG", "2ª")).toBe(false); expect(sameOrder("DONG 2", "DONG", "12ª")).toBe(false); expect(sameOrder("XIEHENG 7", "XIESHENG - Churrasqueiras Gas", "7ª")).toBe(false); });
});
