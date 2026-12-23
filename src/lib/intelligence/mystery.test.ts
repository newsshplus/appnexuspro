import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanReply, customerTurn, isMystery, MAX_CUSTOMER, mysteryPhone, mysteryTimes, toTalk } from "../../../supabase/functions/_shared/mystery";
import { sendWhatsAppMessage } from "../../../supabase/functions/_shared/whatsapp-provider";

afterEach(() => vi.unstubAllGlobals());
describe("cliente oculto", () => {
  it("só reconhece o número inventado, nunca um celular ou fixo real", () => {
    for (let i = 0; i < 50; i++) expect(isMystery(mysteryPhone())).toBe(true);
    for (const p of ["5547999991111", "5511940001234", "554730901234", "4790123456", "14155550123", "", null]) expect(isMystery(p)).toBe(false);
  });
  it("não chama nenhum provedor, em nenhuma API", async () => {
    const f = vi.fn(async () => new Response("{}")); vi.stubGlobal("fetch", f);
    for (const provider of ["meta_cloud_api", "astracall_api", "chcall_api", "go_evolution_api", "evolution_api"]) { const r = await sendWhatsAppMessage({ provider, inbox: { evolution_api_url: "https://x.test", instance_name: "i" }, secrets: { evolutionApiKey: "k", metaAccessToken: "t", metaPhoneNumberId: "1", metaApiVersion: "v20.0" }, phone: "5547901234567", content: "oi" }); expect(r.ok).toBe(true); expect((await r.json()).key.id).toBeTruthy(); }
    expect(f).not.toHaveBeenCalled();
    await sendWhatsAppMessage({ provider: "evolution_api", inbox: { evolution_api_url: "https://x.test", instance_name: "i" }, secrets: { evolutionApiKey: "k" }, phone: "5547999991111", content: "oi" }); expect(f).toHaveBeenCalledTimes(1);
  });
  it("mede a espera, ignora o robô e sabe quando parar", () => {
    const m = (direction: string, hm: string, sent_by: string | null = null) => ({ direction, content: hm, created_at: `2026-12-21T${hm}:00Z`, sent_by }), t = toTalk([m("in", "12:00"), m("out", "12:01"), m("in", "12:02"), m("out", "12:10", "u"), m("in", "12:11"), m("out", "12:13", "u")]);
    expect(t).toHaveLength(5); expect(mysteryTimes(t)).toEqual({ first: 10, typical: 10 }); expect(mysteryTimes([])).toEqual({ first: null, typical: null });
    expect(customerTurn(t)).toBe("go"); expect(customerTurn(t.slice(0, 1))).toBe("stop");
    const long = Array.from({ length: MAX_CUSTOMER }, () => [t[0], t[2]]).flat(); expect(customerTurn(long)).toBe("stop"); expect(customerTurn(long.slice(2))).toBe("close");
  });
  it("não envia resposta que entregue o teste", () => { expect(cleanReply('CLIENTE: "Achei caro"')).toBe("Achei caro"); expect(cleanReply("Eu ia comprar hoje")).toBe("Eu ia comprar hoje"); expect(cleanReply("Sou uma IA e isto é um treino")).toBe(""); });
});
