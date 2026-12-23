// Importa uma empresa pelo CNPJ (Receita Federal/BrasilAPI) como cliente do CRM, na carteira de quem importou.
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getRequestUser } from "../_shared/auth.ts";
import { fetchCnpjInfo, isValidCnpj, onlyDigits } from "../_shared/cnpj.ts";
import { cnpjaInfo } from "../_shared/cnpja.ts";
import { scoreQualification, cnpjStatus } from "../_shared/crm-qualification.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const SELECT = "id, full_name, phone, email, company, source, lifecycle_stage, assigned_to, tags, updated_at, cnpj, qualification_score";

serve(withAuth("user", async (req) => {
  try {
    const user = await getRequestUser(req);
    if (!user) return json({ error: "Sessão inválida. Entre novamente." }, 401);
    const body = await req.json();
    const cnpj = onlyDigits(body?.cnpj);
    if (!isValidCnpj(cnpj)) return json({ error: "CNPJ inválido (dígitos verificadores não conferem)." }, 400);

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const { data: existing } = await sb.from("crm_contacts").select(`${SELECT}`).eq("cnpj", cnpj).limit(1).maybeSingle();
    if (existing) {
      const mine = existing.assigned_to === user.id;
      return json({ ok: true, already_exists: true, contact: mine ? existing : { id: null, full_name: existing.full_name }, mine,
        message: mine ? "Este CNPJ já está na sua carteira." : "Este CNPJ já é cliente de outro vendedor." });
    }

    const r = await fetchCnpjInfo(cnpj);
    const i = r.ok ? r.info : await cnpjaInfo(sb, cnpj); // empresa nova ainda não está na consulta gratuita
    if (!i) return json({ error: r.ok ? "" : r.error, not_found: !r.ok && r.notFound }, !r.ok && r.notFound ? 404 : 502);
    const name = String(body?.contact_name || "").trim() || i.razao_social || `Empresa ${cnpj}`;
    const phone = String(body?.phone || "").trim() || (i.telefone || null);
    const email = String(body?.email || "").trim() || i.email;
    const fields = {
      cnpj, cnpj_razao_social: i.razao_social, cnpj_situacao: i.situacao, cnpj_abertura: i.abertura,
      cnpj_porte: i.porte, cnpj_capital: i.capital, cnpj_consultado_em: new Date().toISOString(),
      cnpj_endereco: i.endereco, cnpj_telefone: i.telefone, cnpj_email: i.email,
    };
    const score = scoreQualification({ phone, email, company: i.razao_social, ...fields });
    const row = {
      full_name: name, company: i.razao_social, phone, email, source: "import",
      lifecycle_stage: body?.lifecycle_stage === "lead" ? "lead" : "customer",
      assigned_to: user.id, created_by: user.id, ...(body?.tag === "Empresa nova" ? { tags: ["Empresa nova"] } : {}), qualification_score: score, ...fields,
    };
    let { data, error } = await sb.from("crm_contacts").insert(row).select(SELECT).single();
    if (error && (error as any).code === "23505") {
      // telefone já usado por outra ficha: importa sem o telefone em vez de falhar
      ({ data, error } = await sb.from("crm_contacts").insert({ ...row, phone: null }).select(SELECT).single());
    }
    if (error) return json({ error: error.message }, 500);
    return json({ ok: true, already_exists: false, contact: data, score, status: cnpjStatus({ cnpj, cnpj_situacao: i.situacao }) });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
}));
