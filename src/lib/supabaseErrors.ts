export function isMissingSchemaError(error: unknown, table?: string): boolean {
  if (!error || typeof error !== "object") return false;
  const candidate = error as { code?: unknown; message?: unknown };
  if (candidate.code !== "PGRST205") return false;
  if (!table) return true;
  return String(candidate.message || "").includes(`'public.${table}'`);
}
