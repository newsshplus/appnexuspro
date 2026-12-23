// Empresas recém-abertas (CNPJá). Só busca quando alguém pede: cada 10 empresas gastam 1 crédito.
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getRequestUser } from "../_shared/auth.ts";
import { CNPJA_KEY, cnpja, cnpjaKey, credits } from "../_shared/cnpja.ts";
import { apiProblem, readCompany, searchQuery, type NewCompany } from "../_shared/new-companies.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const ACTION = "busca_empresas_novas", DAILY = 5;
const cache = new Map<string, { until: number; value: { companies: NewCompany[]; next: string; count: number } }>();

serve(withAuth("user", async (req) => {
  try {
    const user = await getRequestUser(req); if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!), body = await req.json().catch(() => ({})) as Record<string, any>;
    const { data: roles } = await sb.from("user_roles").select("role").eq("user_id", user.id), admin = (roles || []).some((r: any) => r.role === "admin" || r.role === "superadmin");
    if (body.action === "save-key") {
      if (!admin) return json({ error: "Só o administrador cadastra a chave." }, 403);
      const value = String(body.key || "").trim(); if (!/^[\x21-\x7e]{20,200}$/.test(value)) return json({ error: "Isso não parece uma chave da CNPJá." }, 400);
      const test = await cnpja(value, "credit"); if (!test.ok) return json({ error: test.status === 401 || test.status === 403 ? "A CNPJá recusou esta chave. Copie de novo no site." : apiProblem(test.status) }, 400);
      const updated_at = new Date().toISOString(), up = await sb.from("system_settings").update({ value, updated_at }).eq("key", CNPJA_KEY).select("key");
      const bad = up.error || (up.data?.length ? null : (await sb.from("system_settings").insert({ key: CNPJA_KEY, value, updated_at })).error); if (bad) throw new Error(bad.message);
      return json({ configured: true, credits: await credits(value) });
    }
    const key = await cnpjaKey(sb);
    if (body.action === "status") return json({ configured: !!key, admin, credits: key && admin ? await credits(key) : null });
    if (!key) return json({ error: "A chave da CNPJá ainda não foi cadastrada." }, 400);

    const token = String(body.next || ""); if (token && !/^[\w-]{16,64}$/.test(token)) return json({ error: "Página inválida. Busque de novo." }, 400);
    const q = token ? new URLSearchParams({ token }) : searchQuery(body.filters || {}); if (typeof q === "string") return json({ error: q }, 400);
    let hit = cache.get(q.toString()); const cached = !!hit && hit.until > Date.now();
    if (!cached) {
      if (!admin) {
        const day = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10), { count, error } = await sb.from("activity_logs").select("id", { count: "exact", head: true }).eq("user_id", user.id).eq("action", ACTION).gte("created_at", `${day}T03:00:00Z`);
        if (error) throw new Error(error.message); if ((count || 0) >= DAILY) return json({ error: `Você já fez ${DAILY} buscas hoje. Amanhã libera de novo.` }, 429);
      }
      const r = await cnpja(key, `office?${q}`); if (!r.ok) { console.error("[new-companies]", r.status, (await r.text()).slice(0, 300)); return json({ error: apiProblem(r.status) }, r.status === 429 ? 429 : 502); }
      const d = await r.json(); if (!Array.isArray(d?.records)) throw new Error("formato inesperado");
      hit = { until: Date.now() + 12 * 3600_000, value: { companies: d.records.map(readCompany).filter(Boolean), next: typeof d.next === "string" ? d.next : "", count: Number(d.count) || 0 } };
      if (cache.size > 100) cache.clear(); cache.set(q.toString(), hit);
      const { error } = await sb.from("activity_logs").insert({ user_id: user.id, action: ACTION, page: "/vendas", details: JSON.stringify({ found: d.records.length, credits: Math.ceil(d.records.length / 10) }) }); if (error) console.error("[new-companies] histórico", error.message);
    }
    const v = hit!.value, known = v.companies.length ? await sb.from("crm_contacts").select("cnpj,assigned_to").in("cnpj", v.companies.map((c) => c.cnpj)) : { data: [], error: null }; if (known.error) throw new Error(known.error.message);
    const owner = new Map((known.data || []).map((c: any) => [c.cnpj, c.assigned_to]));
    return json({ ...v, companies: v.companies.map((c) => (owner.has(c.cnpj) ? { ...c, crm: owner.get(c.cnpj) === user.id ? "mine" : "other" } : c)), cached, credits: admin ? await credits(key) : null });
  } catch (e) { console.error("[new-companies]", e instanceof Error ? e.message : e); return json({ error: "Não deu certo agora. Tente de novo em alguns minutos." }, 500); }
}));
