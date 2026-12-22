import { describe, expect, it } from "vitest";
import { asksInvoice, BYE, callbackAt, gaveUp, invoiceNumber, isCourtesy, knownCustomer, wantsBack, wantsOut } from "../../supabase/functions/_shared/bot-talk";

const all = (fn: (t: string) => unknown, yes: string[], no: string[]) => { for (const t of yes) expect(!!fn(t), t).toBe(true); for (const t of no) expect(!!fn(t), t).toBe(false); };
describe("conversa do robô", () => {
  it("parar e desistir", () => {
    all(wantsOut, ["SAIR", "parar", "Não me mande mais mensagens", "parem de me mandar mensagem", "não quero mais receber", "tira meu número da lista"], ["não quero mais a furadeira", "não me mandou a foto", "parar o motor", "pode mandar mensagem", "remover o item", "não me mandaram a mensagem do link? manda de novo", "cancelar"]);
    all(wantsBack, ["voltar a receber"], ["quando volta ao estoque?"]);
    all(gaveUp, ["já comprei em outro lugar", "não tenho interesse", "deixa pra lá"], ["comprei com vocês", "tenho interesse"]);
  });
  it("agradecimento", () => {
    for (const t of ["Obrigado!", "ok, muito obrigada", "valeu 👍", "não, obrigado"]) expect(isCourtesy(t, "Quer mais algo?"), t).toBe(true);
    expect(isCourtesy("👍", "Avisei a equipe.")).toBe(true); expect(isCourtesy("ok", BYE)).toBe(true);
    for (const t of ["👍", "ok", "sim, obrigado", "obrigado, e o frete?", "quero 2, valeu", "tudo bem", "bom dia"]) expect(isCourtesy(t, "Posso montar o pedido?"), t).toBe(false);
    expect(isCourtesy("bom dia", "")).toBe(false);
  });
  it("retorno marcado", () => {
    const now = Date.parse("2026-12-22T15:00:00-03:00"); // terça
    const at = (t: string) => { const r = callbackAt(t, now); return r && new Date(r.at - 3 * 3600_000).toISOString().slice(0, 16); };
    expect(at("me chama amanhã às 10h")).toBe("2026-12-23T10:00"); expect(at("pode me chamar amanhã às 3 da tarde?")).toBe("2026-12-23T15:00");
    expect(at("me lembra dia 5")).toBe("2027-01-05T09:00"); expect(at("me chame segunda de manhã")).toBe("2026-12-28T09:00"); expect(at("me chama terça")).toBe("2026-12-29T09:00");
    expect(at("me chama daqui a 2 horas")).toBe("2026-12-22T17:00"); expect(at("me chama mais tarde")).toBe("2026-12-22T18:00"); expect(at("me chama semana que vem")).toBe("2026-12-28T09:00");
    expect(at("fala comigo amanhã às 22h")).toBe("2026-12-23T19:30"); expect(at("me chama dia 10 de janeiro às 14:30")).toBe("2027-01-10T14:30");
    expect(callbackAt("me chama amanhã às 10h", now)?.label).toBe("amanhã, 23/12, por volta das 10h");
    for (const t of ["me liga amanhã", "chega amanhã?", "me chama quando chegar", "pede pro vendedor me chamar amanhã", "me chama hoje às 9h", "me chama Ana"]) expect(at(t), t).toBeNull();
  });
  it("nota fiscal e cliente conhecido", () => {
    all(asksInvoice, ["me manda a nota fiscal", "cadê a nota?", "segunda via da NF", "preciso da nota fiscal do pedido 12345"], ["vocês emitem nota fiscal?", "vai com nota?", "a nota veio errada, manda outra nota", "que nota você dá"]);
    expect(invoiceNumber("42261212345678000195550010000123451000000015")).toBe("12345");
    const k = knownCustomer([{ numero_pedido: 1, data_pedido: "2026-03-02", descricao: "Trena" }, { numero_pedido: 2, data_pedido: "2026-10-05", descricao: "Furadeira" }]);
    expect(k).toContain("2 pedido(s), o último em 10/2026"); expect(k).toContain("Furadeira; Trena"); expect(knownCustomer([])).toBe("");
  });
});
