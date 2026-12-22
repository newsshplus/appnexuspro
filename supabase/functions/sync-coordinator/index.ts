// Coordena sincronizações feitas NO NAVEGADOR (ex.: planilha de vendas no Google Sheets):
// só um usuário por vez, e sem repetir enquanto os dados estão frescos para todos.
//   begin -> { run: true } ou { run: false, reason: "fresh" | "in_progress", last_at }
//   status -> horário da última atualização de qualquer setor
//   end   -> libera o lock e (ok=true) marca a hora da última atualização
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { beginSync, endSync } from "../_shared/sync-guard.ts";

const KEYS = new Set(["sales_sheet"]);
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") return new Response(null);
  try {
    const input = await req.clone().json();
    // status -> "assinatura" (só horários) das últimas atualizações, para todos os usuários saberem que há dados novos.
    if (input?.action === "status") {
      const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
      const { data, error } = await sb.from("system_settings").select("key,value").or("key.eq.system_auto_sync_last_completed_at,key.like.sync_guard_%_last_at");
      if (error) throw error;
      const times = (data || []).map((r: any) => String(r.value || "")).filter(Boolean).sort();
      return json({ signature: `${times.length}|${times[times.length - 1] || ""}` });
    }
    const { key, action, ttl_seconds, ok, force } = await req.json();
    if (!KEYS.has(String(key))) return json({ error: "Chave de sincronização desconhecida." }, 400);
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (action === "begin") {
      const ttl = Math.min(3600, Math.max(30, Number(ttl_seconds) || 300)) * 1000;
      // force (clique manual em "Atualizar Tudo"): ignora o "já atualizado há pouco" e assume trava abandonada
      // (ex.: atualização interrompida no celular), para o botão sempre buscar dados novos.
      if (force === true) {
        // Proteção do Magento/Google: mesmo no clique manual, não repete se alguém já atualizou nos últimos 2 minutos.
        const r0 = await beginSync(sb, String(key), { ttlMs: 2 * 60 * 1000, lockMs: 10 * 60 * 1000 });
        if (r0.run) return json(r0);
        if (r0.reason === "fresh") return json(r0);
        const r = await beginSync(sb, String(key), { ttlMs: ttl, lockMs: 10 * 60 * 1000, force: true });
        if (r.run) return json(r);
        await endSync(sb, String(key), false);
        return json(await beginSync(sb, String(key), { ttlMs: ttl, lockMs: 10 * 60 * 1000, force: true }));
      }
      return json(await beginSync(sb, String(key), { ttlMs: ttl, lockMs: 10 * 60 * 1000 }));
    }
    if (action === "end") {
      await endSync(sb, String(key), ok === true);
      return json({ ok: true });
    }
    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
}));
