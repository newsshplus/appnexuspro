import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
// Edge function: check HTTP status of product URLs in batches.
// Returns { results: [{ url, status, ok }] }

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

import { getRequestUser } from "../_shared/auth.ts";

Deno.serve(withAuth("user", async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    if (!(await getRequestUser(req))) {
      return new Response(JSON.stringify({ error: "Sessão inválida. Entre novamente." }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const body = await req.json().catch(() => ({}));
    const urls = Array.isArray(body?.urls) ? body.urls : [];

    // No URLs provided (e.g. called from "Atualizar Tudo" without a list) — no-op.
    if (urls.length === 0) {
      return new Response(JSON.stringify({ results: [], skipped: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Limit batch size to avoid timeouts
    const limited = urls.slice(0, 50);

    const checkOne = async (url: string) => {
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 8000);
        // Use GET with redirect follow; some servers reject HEAD
        const resp = await fetch(url, {
          method: "GET",
          redirect: "follow",
          signal: ctrl.signal,
          headers: {
            "User-Agent":
              "Mozilla/5.0 (compatible; NexusLinkChecker/1.0)",
          },
        });
        clearTimeout(timeout);
        return { url, status: resp.status, ok: resp.ok };
      } catch (e: any) {
        return { url, status: 0, ok: false, error: e?.message || "fetch_error" };
      }
    };

    // Process in chunks of 10 in parallel
    const results: Array<{ url: string; status: number; ok: boolean; error?: string }> = [];
    for (let i = 0; i < limited.length; i += 10) {
      const chunk = limited.slice(i, i + 10);
      const r = await Promise.all(chunk.map(checkOne));
      results.push(...r);
    }

    return new Response(JSON.stringify({ results }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ error: e?.message || "unknown" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
}));
