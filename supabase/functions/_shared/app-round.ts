// Rodada de avisos do aplicativo do cliente. Roda junto com o cron da recuperação de carrinho (a cada 30 min).
import { card, PRODUCT_FIELDS } from "./app-catalog.ts";
import { favoriteAlert, type Now, type Seen } from "./app-alerts.ts";
import { appConfig, customerFile, customerIds, pushToCustomer, readFile, writeFile } from "./app-store.ts";
import { magentoApi, type MagentoApi } from "./magento-orders.ts";
import { freeLock, takeLock } from "./setting-lock.ts";

export type Campaign = { title: string; body: string; url: string; ids: number[]; next: number; sent: number; at: string };
export const CAMPAIGN = "campaign.json";
const LOCK = "customer_app_push_lock", BATCH = 300, DAY = 86400_000;
export const brHour = () => new Date(Date.now() - 3 * 3600_000).getUTCHours();

/** Executa em grupos, parando quando o tempo acaba. */
export async function pool<T>(list: T[], size: number, until: number, run: (x: T) => Promise<void>): Promise<void> {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < list.length && Date.now() < until) await run(list[i++]); }));
}

export async function productsBySku(api: MagentoApi, skus: string[]): Promise<any[]> {
  const list = [...new Set(skus)].filter((s) => s && !s.includes(",")), out: any[] = [];
  for (let i = 0; i < list.length; i += 40) {
    const p = new URLSearchParams({ "searchCriteria[pageSize]": "40", fields: PRODUCT_FIELDS });
    [["sku", list.slice(i, i + 40).join(","), "in"], ["status", "1", "eq"], ["visibility", "2,3,4", "in"]].forEach(([f, v, c], g) => { const k = `searchCriteria[filterGroups][${g}][filters][0]`; p.set(`${k}[field]`, f); p.set(`${k}[value]`, v); p.set(`${k}[conditionType]`, c); });
    const r = await api.call(`/V1/products?${p}`);
    if (!r.ok) throw new Error(`Magento HTTP ${r.status} ao ler produtos.`);
    out.push(...((await r.json()).items || []));
  }
  return out;
}
export async function stockOf(api: MagentoApi, sku: string): Promise<boolean | null> {
  try { const r = await api.call(`/V1/stockItems/${encodeURIComponent(sku)}`, { timeoutMs: 8000 }); if (!r.ok) return null; const d = await r.json(); return d.is_in_stock === true || Number(d.is_in_stock) === 1; } catch { return null; }
}

/** Continua a campanha de onde parou. O avanço é gravado ANTES do envio: ninguém recebe repetido. */
async function runCampaign(sb: any, contact: string, until: number): Promise<Campaign | null> {
  const c = await readFile<Campaign>(sb, CAMPAIGN);
  while (c && c.next < c.ids.length && Date.now() < until) {
    const part = c.ids.slice(c.next, c.next + 20);
    c.next += part.length;
    if (!(await writeFile(sb, CAMPAIGN, c))) throw new Error("Não foi possível guardar o andamento da campanha.");
    c.sent += (await Promise.all(part.map((id) => pushToCustomer(sb, id, contact, { title: c.title, body: c.body, url: c.url, tag: "oferta" }, true)))).filter(Boolean).length;
  }
  if (c) await writeFile(sb, CAMPAIGN, c);
  return c;
}
export async function campaignNow(sb: any): Promise<Campaign | null> {
  const h = brHour();
  if (h >= 8 && h < 21 && await takeLock(sb, LOCK, 3 * 60_000)) {
    try { return await runCampaign(sb, (await magentoApi(sb)).site, Date.now() + 35_000); } finally { await freeLock(sb, LOCK); }
  }
  return await readFile<Campaign>(sb, CAMPAIGN);
}

type State = { favs: Record<string, Seen>; cart?: { id: number; at: string } };
export async function appRound(sb: any): Promise<{ skipped?: string; alerts?: number; carts?: number }> {
  const cfg = await appConfig(sb);
  if (!cfg.enabled) return { skipped: "aplicativo desligado" };
  const h = brHour();
  if (h < 9 || h >= 20) return { skipped: "fora do horário" };
  if (!(await takeLock(sb, LOCK, 3 * 60_000))) return { skipped: "em andamento" };
  const started = Date.now(), until = started + 40_000, out = { alerts: 0, carts: 0 };
  try {
    const api = await magentoApi(sb);
    await runCampaign(sb, api.site, started + 15_000);
    const ids = await customerIds(sb), at = (await readFile<{ from: number }>(sb, "round.json"))?.from || 0, from = at < ids.length ? at : 0;
    const people: { id: number; file: Awaited<ReturnType<typeof customerFile>>; state: State }[] = [];
    await pool(ids.slice(from, from + BATCH), 10, until, async (id) => {
      const file = await customerFile(sb, id);
      if (file.subs.length) people.push({ id, file, state: (await readFile<State>(sb, `state/${id}.json`)) || { favs: {} } });
    });
    await writeFile(sb, "round.json", { from: from + BATCH });

    /* Carrinho esquecido: só para quem autorizou ofertas, uma vez por carrinho e sem repetir quem já recebeu no WhatsApp. */
    const carts = new Map<number, any>(), told = new Set<string>();
    const want = cfg.cart_hours > 0 ? people.filter((p) => p.file.promo) : [];
    for (let i = 0; i < want.length; i += 50) {
      const p = new URLSearchParams({ "searchCriteria[pageSize]": "100", fields: "items[id,items_count,updated_at,customer[id]]" });
      const day = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace("T", " ");
      [["customer_id", want.slice(i, i + 50).map((x) => x.id).join(","), "in"], ["is_active", "1", "eq"], ["updated_at", day(started - cfg.cart_hours * 3600_000), "lteq"], ["updated_at", day(started - 7 * DAY), "gteq"]].forEach(([f, v, c], g) => { const k = `searchCriteria[filterGroups][${g}][filters][0]`; p.set(`${k}[field]`, f); p.set(`${k}[value]`, v); p.set(`${k}[conditionType]`, c); });
      const r = await api.call(`/V1/carts/search?${p}`);
      if (!r.ok) { console.error("[app-round] carrinhos HTTP", r.status); await r.text(); break; }
      for (const q of (await r.json()).items || []) if (Number(q.items_count) > 0 && q.customer?.id) carts.set(Number(q.customer.id), q);
    }
    if (carts.size) {
      const { data, error } = await sb.from("cart_recovery_log").select("magento_quote_id").in("magento_quote_id", [...carts.values()].map((q) => String(q.id)));
      if (error) carts.clear(); else for (const l of data || []) told.add(String(l.magento_quote_id));
    }

    /* Favoritos */
    const skus = [...new Set(people.flatMap((p) => (p.file.favs || []).map((f) => f.sku)))], now = new Map<string, Now>();
    const products = skus.length ? await productsBySku(api, skus) : [];
    await pool(products, 6, until - 8_000, async (p) => { const c = card(p, api.site); now.set(c.sku, { price: c.price, stock: await stockOf(api, c.sku), name: c.name }); });

    await pool(people, 6, until, async ({ id, file, state }) => {
      const send: { title: string; body: string; url: string; tag: string }[] = [], favs: Record<string, Seen> = {}, texts: { sku: string; text: string }[] = [];
      for (const f of file.favs || []) {
        const n = now.get(f.sku);
        if (!n) { if (state.favs[f.sku]) favs[f.sku] = state.favs[f.sku]; continue; }
        const a = favoriteAlert(f, state.favs[f.sku], n, started);
        favs[f.sku] = a.next;
        if (a.text) texts.push({ sku: f.sku, text: a.text });
      }
      if (texts.length === 1) send.push({ title: "Novidade no seu favorito", body: texts[0].text, url: `/cliente/produto/${encodeURIComponent(texts[0].sku)}`, tag: "favorito" });
      else if (texts.length) send.push({ title: `${texts.length} favoritos com novidade`, body: texts.slice(0, 3).map((t) => t.text).join("\n"), url: "/cliente/favoritos", tag: "favorito" });
      const q = carts.get(id);
      const next: State = { ...state, favs };
      if (q && !told.has(String(q.id)) && !(state.cart && (state.cart.id === Number(q.id) && started - Date.parse(state.cart.at) < 15 * DAY || started - Date.parse(state.cart.at) < 3 * DAY))) {
        const n = Number(q.items_count);
        send.push({ title: "Seu carrinho está guardado", body: `Você deixou ${n} ${n === 1 ? "produto" : "produtos"} no carrinho. Toque para continuar.`, url: "/cliente/carrinho", tag: "carrinho" });
        next.cart = { id: Number(q.id), at: new Date(started).toISOString() };
      }
      if (!send.length && JSON.stringify(Object.entries(favs).map(([k, v]) => [k, v.p, v.s])) === JSON.stringify(Object.entries(state.favs).map(([k, v]) => [k, v.p, v.s]))) return;
      if (!(await writeFile(sb, `state/${id}.json`, next))) return; // sem o registro não dá para garantir envio único
      for (const m of send) if (await pushToCustomer(sb, id, api.site, m, m.tag === "carrinho")) { if (m.tag === "carrinho") out.carts++; else out.alerts++; }
    });
    return out;
  } finally { await freeLock(sb, LOCK); }
}
