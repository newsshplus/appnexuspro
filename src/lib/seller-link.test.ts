import { beforeEach, describe, expect, it, vi } from "vitest";
const h = vi.hoisted(() => ({ rows: [] as any[], min: 99, seq: 0, roles: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: (t: string) => ({
  select: () => ({ eq: async () => ({ data: h.rows.map((r) => ({ ...r })), error: null }) }),
  insert: async (v: any) => { if (t === "user_roles") { h.roles.push(v); return { error: { code: "23505" } }; } for (const r of [v].flat()) h.rows.push({ id: `n${h.seq++}`, ...r }); return { error: null }; },
  update: (v: any) => ({ in: async (_: string, ids: string[]) => { h.rows.forEach((r) => ids.includes(r.id) && Object.assign(r, v)); return { error: null }; } }),
  delete: () => ({ in: async (_: string, ids: string[]) => { h.rows = h.rows.filter((r) => !ids.includes(r.id)); h.min = Math.min(h.min, h.rows.length); return { error: null }; } }),
}) } }));
import { linkSeller, newPassword, suggestEmail, unlinkedSellers } from "./seller-link";

describe("vendedores da planilha", () => {
  beforeEach(() => { h.rows = []; h.min = 99; h.roles = []; });
  it("lista só quem falta vincular e junta grafias", () => {
    expect(unlinkedSellers(["HF", "hf ", "HF", "Júlia Souza", "JULIA  SOUZA", null, "", "Carlos"], ["carlos"])).toEqual([{ name: "HF", sales: 3 }, { name: "Júlia Souza", sales: 2 }]);
  });
  it("sugere e-mail e gera senha", () => {
    expect(suggestEmail("JÚLIA SILVA DE SOUZA", "@Loja.com.br")).toBe("julia.souza@loja.com.br"); expect(suggestEmail("HF", "loja.com")).toBe("hf@loja.com"); expect(suggestEmail("HF", "")).toBe("");
    const p = newPassword(); expect(p).toMatch(/^([A-Z][a-z]{2}\d-?){3}$/); expect(newPassword()).not.toBe(p);
  });
  it("troca nome e setor sem nunca ficar sem vínculo", async () => {
    h.rows = [{ id: "a", category_id: "c1", seller_name: "X" }, { id: "b", category_id: "c2", seller_name: "X" }];
    await linkSeller("u", "HF", ["c2", "c3"]);
    expect(h.rows.map((r) => [r.category_id, r.seller_name])).toEqual([["c2", "HF"], ["c3", "HF"]]);
    h.min = 99; await linkSeller("u", "HF", []);
    expect(h.rows).toHaveLength(1); expect(h.rows[0].category_id).toBeNull(); expect(h.min).toBeGreaterThan(0); expect(h.roles).toHaveLength(2);
  });
});
