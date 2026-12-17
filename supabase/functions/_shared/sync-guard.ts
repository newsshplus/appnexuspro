// Sincronização compartilhada (estilo Power BI): quando UM usuário atualiza, os outros reutilizam o resultado.
//  - "fresh": já sincronizado há menos de ttlMs -> não chama Magento/Google de novo;
//  - "in_progress": outro usuário está sincronizando agora -> não duplica a chamada.
// O lock é atômico (UPDATE ... WHERE value < agora) sobre a tabela system_settings, sem migration nova.
// Datas ISO (UTC) comparam corretamente como texto.
const lockKey = (k: string) => `sync_guard_${k}_lock`;
const lastKey = (k: string) => `sync_guard_${k}_last_at`;
const iso = (ms: number) => new Date(ms).toISOString();

export type BeginResult =
  | { run: true }
  | { run: false; reason: "fresh" | "in_progress"; last_at: string | null };

export async function beginSync(sb: any, key: string, opts: { ttlMs: number; lockMs: number; force?: boolean }): Promise<BeginResult> {
  const now = Date.now();
  const { data: last } = await sb.from("system_settings").select("value").eq("key", lastKey(key)).maybeSingle();
  const lastAt: string | null = last?.value || null;
  if (!opts.force && lastAt && now - Date.parse(lastAt) < opts.ttlMs) return { run: false, reason: "fresh", last_at: lastAt };

  const until = iso(now + opts.lockMs);
  // Tenta assumir o lock livre (vazio ou vencido) de forma atômica.
  const { data: taken } = await sb.from("system_settings").update({ value: until }).eq("key", lockKey(key)).lt("value", iso(now)).select("key");
  if (taken && taken.length) return { run: true };
  const { data: existing } = await sb.from("system_settings").select("key").eq("key", lockKey(key)).maybeSingle();
  if (!existing) {
    const { error } = await sb.from("system_settings").insert({ key: lockKey(key), value: until });
    if (!error) return { run: true };
  }
  return { run: false, reason: "in_progress", last_at: lastAt };
}

export async function endSync(sb: any, key: string, ok: boolean) {
  await sb.from("system_settings").upsert({ key: lockKey(key), value: "" }, { onConflict: "key" });
  if (ok) await sb.from("system_settings").upsert({ key: lastKey(key), value: iso(Date.now()) }, { onConflict: "key" });
}

const minutesAgo = (at: string | null) => (at ? Math.max(0, Math.round((Date.now() - Date.parse(at)) / 60000)) : null);

export function cachedBody(r: Extract<BeginResult, { run: false }>) {
  const mins = minutesAgo(r.last_at);
  return {
    success: true, cached: true, reason: r.reason, last_synced_at: r.last_at, count: 0, hasMore: false,
    message: r.reason === "fresh"
      ? `Dados já atualizados${mins != null ? ` há ${mins} min` : ""} por outro usuário. Nenhuma nova consulta foi feita ao Magento.`
      : "Outro usuário está atualizando agora. Os dados aparecem para todos assim que terminar.",
  };
}

export interface GuardOptions {
  key: string;
  ttlMs: number;
  lockMs: number;
  /** Parte variável da chave (ex.: período). */
  scope?: (body: Record<string, any>) => string;
  /** Falso para continuações (páginas 2..N) de uma sincronização já iniciada. */
  applies?: (body: Record<string, any>) => boolean;
}

/** Envolve o handler de uma Edge Function com a trava/cache compartilhados. */
export function withSyncGuard(sb: () => any, opts: GuardOptions, handler: (req: Request) => Response | Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return handler(req);
    const body = await req.clone().json().catch(() => ({}));
    if (body?.force === true || (opts.applies && !opts.applies(body))) return handler(req);
    const key = opts.scope ? `${opts.key}:${opts.scope(body)}` : opts.key;
    const client = sb();
    const begin = await beginSync(client, key, { ttlMs: opts.ttlMs, lockMs: opts.lockMs });
    if (!begin.run) {
      return new Response(JSON.stringify(cachedBody(begin)), { headers: { "Content-Type": "application/json" } });
    }
    let ok = false;
    try {
      const res = await handler(req);
      ok = res.status < 400;
      return res;
    } finally {
      await endSync(client, key, ok).catch(() => {});
    }
  };
}
