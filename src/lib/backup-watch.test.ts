import { expect, it } from "vitest";
import { backupAlerts } from "../../supabase/functions/_shared/backup-watch";
const now = Date.parse("2026-12-20T11:00:00Z"), run = (v: unknown) => backupAlerts(v, ["g"], now).map((a) => a.message).join();
it("avisa só quando a cópia falha, para ou não pode ser lida", () => {
  expect(run(null)).toBe(""); expect(run('{"ok":true,"at":"2026-12-20T07:17:00Z","mb":80}')).toBe("");
  expect(run('{"ok":true,"at":"2026-12-17T07:17:00Z"}')).toContain("é de 17/12/2026"); expect(run('{"ok":false,"at":"2026-12-20T07:17:00Z","why":"pouco espaço"}')).toContain("falhou: pouco espaço"); expect(run("xx")).toContain("Não consegui ler");
});
