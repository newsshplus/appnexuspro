import { withAuth } from "../_shared/guard.ts";
// Aplicativo do cliente (/cliente): vitrine, carrinho da conta, pedidos com trajeto e notificações.
// Função pública: tudo o que é pessoal exige a sessão assinada, e o cliente vem SEMPRE da sessão, nunca do que o aparelho envia.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { card, flatCategories, orderPage, orderSummary, productPage, PRODUCT_FIELDS } from "../_shared/app-catalog.ts";
import { groupPrice, parseList, usualItems, type Tier } from "../_shared/app-quick.ts";
import { productsBySku, stockOf } from "../_shared/app-round.ts";
import { readSession, signSession } from "../_shared/app-session.ts";
import { appConfig, customerFile, saveCustomer, vapid } from "../_shared/app-store.ts";
import { freightOf, loadCarriers, orderTrack } from "../_shared/freight-track.ts";
import { magentoApi, type MagentoApi } from "../_shared/magento-orders.ts";
import { nfeKeyOf, type WatchState } from "../_shared/order-status.ts";
import { readTracking } from "../_shared/order-tracking.ts";
import { readJson } from "../_shared/setting-lock.ts";
import { parseSubscription } from "../_shared/web-push.ts";
import { searchTokens, stemWord } from "../_shared/whatsapp-magento-catalog.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
class Say extends Error { constructor(message: string, public status = 400) { super(message); } }

// Memória curta por instância: poupa o Magento em telas públicas e segura repetição de login.
const cache = new Map<string, { until: number; value: unknown }>();
async function cached<T>(key: string, ms: number, make: () => Promise<T>): Promise<T> {
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.value as T;
  const value = await make();
  if (cache.size > 300) cache.clear();
  cache.set(key, { until: Date.now() + ms, value });
  return value;
}
const tries = new Map<string, number[]>();
function limit(key: string, max: number, ms: number) {
  const now = Date.now(), list = (tries.get(key) || []).filter((t) => now - t < ms);
  if (list.length >= max) throw new Say("Muitas tentativas. Espere alguns minutos e tente de novo.", 429);
  if (tries.size > 5000) tries.clear();
  tries.set(key, [...list, now]);
}

type Filter = [string, string, string];
async function products(api: MagentoApi, groups: Filter[][], page: number, sort: [string, string], size = 20) {
  const p = new URLSearchParams({ "searchCriteria[pageSize]": String(size), "searchCriteria[currentPage]": String(page), "searchCriteria[sortOrders][0][field]": sort[0], "searchCriteria[sortOrders][0][direction]": sort[1], fields: PRODUCT_FIELDS });
  [[["status", "1", "eq"]], [["visibility", "2,3,4", "in"]], ...groups].forEach((g, i) => (g as Filter[]).forEach(([f, v, c], j) => {
    const k = `searchCriteria[filterGroups][${i}][filters][${j}]`;
    p.set(`${k}[field]`, f); p.set(`${k}[value]`, v); p.set(`${k}[conditionType]`, c);
  }));
  const r = await api.call(`/V1/products?${p}`);
  if (!r.ok) throw new Say("O catálogo não respondeu agora. Tente de novo em instantes.", 502);
  const d = await r.json();
  return { items: (d.items || []).map((x: any) => card(x, api.site)), total: Number(d.total_count) || 0 };
}

const SORTS: Record<string, [string, string]> = { novidades: ["created_at", "DESC"], menor: ["price", "ASC"], maior: ["price", "DESC"], nome: ["name", "ASC"] };
async function search(api: MagentoApi, q: string, category: number, page: number, sort: string) {
  const order = SORTS[sort] || SORTS.novidades, base: Filter[][] = category ? [[["category_id", String(category), "eq"]]] : [];
  const words = searchTokens(q).slice(0, 5);
  if (!q) return products(api, base, page, order);
  if (!words.length) return { items: [], total: 0 };
  // Código, depois todas as palavras no nome, depois as raízes (plural e erro de digitação).
  const plans: Filter[][][] = [[...words.map((w): Filter[] => [["name", `%${w}%`, "like"], ["sku", `%${w}%`, "like"]])], [...new Set(words.map(stemWord))].map((w): Filter[] => [["name", `%${w}%`, "like"]])];
  for (const plan of plans) { const r = await products(api, [...base, ...plan], page, order); if (r.total) return r; }
  return { items: [], total: 0 };
}

/** Cartões com o preço do grupo da conta. Se o site não liberar essa consulta, mostra o preço normal e avisa que o carrinho confirma. */
async function accountCards(api: MagentoApi, customer: number, skus: string[]) {
  const list = [...new Set(skus)].slice(0, 40); if (!list.length) return { cards: new Map<string, any>(), exact: true };
  const raw = await productsBySku(api, list); let group = "", tiers: Tier[] = [], exact = true;
  try {
    group = await cached(`g:${customer}`, 10 * 60_000, async () => { const c = await api.call(`/V1/customers/${customer}`), id = c.ok ? Number((await c.json()).group_id) : NaN, g = Number.isFinite(id) ? await api.call(`/V1/customerGroups/${id}`) : null; if (!g?.ok) throw new Error("grupo"); return String((await g.json()).code || ""); });
    const r = await api.call("/V1/products/tier-prices-information", { method: "POST", body: { skus: raw.map((p) => String(p.sku)) }, timeoutMs: 10_000 }); if (!r.ok) throw new Error("preços"); tiers = await r.json();
  } catch { exact = false; }
  return { exact, cards: new Map(raw.map((p): [string, any] => {
    const c = card(p, api.site), g = groupPrice(c.sku, Number(p.price) || null, c.price, tiers, group), mine = !!g.price && !!c.price && g.price < c.price;
    return [c.sku.toLowerCase(), { ...c, ...(mine ? { price: g.price, was: c.price, cash: Math.round(g.price! * 90) / 100, installment: Math.round(g.price! * 10) / 100 } : {}), mine, steps: g.steps }];
  })) };
}

async function cartOf(api: MagentoApi, customer: number): Promise<number> {
  const r = await api.call(`/V1/customers/${customer}/carts`, { method: "POST" }); // devolve o carrinho aberto da conta, ou cria
  if (!r.ok) throw new Say("Não foi possível abrir seu carrinho agora.", 502);
  return Number(await r.json());
}
async function cartView(api: MagentoApi, id: number) {
  const [i, t] = await Promise.all([api.call(`/V1/carts/${id}/items`), api.call(`/V1/carts/${id}/totals`)]);
  if (!i.ok) throw new Say("Não foi possível abrir seu carrinho agora.", 502);
  const items: any[] = await i.json(), totals = t.ok ? await t.json() : null;
  const images = await pictures(api, items.map((x) => String(x.sku)));
  return {
    items: items.map((x) => ({ id: Number(x.item_id), sku: String(x.sku), name: String(x.name), qty: Number(x.qty), price: Number(x.price) || 0, image: images[x.sku] || "" })),
    subtotal: Number(totals?.subtotal ?? items.reduce((n, x) => n + Number(x.price) * Number(x.qty), 0)) || 0,
    discount: Math.abs(Number(totals?.discount_amount) || 0),
    // Entra no site e segue para o carrinho: sem login, o site mostraria um carrinho vazio.
    checkout: `${api.site}/customer/account/login/referer/${btoa(`${api.site}/checkout/cart/`).replace(/\+/g, "-").replace(/\//g, "_").replace(/=/g, "~")}/`,
  };
}
async function pictures(api: MagentoApi, skus: string[]): Promise<Record<string, string>> {
  const list = [...new Set(skus)].filter((s) => s && !s.includes(",")).slice(0, 30);
  if (!list.length) return {};
  try {
    const p = new URLSearchParams({ "searchCriteria[pageSize]": "30", fields: PRODUCT_FIELDS, "searchCriteria[filterGroups][0][filters][0][field]": "sku", "searchCriteria[filterGroups][0][filters][0][value]": list.join(","), "searchCriteria[filterGroups][0][filters][0][conditionType]": "in" });
    const r = await api.call(`/V1/products?${p}`, { timeoutMs: 8000 });
    return r.ok ? Object.fromEntries(((await r.json()).items || []).map((x: any) => [x.sku, card(x, api.site).image])) : {};
  } catch { return {}; }
}
async function magentoReason(r: Response, fallback: string): Promise<string> {
  const text = await r.text();
  if (/qty|quantity|quantidade|stock|estoque|out of/i.test(text)) return "Não há essa quantidade em estoque.";
  if (/option|op[cç][aã]o|required/i.test(text)) return "Este produto tem opções para escolher. Compre pelo site.";
  console.error("[customer-app] Magento HTTP", r.status);
  return fallback;
}

serve(withAuth("public", async (req) => {
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || "");
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  try {
    const cfg = await cached("cfg", 30_000, () => appConfig(sb));
    if (!cfg.enabled) return json({ enabled: false, name: cfg.name, color: cfg.color });
    limit(`ip:${ip}`, 240, 60_000);
    const api = await magentoApi(sb);

    if (action === "config") {
      let key = ""; try { key = (await vapid(sb)).publicKey; } catch (e) { console.error("[customer-app]", e); }
      return json({ enabled: true, name: cfg.name, color: cfg.color, whatsapp: cfg.whatsapp, highlight: cfg.highlight, site: api.site, push_key: key });
    }
    if (action === "home") {
      return json(await cached("home", 10 * 60_000, async () => {
        const [tree, offers, news] = await Promise.all([
          api.call("/V1/categories?depth=4").then(async (r) => r.ok ? flatCategories(await r.json()) : []).catch(() => []),
          products(api, [[["special_price", "0", "gt"]]], 1, SORTS.novidades, 40).catch(() => ({ items: [], total: 0 })),
          products(api, [], 1, SORTS.novidades, 12),
        ]);
        return { categories: tree, offers: offers.items.filter((p: any) => p.was).slice(0, 12), news: news.items };
      }));
    }
    if (action === "search") {
      const q = String(body.q || "").trim().slice(0, 80), category = Math.max(0, Math.floor(Number(body.category) || 0)), page = Math.max(1, Math.min(50, Math.floor(Number(body.page) || 1))), sort = String(body.sort || "");
      return json(await cached(`s:${q.toLowerCase()}|${category}|${page}|${SORTS[sort] ? sort : ""}`, 5 * 60_000, () => search(api, q, category, page, sort)));
    }
    if (action === "product") {
      const sku = String(body.sku || "").slice(0, 80);
      return json(await cached(`p:${sku}`, 2 * 60_000, async () => {
        const [p, s] = await Promise.all([api.call(`/V1/products/${encodeURIComponent(sku)}`), api.call(`/V1/stockItems/${encodeURIComponent(sku)}`).catch(() => null)]);
        const d = p.ok ? await p.json() : null;
        if (!d || Number(d.status) !== 1 || Number(d.visibility) === 1) throw new Say("Produto não encontrado.", 404);
        return productPage(d, api.site, s?.ok ? await s.json() : null);
      }));
    }

    if (action === "cards") {
      const skus = (Array.isArray(body.skus) ? body.skus : []).map((x: unknown) => String(x).slice(0, 80)).slice(0, 12);
      const found = new Map((await cached(`c:${skus.join("|")}`, 5 * 60_000, () => productsBySku(api, skus))).map((p: any) => [String(p.sku), card(p, api.site)]));
      return json({ items: skus.map((s: string) => found.get(s)).filter(Boolean) });
    }
    if (action === "related") {
      const sku = String(body.sku || "").slice(0, 80);
      return json(await cached(`r:${sku}`, 30 * 60_000, async () => {
        // Primeiro o que a loja cadastrou como venda cruzada/relacionado; sem isso, a mesma categoria.
        const links = (await Promise.all(["crosssell", "related"].map(async (t) => { const r = await api.call(`/V1/products/${encodeURIComponent(sku)}/links/${t}`, { timeoutMs: 8000 }).catch(() => null); return r?.ok ? (await r.json() || []).map((l: any) => String(l.linked_product_sku || "")) : []; }))).flat().filter((s: string) => s && s !== sku).slice(0, 12);
        const linked = links.length ? (await productsBySku(api, links)).map((p) => card(p, api.site)) : [];
        if (linked.length) return { title: "Combina com este produto", items: linked };
        const p = await api.call(`/V1/products/${encodeURIComponent(sku)}`), d = p.ok ? await p.json() : null;
        const category = Number((d?.extension_attributes?.category_links || []).slice(-1)[0]?.category_id) || 0;
        return { title: "Da mesma categoria", items: category ? (await products(api, [[["category_id", String(category), "eq"]]], 1, SORTS.novidades, 10)).items.filter((x: any) => x.sku !== sku) : [] };
      }));
    }

    if (action === "login") {
      const email = String(body.email || "").trim().toLowerCase().slice(0, 200), password = String(body.password || "").slice(0, 200);
      if (!/^\S+@\S+\.\S+$/.test(email) || !password) throw new Say("Informe o e-mail e a senha da sua conta no site.");
      limit(`login:${email}`, 6, 10 * 60_000); limit(`login-ip:${ip}`, 25, 10 * 60_000);
      const headers = { "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NexusIntegration/1.0)" };
      const r = await fetch(`${api.base}/V1/integration/customer/token`, { method: "POST", headers, body: JSON.stringify({ username: email, password }), signal: AbortSignal.timeout(15_000) });
      if (!r.ok) {
        const t = await r.text();
        if (r.status >= 500) throw new Say("O site não respondeu agora. Tente de novo em instantes.", 502);
        if (/captcha/i.test(t)) throw new Say("O site está exigindo captcha para entrar e bloqueou o aplicativo. Avise a loja.", 403);
        throw new Say("E-mail ou senha incorretos. Use os mesmos dados do site.", 401);
      }
      const me = await fetch(`${api.base}/V1/customers/me`, { headers: { ...headers, Authorization: `Bearer ${await r.json()}` }, signal: AbortSignal.timeout(15_000) });
      const c = me.ok ? await me.json() : null;
      if (!c?.id) throw new Say("Não foi possível abrir sua conta agora.", 502);
      return json({ session: await signSession(secret, Number(c.id), (await customerFile(sb, Number(c.id))).v), name: c.firstname || "", email: c.email || email });
    }

    /* ---------- Daqui para baixo, só com sessão ---------- */
    const session = await readSession(secret, body.session);
    const mine = session ? await customerFile(sb, session.c) : null;
    if (!session || !mine || mine.v !== session.v) throw new Say("Entre na sua conta para continuar.", 401);
    const id = session.c;

    if (action === "me") return json({ promo: mine.promo === true, favs: (mine.favs || []).map((f) => f.sku) });
    if (action === "promo") { await saveCustomer(sb, id, { ...mine, promo: body.on === true }); return json({ ok: true }); }
    if (action === "favorites") {
      const favs = mine.favs || [], found = new Map((favs.length ? await productsBySku(api, favs.map((f) => f.sku)) : []).map((p: any) => [String(p.sku), card(p, api.site)]));
      return json({ items: favs.map((f) => found.get(f.sku)).filter(Boolean) });
    }
    if (action === "favorite") {
      const sku = String(body.sku || "").slice(0, 80), rest = (mine.favs || []).filter((f) => f.sku !== sku);
      if (body.on === true) {
        if (rest.length >= 40) throw new Say("Você já tem 40 favoritos. Retire algum para adicionar outro.");
        const p = (await productsBySku(api, [sku])).find((x) => x.sku === sku);
        if (!p) throw new Say("Não foi possível favoritar este produto.", 404);
        rest.unshift({ sku, p: card(p, api.site).price, s: await stockOf(api, sku), at: new Date().toISOString() });
      }
      await saveCustomer(sb, id, { ...mine, favs: rest });
      return json({ favs: rest.map((f) => f.sku) });
    }

    if (action === "push_on") {
      const sub = parseSubscription(body.subscription);
      if (!sub) throw new Say("Este aparelho não permitiu as notificações.");
      await saveCustomer(sb, id, { ...mine, subs: [...mine.subs.filter((s) => s.endpoint !== sub.endpoint), { ...sub, at: new Date().toISOString() }].slice(-8) });
      return json({ ok: true });
    }
    if (action === "push_off") { await saveCustomer(sb, id, { ...mine, subs: mine.subs.filter((s) => s.endpoint !== body.endpoint) }); return json({ ok: true }); }
    if (action === "logout_all") { await saveCustomer(sb, id, { ...mine, v: mine.v + 1, subs: [] }); return json({ ok: true }); }

    if (action === "orders") {
      const page = Math.max(1, Math.min(100, Math.floor(Number(body.page) || 1)));
      const list = await api.orders([["customer_id", String(id), "eq"]], { size: 10, page });
      const state = (await readJson<any>(sb, "order_watch_state", {}).catch(() => ({}))).orders || {};
      // O Magento repete a última página quando se pede além do fim.
      return json({ orders: list.filter((o) => Number(o.customer_id) === id).map((o) => orderSummary(o, state[String(o.increment_id)])), more: list.length === 10 });
    }
    if (["order", "order_refresh", "reorder"].includes(action)) {
      const number = String(body.number || "").slice(0, 32);
      const o = (await api.orders([["increment_id", number, "eq"], ["customer_id", String(id), "eq"]], { size: 1 }))[0];
      if (!o || Number(o.customer_id) !== id) throw new Say("Pedido não encontrado na sua conta.", 404);
      if (action === "reorder") {
        const cart = await cartOf(api, id), failed: string[] = [];
        for (const i of (o.items || []).filter((x: any) => !x.parent_item_id).slice(0, 30)) {
          const r = i.product_type && i.product_type !== "simple" ? null : await api.call(`/V1/carts/${cart}/items`, { method: "POST", body: { cartItem: { quote_id: String(cart), sku: i.sku, qty: Number(i.qty_ordered) || 1 } } });
          if (!r?.ok) failed.push(String(i.name));
        }
        return json({ ...(await cartView(api, cart)), failed });
      }
      const [tracks, freight, carriers, state] = await Promise.all([api.tracks([Number(o.entity_id)]), freightOf(sb, [number]), loadCarriers(sb), readJson<any>(sb, "order_watch_state", {}).catch(() => ({}))]);
      const track = orderTrack(o, tracks.get(Number(o.entity_id)) || [], freight, carriers);
      let w: WatchState | null = state.orders?.[number] || null;
      if (action === "order_refresh") {
        limit(`track:${id}`, 4, 10 * 60_000);
        const reading = await readTracking(sb, track, nfeKeyOf(o), 25_000);
        if (reading) w = { ...(w || { i: Number(o.entity_id), c: 0, m: 0 }), e: reading.stage, ev: reading.event, k: Date.now() };
        else if (!w?.e) return json({ ...orderPage(o, track, w), notice: "A transportadora ainda não mostrou o trajeto. Use o link de acompanhamento." });
      }
      return json(orderPage(o, track, w));
    }

    if (action === "quick") {
      const usual = usualItems((await api.orders([["customer_id", String(id), "eq"]], { size: 60 })).filter((o) => Number(o.customer_id) === id)), { cards, exact } = await accountCards(api, id, usual.map((u) => u.sku));
      return json({ exact, items: usual.map((u) => ({ ...u, card: cards.get(u.sku.toLowerCase()) || null })) });
    }
    if (action === "quick_list") {
      const l = parseList(String(body.text || "").slice(0, 8000)), { cards, exact } = await accountCards(api, id, l.items.slice(0, 40).map((i) => i.sku));
      return json({ exact, bad: [...l.bad, ...l.items.slice(40).map((i) => i.sku)], items: l.items.slice(0, 40).map((i) => ({ sku: i.sku, name: cards.get(i.sku.toLowerCase())?.name || i.sku, times: 0, last: "", qty: i.qty, card: cards.get(i.sku.toLowerCase()) || null })) });
    }
    if (action === "cart_many") {
      limit(`many:${id}`, 10, 10 * 60_000);
      const cart = await cartOf(api, id), failed: string[] = [];
      for (const i of (Array.isArray(body.items) ? body.items : []).slice(0, 40)) {
        const sku = String(i?.sku || "").slice(0, 80), qty = Math.max(1, Math.min(999, Math.floor(Number(i?.qty) || 1))); if (!sku) continue;
        const r = await api.call(`/V1/carts/${cart}/items`, { method: "POST", body: { cartItem: { quote_id: String(cart), sku, qty } } }); if (!r.ok) failed.push(`${sku}: ${await magentoReason(r, "não foi possível adicionar")}`);
      }
      return json({ ...(await cartView(api, cart)), failed });
    }
    if (action.startsWith("cart")) {
      const cart = await cartOf(api, id);
      const qty = Math.max(1, Math.min(999, Math.floor(Number(body.qty) || 1))), item = Math.floor(Number(body.item) || 0);
      if (action === "cart_add") {
        const r = await api.call(`/V1/carts/${cart}/items`, { method: "POST", body: { cartItem: { quote_id: String(cart), sku: String(body.sku || "").slice(0, 80), qty } } });
        if (!r.ok) throw new Say(await magentoReason(r, "Não foi possível adicionar este produto."));
      } else if (action === "cart_qty") {
        const r = await api.call(`/V1/carts/${cart}/items/${item}`, { method: "PUT", body: { cartItem: { quote_id: String(cart), item_id: item, qty } } });
        if (!r.ok) throw new Say(await magentoReason(r, "Não foi possível mudar a quantidade."));
      } else if (action === "cart_remove") {
        const r = await api.call(`/V1/carts/${cart}/items/${item}`, { method: "DELETE" });
        if (!r.ok) throw new Say("Não foi possível retirar este produto.");
      } else if (action === "cart_shipping") {
        const cep = String(body.cep || "").replace(/\D/g, "");
        if (cep.length !== 8) throw new Say("Informe o CEP com 8 números.");
        const r = await api.call(`/V1/carts/${cart}/estimate-shipping-methods`, { method: "POST", body: { address: { country_id: "BR", postcode: cep } }, timeoutMs: 40_000 });
        if (!r.ok) throw new Say("O site não calculou o frete agora. Você verá as opções ao finalizar.", 502);
        const list: any[] = await r.json();
        return json({ options: list.filter((m) => m.available !== false && !m.error_message).map((m) => ({ name: [m.carrier_title, m.method_title].filter(Boolean).join(" · "), price: Number(m.amount) || 0 })).sort((a, b) => a.price - b.price) });
      }
      return json(await cartView(api, cart));
    }
    throw new Say("Ação desconhecida.");
  } catch (e) {
    if (e instanceof Say) return json({ error: e.message }, e.status);
    console.error("[customer-app]", action, e instanceof Error ? e.message : e);
    return json({ error: "Não deu certo agora. Tente de novo em instantes." }, 500);
  }
}));
