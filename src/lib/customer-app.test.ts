import { describe, expect, it } from "vitest";
import { campaignUrl, favoriteAlert } from "../../supabase/functions/_shared/app-alerts";
import { readSession, signSession, unb64u, b64u } from "../../supabase/functions/_shared/app-session";
import { encrypt, parseSubscription, pushHostAllowed } from "../../supabase/functions/_shared/web-push";
import { card, orderPage, productPage } from "../../supabase/functions/_shared/app-catalog";

describe("sessão do cliente", () => {
  it("aceita só o que o servidor assinou, dentro do prazo", async () => {
    const t = await signSession("k", 7, 0, 1000);
    expect(await readSession("k", t, 2000)).toMatchObject({ c: 7, v: 0 });
    expect(await readSession("outra", t, 2000)).toBeNull();
    expect(await readSession("k", t, 1000 + 61 * 86400_000)).toBeNull();
    const forged = b64u(new TextEncoder().encode(JSON.stringify({ c: 8, v: 0, e: 9e15 }))) + "." + t.split(".")[1];
    expect(await readSession("k", forged, 2000)).toBeNull();
    for (const x of ["", "a.b", null, `${t}.x`]) expect(await readSession("k", x, 2000)).toBeNull();
  });
});
describe("notificação", () => {
  it("cifra como o exemplo oficial da RFC 8291", async () => {
    const pub = unb64u("BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8"), alg = { name: "ECDH", namedCurve: "P-256" };
    const jwk = { kty: "EC", crv: "P-256", x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33)), d: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw" };
    const keys = { publicKey: await crypto.subtle.importKey("raw", pub as BufferSource, alg, true, []), privateKey: await crypto.subtle.importKey("jwk", jwk, alg, true, ["deriveBits"]) };
    const out = await encrypt({ endpoint: "", p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" }, "When I grow up, I want to be a watermelon", { keys, salt: unb64u("DGv6ra1nlYgDCS1FRnbzlw") });
    expect(b64u(out)).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });
  it("só chama serviços oficiais", () => {
    for (const u of ["https://fcm.googleapis.com/fcm/send/x", "https://web.push.apple.com/x", "https://wns2-by3p.notify.windows.com/w/", "https://updates.push.services.mozilla.com/wpush/v2/x"]) expect(pushHostAllowed(u), u).toBe(true);
    for (const u of ["http://fcm.googleapis.com/x", "https://fcm.googleapis.com.mal.com/x", "https://10.0.0.1/x", "https://evilpush.apple.com/x", "x"]) expect(pushHostAllowed(u), u).toBe(false);
    expect(parseSubscription({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "AA", auth: "AA" } })).toBeNull();
  });
});
it("não expõe custo nem dados internos", () => {
  const p = { sku: "1", name: "Serra", price: 100, type_id: "simple", custom_attributes: [{ attribute_code: "cost", value: "41.77" }, { attribute_code: "image", value: "/s/e.jpg" }, { attribute_code: "description", value: "<p>Boa</p><script>x</script>" }] };
  const out = productPage(p, "https://loja", { qty: 1234, is_in_stock: true });
  expect(JSON.stringify(out)).not.toMatch(/41\.77|1234|<p>|<script/);
  expect(card(p, "https://loja")).toMatchObject({ cash: 90, installment: 10, was: null, image: "https://loja/media/catalog/product/s/e.jpg" });
  const o = orderPage({ increment_id: "1", status: "complete", created_at: "2026-12-01 10:00:00", grand_total: 5, items: [{ sku: "1", name: "S", qty_ordered: 2, price: 1, base_cost: 41.77 }], status_histories: [{ entity_id: 1, comment: "interno", is_visible_on_front: 0, created_at: "2026-12-02 10:00:00" }] }, { key: "k", link: "javascript:alert(1)", code: "", carrier: "X" }, { i: 1, c: 0, m: 0, e: "entregue", ev: "ENTREGUE" });
  expect(o).toMatchObject({ step: 4, label: "entregue", notes: [], track: { link: "" } }); expect(JSON.stringify(o)).not.toMatch(/41\.77|interno/);
});
describe("aviso de favorito", () => {
  const T = Date.parse("2026-12-20T12:00:00Z"), fav = { sku: "1", p: 100, s: true, at: "2026-12-01T00:00:00Z" };
  it("avisa queda real e volta ao estoque, sem repetir", () => {
    expect(favoriteAlert(fav, undefined, { price: 99, stock: true, name: "Serra" }, T).text).toBeNull();
    const a = favoriteAlert(fav, undefined, { price: 80, stock: true, name: "Serra" }, T);
    expect(a.text).toMatch(/Baixou de R\$\s100,00 para R\$\s80,00: Serra/);
    expect(favoriteAlert(fav, a.next, { price: 80, stock: true, name: "Serra" }, T + 1).text).toBeNull();
    expect(favoriteAlert(fav, a.next, { price: 60, stock: true, name: "Serra" }, T + 86400_000).text).toBeNull();
    expect(favoriteAlert(fav, undefined, { price: 50, stock: false, name: "Serra" }, T).text).toBeNull();
    expect(favoriteAlert({ ...fav, s: false }, undefined, { price: 100, stock: true, name: "Serra" }, T).text).toMatch(/^Voltou ao estoque por/);
    expect(favoriteAlert({ ...fav, s: false }, undefined, { price: 100, stock: null, name: "Serra" }, T)).toMatchObject({ text: null, next: { s: false } });
  });
  it("monta só destinos do aplicativo", () => {
    expect(campaignUrl("busca", "serra & disco")).toBe("/cliente/buscar?q=serra%20%26%20disco"); expect(campaignUrl("produto", "")).toBeNull(); expect(campaignUrl("x", "https://mal.com")).toBe("/cliente");
  });
});
