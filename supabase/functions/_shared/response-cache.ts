// Cache curto de respostas (em memória da instância) para consultas idênticas feitas em sequência
// por vários usuários. Reduz chamadas repetidas ao Magento/Google sem exigir migration.
// body.force === true ignora o cache. Só guarda respostas 200 em JSON.
const store = new Map<string, { at: number; text: string; headers: [string, string][] }>();

export function withResponseCache(name: string, ttlMs: number, handler: (req: Request) => Response | Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return handler(req);
    const raw = await req.clone().text().catch(() => "");
    let body: Record<string, unknown> = {};
    try { body = raw ? JSON.parse(raw) : {}; } catch { return handler(req); }
    if (body.force === true || body.cron === true) return handler(req);
    const key = `${name}:${raw}`;
    const hit = store.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return new Response(hit.text, { status: 200, headers: hit.headers });
    const res = await handler(req);
    if (res.status === 200 && (res.headers.get("Content-Type") || "").includes("json")) {
      const text = await res.clone().text();
      if (text.length < 2_000_000) {
        if (store.size > 50) store.delete(store.keys().next().value as string);
        store.set(key, { at: Date.now(), text, headers: [...res.headers.entries()] });
      }
    }
    return res;
  };
}
