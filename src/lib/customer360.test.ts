import { describe, expect, it } from "vitest";
import { detectKind, groupOrders, phoneLikePattern, samePhone } from "./customer360";

describe("ficha 360 do cliente", () => {
  it("detecta o tipo de busca", () => {
    expect(detectKind("a@b.com")).toBe("email");
    expect(detectKind("(47) 99999-1234")).toBe("phone");
    expect(detectKind("João Silva")).toBe("name");
  });
  it("compara telefones ignorando +55, máscara e 9º dígito", () => {
    expect(samePhone("+55 47 99999-1234", "4799991234")).toBe(true);
    expect(samePhone("554738421257", "(47) 3842-1257")).toBe(true);
    expect(samePhone("4799991234", "4799991235")).toBe(false);
  });
  it("gera padrão ILIKE com os dígitos em ordem", () => {
    expect(phoneLikePattern("4738421257")).toBe("%3%8%4%2%1%2%5%7%");
    expect(phoneLikePattern("123")).toBe("");
  });
  it("agrupa linhas por pedido somando o valor já calculado", () => {
    const g = groupOrders([
      { numero_pedido: "1", data_pedido: "2026-12-01", __valor: 100 },
      { numero_pedido: "1", data_pedido: "2026-12-01", __valor: 50 },
      { numero_pedido: "2", data_pedido: "2026-12-05", __valor: 30 },
    ]);
    expect(g).toHaveLength(2);
    expect(g[0].numero).toBe("2");
    expect(g[1].valor).toBe(150);
  });
});
