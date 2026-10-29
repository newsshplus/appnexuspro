import { applyEnvSecrets } from "./secrets.ts";
// Shared Evolution API WhatsApp sender — reused by any alert function.
// The legacy send-whatsapp-cambio keeps its own inline copy untouched.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

export type WhatsAppSendResult = {
  ok: boolean;
  sent: number;
  failed: number;
  disabled?: boolean;
  reason?: string;
  results?: any[];
};

export async function sendWhatsAppMessage(
  message: string,
  overrideNumbers?: string[],
): Promise<WhatsAppSendResult> {
  const url = Deno.env.get("SUPABASE_URL")!;
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const sb = createClient(url, key);

  const { data: settings } = await sb
    .from("system_settings")
    .select("key, value")
    .in("key", [
      "evolution_api_url",
      "evolution_api_key",
      "evolution_instance",
      "evolution_whatsapp_numbers",
      "evolution_whatsapp_enabled",
    ]);

  const cfg: Record<string, string> = {};
  (settings || []).forEach((s: any) => {
    cfg[s.key] = s.value;
  });
  applyEnvSecrets(cfg);

  if (cfg.evolution_whatsapp_enabled !== "true") {
    return { ok: true, sent: 0, failed: 0, disabled: true, reason: "WhatsApp disabled globally" };
  }

  const apiUrl = cfg.evolution_api_url;
  const apiKey = cfg.evolution_api_key;
  const instance = cfg.evolution_instance;
  if (!apiUrl || !apiKey || !instance) {
    return { ok: false, sent: 0, failed: 0, reason: "Evolution API not configured" };
  }

  const source = overrideNumbers && overrideNumbers.length > 0
    ? overrideNumbers
    : (cfg.evolution_whatsapp_numbers || "").split(",");
  const numbers = source.map((n) => n.trim()).filter(Boolean);
  if (numbers.length === 0) {
    return { ok: false, sent: 0, failed: 0, reason: "No recipient numbers" };
  }

  let sent = 0;
  let failed = 0;
  const results: any[] = [];
  for (const number of numbers) {
    const cleanNumber = number.replace(/\D/g, "");
    try {
      const res = await fetch(`${apiUrl}/message/sendText/${instance}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", apikey: apiKey },
        body: JSON.stringify({ number: cleanNumber, text: message }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) sent++;
      else failed++;
      results.push({ number: cleanNumber, success: res.ok, data });
    } catch (err: any) {
      failed++;
      results.push({ number: cleanNumber, success: false, error: err?.message });
    }
  }

  return { ok: failed === 0, sent, failed, results };
}
