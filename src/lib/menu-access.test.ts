import { describe, expect, it } from "vitest";
import { getMenuPermissionKeys, isMenuPathAllowed } from "@/lib/menu-access";

describe("menu access compatibility", () => {
  it("maps current hub routes to their historical permission keys", () => {
    expect(getMenuPermissionKeys("/vendas?tab=metas")).toEqual([
      "/vendas?tab=metas",
      "/metas",
    ]);
  });

  it("normalizes query parameter order", () => {
    expect(getMenuPermissionKeys("/operacoes?sub=auditoria&tab=ecommerce")).toContain("/magento-bi");
  });

  it("does not allow extra query parameters to bypass a denied permission", () => {
    expect(isMenuPathAllowed(
      "/operacoes?tab=importar&source=direct",
      {},
      false,
    )).toBe(false);
    expect(isMenuPathAllowed(
      "/operacoes?tab=ecommerce&sub=auditoria&view=full",
      { "/magento-bi": false },
      true,
    )).toBe(false);
  });

  it("keeps the legacy allow-by-default behavior when no explicit denial exists", () => {
    expect(isMenuPathAllowed("/nexus-intelligence", {})).toBe(true);
    expect(isMenuPathAllowed("/vendas?tab=metas", { "/metas": true })).toBe(true);
  });

  it("honors explicit denials on both current and legacy keys", () => {
    expect(isMenuPathAllowed("/vendas?tab=metas", { "/metas": false })).toBe(false);
    expect(isMenuPathAllowed("/vendas?tab=metas", { "/vendas?tab=metas": false })).toBe(false);
  });

  it("requires the upload capability for the import hub", () => {
    expect(isMenuPathAllowed("/operacoes?tab=importar", {}, false)).toBe(false);
    expect(isMenuPathAllowed("/operacoes?tab=importar", {}, true)).toBe(true);
  });

  it("uses the most specific tab rule for the AI hub", () => {
    expect(getMenuPermissionKeys("/ia?tab=score")).toEqual(["/ia?tab=score", "/score"]);
    expect(getMenuPermissionKeys("/ia?tab=estudio")).toEqual(["/ia?tab=estudio", "/estudio-criativo"]);
  });
});

describe("perfis e submenus individuais", () => {
  it("o registo do próprio menu vence a chave histórica", () => {
    expect(isMenuPathAllowed("/vendas?tab=propostas", { "/relatorios": false, "/vendas?tab=propostas": true })).toBe(true);
    expect(isMenuPathAllowed("/vendas?tab=propostas", { "/vendas?tab=propostas": false })).toBe(false);
  });

  it("marketing parte de tudo bloqueado e só abre o que foi liberado", () => {
    expect(isMenuPathAllowed("/vendas?tab=relatorios", {}, false, true)).toBe(false);
    expect(isMenuPathAllowed("/ia?tab=estudio", { "/ia?tab=estudio": true }, false, true)).toBe(true);
    expect(isMenuPathAllowed("/ia?tab=score", { "/ia?tab=estudio": true }, false, true)).toBe(false);
    expect(isMenuPathAllowed("/", {}, false, true)).toBe(false);
  });

  it("hub sem aba abre se alguma aba estiver liberada (marketing)", () => {
    expect(isMenuPathAllowed("/ia", { "/ia?tab=titulos": true }, false, true)).toBe(true);
    expect(isMenuPathAllowed("/vendas", { "/ia?tab=titulos": true }, false, true)).toBe(false);
  });

  it("novas abas têm chave própria", () => {
    expect(isMenuPathAllowed("/ia?tab=reclame", { "/ia?tab=reclame": false })).toBe(false);
    expect(isMenuPathAllowed("/ia?tab=reclame", {})).toBe(true);
  });
});
