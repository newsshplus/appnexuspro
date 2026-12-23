// Lista e previsão de um vendedor. A chance é aprendida com a loja inteira; só saem daqui os clientes e os valores dele.
import { CONTACT_ACTION, buildRecovery, contactDetail, leadCode, outcomes, outlook, readContact, resting, type Contact, type Purchase } from "./recovery.ts";
import { loadDeals, loadLastProducts, loadSales, productOf } from "./recovery-data.ts";
import { contactShare } from "./sales-contact.ts";
import { sellerPool } from "./draw.ts";
import { ownerOf } from "./recovery-alert.ts";

const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

export async function recoveryFor(sb: any, userId: string, now = new Date()) {
  const { data: sellers, error } = await sb.from("seller_assignments").select("user_id,seller_name");
  if (error) throw error;
  const names = new Set((sellers || []).filter((s: any) => s.user_id === userId).map((s: any) => norm(s.seller_name)).filter(Boolean));
  if (!names.size) return null;
  const since = new Date(now.getTime() - 365 * 86_400_000).toISOString();
  const [rows, { deals, failed }, products, log] = await Promise.all([
    loadSales(sb), loadDeals(sb), loadLastProducts(sb).catch(() => new Map()),
    (async () => { const out: any[] = []; for (let i = 0; i < 20; i++) { const { data, error: e } = await sb.from("activity_logs").select("id,user_id,details,created_at").eq("action", CONTACT_ACTION).gte("created_at", since).order("created_at", { ascending: false }).order("id").range(i * 1000, i * 1000 + 999); if (e) throw e; out.push(...(data || [])); if ((data || []).length < 1000) break; } return out; })(),
  ]);
  for (const r of rows) { const p = productOf(products, r); r.product = p?.name || ""; r.sku = p?.sku || ""; }
  const contacts = log.map(readContact).filter(Boolean) as Contact[], rest = resting(contacts, now), own = contacts.filter((c) => c.userId === userId);
  const pool = await sellerPool(sb), mine = (seller: string) => names.has(norm(seller));
  const all = buildRecovery(rows, deals, now, { mine });
  return {
    leads: all.leads.filter((l) => !rest.has(leadCode(l.key)) && ownerOf(l, sellers || [], pool) === userId),
    model: all.model, future: all.future, test: all.test, enough: all.enough, failed, share: contactShare(rows.filter((r: Purchase) => mine(r.seller || ""))),
    outlook: { terms: outlook(rows, now, mine).terms, sellers: [] }, result: outcomes(own, rows, now), detail: contactDetail(own, rows, now),
  };
}
