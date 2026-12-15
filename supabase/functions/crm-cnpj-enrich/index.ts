// Consulta o CNPJ de um cliente do CRM na Receita Federal (BrasilAPI), grava na ficha e recalcula o score.
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { fetchCnpjInfo, extractCnpj, isValidCnpj, onlyDigits } from "../_shared/cnpj.ts";
import { scoreQualification, cnpjStatus } from "../_shared/crm-qualification.ts";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });
const CACHE_MS = 30 * 24 * 3600 * 1000;

serve(withAuth("user", async (req) => {
  try {
    const { contact_id, cnpj: cnpjInput, force } = await req.json();
    if (!contact_id) return json({ error: "contact_id é obrigatório" }, 400);

    // Leitura com o JWT do usuário: a RLS do CRM decide se ele enxerga esta ficha.
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const isService = token === serviceKey;
    const reader = isService
      ? createClient(url, serviceKey)
      : createClient(url, Deno.env.get("SUPABASE_ANON_KEY") || serviceKey, { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: contact, error } = await reader.from("crm_contacts")
      .select("id, full_name, phone, email, company, notes, cnpj, cnpj_situacao, cnpj_abertura, cnpj_porte, cnpj_capital, cnpj_consultado_em, cnpj_endereco")
      .eq("id", contact_id).maybeSingle();
    if (error) return json({ error: error.message }, 400);
    if (!contact) return json({ error: "Cliente não encontrado ou sem acesso." }, 404);

    const cnpj = onlyDigits(cnpjInput) || contact.cnpj || extractCnpj(`${contact.notes || ""} ${contact.company || ""}`);
    if (!cnpj) return json({ error: "Informe o CNPJ do cliente." }, 400);
    if (!isValidCnpj(cnpj)) return json({ error: "CNPJ inválido (dígitos verificadores não conferem)." }, 400);

    const sb = createClient(url, serviceKey);
    const fresh = contact.cnpj === cnpj && contact.cnpj_situacao && contact.cnpj_consultado_em
      && Date.now() - Date.parse(contact.cnpj_consultado_em) < CACHE_MS;
    let patch: Record<string, unknown>;
    if (fresh && !force) {
      patch = {};
    } else {
      const r = await fetchCnpjInfo(cnpj);
      if (!r.ok) return json({ error: r.error, not_found: r.notFound }, r.notFound ? 404 : 502);
      patch = {
        cnpj, cnpj_razao_social: r.info.razao_social, cnpj_situacao: r.info.situacao,
        cnpj_abertura: r.info.abertura, cnpj_porte: r.info.porte, cnpj_capital: r.info.capital,
        cnpj_endereco: r.info.endereco, cnpj_telefone: r.info.telefone, cnpj_email: r.info.email,
        cnpj_consultado_em: new Date().toISOString(),
      };
    }
    const merged = { ...contact, ...patch };
    const score = scoreQualification(merged);
    const { error: uerr } = await sb.from("crm_contacts").update({ ...patch, qualification_score: score }).eq("id", contact_id);
    if (uerr) return json({ error: uerr.message }, 500);
    return json({ ok: true, cached: !!(fresh && !force), score, status: cnpjStatus(merged), cnpj: { ...patch, cnpj } });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
}));
