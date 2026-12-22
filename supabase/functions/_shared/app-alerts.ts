// Regras (puras) dos avisos do aplicativo: favorito que baixou de preço ou voltou ao estoque, e destino da notificação.
export type Fav = { sku: string; p: number | null; s: boolean | null; at: string };
export type Seen = { p: number | null; s: boolean | null; at: string; sent?: string };
export type Now = { price: number | null; stock: boolean | null; name: string };
const DAY = 86400_000, MIN_DROP = 0.03;
const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

/** Compara o favorito com o que vale agora. Só avisa queda de verdade (3% ou mais) e no máximo uma vez por semana por produto. */
export function favoriteAlert(fav: Fav, seen: Seen | undefined, now: Now, at: number): { next: Seen; text: string | null } {
  const base = seen && seen.at >= fav.at ? seen : { p: fav.p, s: fav.s, at: fav.at, sent: seen?.sent };
  const next: Seen = { p: now.price ?? base.p, s: now.stock ?? base.s, at: new Date(at).toISOString(), ...(base.sent ? { sent: base.sent } : {}) };
  const back = base.s === false && now.stock === true;
  const drop = now.stock !== false && !!base.p && !!now.price && now.price <= base.p * (1 - MIN_DROP);
  if (!back && !drop) return { next, text: null };
  if (base.sent && at - Date.parse(base.sent) < 7 * DAY) return { next, text: null };
  next.sent = next.at;
  const price = now.price ? ` por ${brl(now.price)}` : "";
  return { next, text: back ? `Voltou ao estoque${price}: ${now.name}` : `Baixou de ${brl(base.p!)} para ${brl(now.price!)}: ${now.name}` };
}

export function campaignUrl(kind: unknown, value: unknown): string | null {
  const v = String(value || "").trim().slice(0, 80);
  if (kind === "busca") return v ? `/cliente/buscar?q=${encodeURIComponent(v)}` : null;
  if (kind === "produto") return v ? `/cliente/produto/${encodeURIComponent(v)}` : null;
  return "/cliente";
}
