import { applyEnvSecrets } from "./secrets.ts";
// Acesso de leitura/escrita a pedidos do Magento, com a troca para o login de admin quando o token não tem permissão.

export type MagentoApi = {
  base: string; site: string;
  call: (path: string, init?: { method?: string; body?: unknown; timeoutMs?: number }) => Promise<Response>;
  orders: (filters: [field: string, value: string, cond: string][], opts?: { size?: number; page?: number; sort?: string; dir?: "ASC" | "DESC" }) => Promise<any[]>;
  tracks: (orderIds: number[]) => Promise<Map<number, any[]>>;
  shipments: (orderIds: number[]) => Promise<any[]>;
  /** Grava o comentário e pede ao Magento que envie por e-mail ao cliente. */
  emailCustomer: (orderId: number, text: string) => Promise<boolean>;
};

export async function magentoApi(sb: any): Promise<MagentoApi> {
  const { data } = await sb.from("system_settings").select("key, value").in("key", ["magento_url", "magento_access_token", "magento_username", "magento_password"]);
  const cfg: Record<string, string> = {};
  (data || []).forEach((r: any) => { cfg[r.key] = String(r.value || "").trim(); });
  applyEnvSecrets(cfg);
  if (!cfg.magento_url) throw new Error("URL do Magento não configurada.");
  const site = cfg.magento_url.replace(/\/+$/, "").replace(/\/rest(\/V1)?$/i, "");
  const base = `${site}/rest`;
  let adminTried = false;
  const admin = async (): Promise<string> => {
    adminTried = true;
    if (!cfg.magento_username || !cfg.magento_password) return "";
    const r = await fetch(`${base}/V1/integration/admin/token`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ username: cfg.magento_username, password: cfg.magento_password }), signal: AbortSignal.timeout(10_000) });
    return r.ok ? String(await r.json()).trim() : "";
  };
  let token = (cfg.magento_access_token || "").replace(/^"+|"+$/g, "") || await admin();
  if (!token) throw new Error("Sem credencial válida do Magento.");

  const call: MagentoApi["call"] = async (path, init = {}) => {
    const go = () => fetch(`${base}${path}`, {
      method: init.method || "GET", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "User-Agent": "Mozilla/5.0 (compatible; NexusIntegration/1.0)" },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }), signal: AbortSignal.timeout(init.timeoutMs || 15_000),
    });
    let r = await go();
    if ((r.status === 401 || r.status === 403) && !adminTried) { const t = await admin(); if (t) { token = t; r = await go(); } }
    return r;
  };
  const search = (filters: [string, string, string][], size: number, page = 1, sort = "", dir = "DESC") => {
    const p = new URLSearchParams();
    filters.forEach(([f, v, c], i) => {
      p.set(`searchCriteria[filterGroups][${i}][filters][0][field]`, f);
      p.set(`searchCriteria[filterGroups][${i}][filters][0][value]`, v);
      p.set(`searchCriteria[filterGroups][${i}][filters][0][conditionType]`, c);
    });
    if (sort) { p.set("searchCriteria[sortOrders][0][field]", sort); p.set("searchCriteria[sortOrders][0][direction]", dir); }
    p.set("searchCriteria[pageSize]", String(size)); p.set("searchCriteria[currentPage]", String(page));
    return p.toString();
  };
  const orders: MagentoApi["orders"] = async (filters, o = {}) => {
    const r = await call(`/V1/orders?${search(filters, o.size || 20, o.page || 1, o.sort || "created_at", o.dir || "DESC")}`, { timeoutMs: 25_000 });
    if (!r.ok) throw new Error(`Magento recusou a consulta de pedidos (HTTP ${r.status}).`);
    return (await r.json())?.items || [];
  };
  const shipments: MagentoApi["shipments"] = async (ids) => {
    if (!ids.length) return [];
    try {
      const r = await call(`/V1/shipments?${search([["order_id", ids.join(","), "in"]], 100, 1, "entity_id", "ASC")}`, { timeoutMs: 20_000 });
      if (!r.ok) { console.error("[magento-orders] envios HTTP", r.status); return []; }
      return (await r.json())?.items || [];
    } catch (e) { console.error("[magento-orders] envios", e); return []; }
  };
  const tracks: MagentoApi["tracks"] = async (ids) => {
    const out = new Map<number, any[]>();
    for (const s of await shipments(ids)) out.set(Number(s.order_id), [...(out.get(Number(s.order_id)) || []), ...(s.tracks || [])]);
    return out;
  };
  const emailCustomer: MagentoApi["emailCustomer"] = async (id, text) => {
    try {
      // O comentário regrava o status do pedido: relê agora para não desfazer uma mudança recente.
      const now = await call(`/V1/orders/${id}?fields=entity_id,status`);
      const status = now.ok ? (await now.json())?.status : "";
      if (!status) return false;
      const r = await call(`/V1/orders/${id}/comments`, { method: "POST", body: { statusHistory: { comment: text, status, parent_id: id, is_visible_on_front: 1, is_customer_notified: 1 } }, timeoutMs: 20_000 });
      if (!r.ok) console.error("[magento-orders] e-mail HTTP", r.status);
      return r.ok;
    } catch (e) { console.error("[magento-orders] e-mail", e instanceof Error ? e.name : "falha"); return false; }
  };
  return { base, site, call, orders, tracks, shipments, emailCustomer };
}
