import { supabase } from "@/integrations/supabase/client";

const db = supabase as any;
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

export interface SheetSeller { name: string; sales: number }
/** Nomes da planilha ainda sem usuário, do que mais vende para o que menos vende. Grafias que só mudam em maiúscula ou acento contam juntas. */
export function unlinkedSellers(sold: (string | null)[], linked: string[]): SheetSeller[] {
  const has = new Set(linked.map(norm)), by = new Map<string, { sales: number; spell: Map<string, number> }>();
  for (const raw of sold) {
    const name = String(raw || "").trim(), k = norm(name);
    if (!k || has.has(k)) continue;
    const x = by.get(k) ?? { sales: 0, spell: new Map() };
    x.sales++; x.spell.set(name, (x.spell.get(name) || 0) + 1); by.set(k, x);
  }
  return [...by.values()].map((x) => ({ name: [...x.spell].sort((a, b) => b[1] - a[1])[0][0], sales: x.sales })).sort((a, b) => b.sales - a.sales);
}

/** "JULIA SILVA DE SOUZA" + "loja.com.br" → "julia.souza@loja.com.br" */
export function suggestEmail(name: string, domain: string): string {
  const w = norm(name).replace(/[^a-z0-9 ]/g, "").split(" ").filter(Boolean), d = domain.trim().toLowerCase().replace(/^.*@/, "");
  return !w.length || !d ? "" : `${w.length > 1 ? `${w[0]}.${w[w.length - 1]}` : w[0]}@${d}`;
}

/** Senha inicial sem caracteres que se confundem (0/O, 1/l/I), sempre com maiúscula, minúscula, número e símbolo. */
export function newPassword(): string {
  const sets = ["ABCDEFGHJKMNPQRSTUVWXYZ", "abcdefghijkmnpqrstuvwxyz", "23456789"];
  const pick = (s: string) => { const lim = 256 - (256 % s.length); for (;;) { const b = crypto.getRandomValues(new Uint8Array(1))[0]; if (b < lim) return s[b % s.length]; } };
  const block = () => pick(sets[0]) + pick(sets[1]) + pick(sets[1]) + pick(sets[2]);
  return `${block()}-${block()}-${block()}`;
}

/** O CRM, o bolsão e a telefonia só aceitam como responsável quem tem também o papel "seller". */
export async function ensureSellerRole(userId: string) {
  const { error } = await db.from("user_roles").insert({ user_id: userId, role: "seller" });
  // 23505: já tem o papel. 22P02: banco antigo sem esse papel, e o vínculo por nome continua valendo.
  if (error && !["23505", "22P02"].includes(error.code)) throw error;
}

/** Troca nome e setores do vendedor sem ficar um instante sem vínculo: o banco devolve a carteira inteira à fila quando o último vínculo é apagado. */
export async function linkSeller(userId: string, name: string, categoryIds: string[]) {
  const { data, error } = await db.from("seller_assignments").select("id,category_id").eq("user_id", userId);
  if (error) throw error;
  const want: (string | null)[] = categoryIds.length ? categoryIds : [null], have: { id: string; category_id: string | null }[] = data || [];
  const keep = have.filter((r, i) => want.includes(r.category_id) && have.findIndex((x) => x.category_id === r.category_id) === i);
  const add = want.filter((c) => !keep.some((r) => r.category_id === c)), drop = have.filter((r) => !keep.includes(r));
  if (keep.length) { const r = await db.from("seller_assignments").update({ seller_name: name }).in("id", keep.map((x) => x.id)); if (r.error) throw r.error; }
  if (add.length) { const r = await db.from("seller_assignments").insert(add.map((category_id) => ({ user_id: userId, seller_name: name, category_id }))); if (r.error) throw r.error; }
  if (drop.length) { const r = await db.from("seller_assignments").delete().in("id", drop.map((x) => x.id)); if (r.error) throw r.error; }
  await ensureSellerRole(userId);
}
