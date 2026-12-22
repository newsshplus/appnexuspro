import { describe, expect, it } from "vitest";
import { asksContact, CONTACT_ASK, phoneIn, serviceText, withContact } from "../../supabase/functions/_shared/bot-lead";

describe("contato no chat do site", () => {
  it("reconhece telefone com DDD", () => {
    for (const t of ["47999990001", "(47) 99999-0001", "+55 47 99999-0001", "meu zap é 47 9 9999 0001", "047 99999 0001"]) expect(phoneIn(t, true), t).toBe("47999990001");
    expect(phoneIn("4733334444", true)).toBe("4733334444");
    expect(phoneIn("pedido 100012345 47999990001", true)).toBe("47999990001");
  });
  it("não confunde com CPF, CNPJ, pedido ou número inválido", () => {
    for (const t of ["123.456.789-09", "12345678909", "11.222.333/0001-81", "11222333000181", "100012345", "20999990001", "47999999999", "89200-000", "tem 10 unidades"]) expect(phoneIn(t, true), t).toBe("");
    expect(phoneIn("47999990001", false)).toBe(""); expect(phoneIn("me chama no whats 47999990001", false)).toBe("47999990001");
  });
  it("pede o contato só quando falta", () => {
    expect(asksContact(withContact("Vou confirmar.", false))).toBe(true); expect(withContact(`Oi. ${CONTACT_ASK}.`, false).match(/DDD/g)).toHaveLength(1);
    expect(asksContact(withContact("Vou confirmar.", true))).toBe(false); expect(asksContact(serviceText({ kind: "troca", label: "" }))).toBe(true);
  });
});
