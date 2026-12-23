// A cópia do banco é feita na VPS (scripts/backup-vps.sh), que grava aqui só o resultado. Este arquivo avisa quando ela falha ou para.
export const BACKUP_KEY = "backup_status";
export interface BackupStatus { ok: boolean; at: string; mb?: number; why?: string }
export function backupAlerts(raw: unknown, managers: string[], now = Date.now()): { user_id: string; title: string; message: string }[] {
  if (raw == null || raw === "") return []; // cópia ainda não instalada
  let s: BackupStatus | null = null; try { s = (typeof raw === "string" ? JSON.parse(raw) : raw) as BackupStatus; } catch { /* conteúdo ilegível também é aviso */ }
  const at = Date.parse(s?.at || ""), hours = (now - at) / 3600_000, when = Number.isFinite(at) ? new Date(at - 3 * 3600_000).toISOString().slice(0, 10).split("-").reverse().join("/") : "";
  const text = !s || !when ? "Não consegui ler o resultado da última cópia de segurança." : !s.ok ? `A cópia de segurança de ${when} falhou${s.why ? `: ${String(s.why).slice(0, 160)}` : ""}.` : hours > 36 ? `A última cópia de segurança do banco é de ${when}. Ela deveria ser diária.` : "";
  return text ? managers.map((user_id) => ({ user_id, title: "Cópia de segurança do banco", message: `${text} Na VPS, rode: nexus-backup.` })) : [];
}
