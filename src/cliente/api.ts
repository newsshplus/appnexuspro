import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/integrations/supabase/config";

export type Card = { sku: string; name: string; image: string; price: number | null; was: number | null; cash: number | null; installment: number | null; simple: boolean };
export type Product = Card & { images: string[]; description: string; in_stock: boolean | null; url: string };
export type Category = { id: number; name: string; children: { id: number; name: string }[] };
export type Config = { enabled: boolean; name: string; color: string; whatsapp: string; highlight: string; site: string; push_key: string };
export type Cart = { items: { id: number; sku: string; name: string; qty: number; price: number; image: string }[]; subtotal: number; discount: number; checkout: string; failed?: string[] };
export type QuickItem = { sku: string; name: string; times: number; qty: number; last: string; card: (Card & { mine: boolean; steps: { qty: number; price: number }[] }) | null };
export type OrderCard = { number: string; date: string; total: number; label: string; step: number; closed: boolean; count: number; first: string };
export type Order = OrderCard & {
  items: { sku: string; name: string; qty: number; price: number }[]; subtotal: number; shipping: number; discount: number; address: string;
  track: { link: string; code: string; carrier: string; nf: string } | null; movement: { label: string; event: string; at: string } | null; notes: string[]; notice?: string;
};
export type Account = { session: string; name: string; email: string };

const KEY = "cliente-conta";
let memory: Account | null = null;
export function account(): Account | null {
  try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return memory; }
}
export function setAccount(a: Account | null) {
  memory = a;
  try { if (a) localStorage.setItem(KEY, JSON.stringify(a)); else localStorage.removeItem(KEY); } catch { /* só nesta visita */ }
  window.dispatchEvent(new Event("conta"));
}

export class ApiError extends Error { constructor(message: string, public status: number) { super(message); } }

export async function api<T>(action: string, data: Record<string, unknown> = {}): Promise<T> {
  const session = account()?.session;
  let r: Response;
  try {
    r = await fetch(`${SUPABASE_URL}/functions/v1/customer-app`, { method: "POST", headers: { "Content-Type": "application/json", apikey: SUPABASE_ANON_KEY }, body: JSON.stringify({ ...data, action, ...(session ? { session } : {}) }), signal: AbortSignal.timeout(50_000) });
  } catch { throw new ApiError(navigator.onLine ? "A loja demorou para responder. Tente de novo." : "Você está sem internet.", 0); }
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) {
    if (r.status === 401 && session && action !== "login") setAccount(null);
    throw new ApiError(d?.error || "Não deu certo agora. Tente de novo.", r.status);
  }
  return d as T;
}

export const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
export const day = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" }).replace(/\./g, "");
