/** Ações do briefing já feitas, guardadas neste aparelho. Recompra some por 15 dias; o resto volta amanhã se continuar pendente. */
export type DoneMap = Record<string, number>;
const slot = (userId: string) => `nexus_briefing_feito_${userId}`;
export const doneUntil = (key: string, now = new Date()) =>
  key.startsWith("re-") ? now.getTime() + 15 * 86400000 : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
export function loadDone(userId: string, now = Date.now()): DoneMap {
  try { return Object.fromEntries(Object.entries(JSON.parse(localStorage.getItem(slot(userId)) || "{}") as DoneMap).filter(([, t]) => t > now)); } catch { return {}; }
}
export function saveDone(userId: string, done: DoneMap) { try { localStorage.setItem(slot(userId), JSON.stringify(done)); } catch { /* navegador sem armazenamento: vale só nesta tela */ } }
