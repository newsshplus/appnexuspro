import { withAuth } from "../_shared/guard.ts";
// Configuração e ofertas do aplicativo do cliente (Atendimento › App do cliente).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { campaignUrl } from "../_shared/app-alerts.ts";
import { CAMPAIGN, campaignNow, pool, type Campaign } from "../_shared/app-round.ts";
import { APP_KEY, appConfig, customerFile, customerIds, readFile, writeFile } from "../_shared/app-store.ts";
import { saveJson } from "../_shared/setting-lock.ts";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const view = (c: Campaign | null) => c && { title: c.title, at: c.at, total: c.ids.length, done: c.next, sent: c.sent };

async function audience(sb: any) {
  const ids = await customerIds(sb), promo: number[] = [];
  let devices = 0, read = 0;
  await pool(ids, 20, Date.now() + 25_000, async (id) => { const f = await customerFile(sb, id); read++; if (f.subs.length) { devices++; if (f.promo) promo.push(id); } });
  return { promo, devices, partial: read < ids.length };
}

serve(withAuth("admin", async (req) => {
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({} as any)), c = body.config;
  try {
    if (body.action === "campaign_run") return json({ campaign: view(await campaignNow(sb)) });
    if (body.action === "campaign") {
      const title = String(body.title || "").trim().slice(0, 60), text = String(body.body || "").trim().slice(0, 180), url = campaignUrl(body.kind, body.value);
      if (!title || !text || !url) return json({ error: "Preencha título, mensagem e o que abrir ao tocar." }, 400);
      if (!(await appConfig(sb)).enabled) return json({ error: "Ligue o aplicativo antes de enviar." }, 400);
      const last = await readFile<Campaign>(sb, CAMPAIGN);
      if (last && last.next < last.ids.length) return json({ error: "A oferta anterior ainda está sendo enviada." }, 409);
      if (last && Date.now() - Date.parse(last.at) < 60_000) return json({ error: "Uma oferta acabou de ser enviada. Espere um minuto." }, 409);
      const a = await audience(sb);
      if (a.partial) return json({ error: "Não foi possível ler todos os clientes agora. Nada foi enviado, tente de novo." }, 503);
      if (!a.promo.length) return json({ error: "Nenhum cliente autorizou ofertas ainda." }, 400);
      const made: Campaign = { title, body: text, url, ids: a.promo, next: 0, sent: 0, at: new Date().toISOString() };
      if (!(await writeFile(sb, CAMPAIGN, made))) return json({ error: "Não foi possível guardar a oferta. Nada foi enviado." }, 500);
      return json({ campaign: view(made) });
    }
    if (body.action === "save") {
      const whatsapp = String(c?.whatsapp || "").replace(/\D/g, "");
      if (whatsapp && (whatsapp.length < 10 || whatsapp.length > 13)) return json({ error: "Informe o WhatsApp com DDD." }, 400);
      await saveJson(sb, APP_KEY, { enabled: c?.enabled === true, name: String(c?.name || "").trim().slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(c?.color || "") ? c.color : "", whatsapp: whatsapp.length <= 11 && whatsapp ? `55${whatsapp}` : whatsapp, highlight: String(c?.highlight || "").trim().slice(0, 140), cart_hours: Math.max(0, Math.min(72, Math.floor(Number(c?.cart_hours) || 0))) });
      return json({ config: await appConfig(sb) });
    }
    const [config, a, last] = await Promise.all([appConfig(sb), audience(sb), readFile<Campaign>(sb, CAMPAIGN)]);
    return json({ config, devices: a.devices, promo: a.promo.length, partial: a.partial, campaign: view(last) });
  } catch (e) {
    console.error("[customer-app-admin]", e);
    return json({ error: e instanceof Error ? e.message : "Falha no aplicativo do cliente." }, 500);
  }
}));
