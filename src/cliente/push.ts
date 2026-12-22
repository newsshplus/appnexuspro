import { api } from "./api";

export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const installed = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;
/** "instalar": no iPhone as notificações só existem depois de instalar o aplicativo. */
export function pushSupport(): "ok" | "instalar" | "nao" | "bloqueado" {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return Notification.permission === "denied" ? "bloqueado" : "ok";
  return isIos() && !installed() ? "instalar" : "nao";
}
const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=")), (c) => c.charCodeAt(0));

export async function currentPush(): Promise<PushSubscription | null> {
  if (pushSupport() !== "ok" || Notification.permission !== "granted") return null;
  const reg = await navigator.serviceWorker.getRegistration("/cliente");
  return (await reg?.pushManager.getSubscription()) ?? null;
}
export async function turnOnPush(key: string): Promise<void> {
  if (!key) throw new Error("As notificações não estão prontas na loja. Tente mais tarde.");
  if ((await Notification.requestPermission()) !== "granted") throw new Error("Você não permitiu as notificações. Dá para liberar nas configurações do navegador.");
  const reg = await navigator.serviceWorker.register("/cliente-sw.js", { scope: "/cliente" });
  for (let i = 0; !reg.active && i < 50; i++) await new Promise((r) => setTimeout(r, 100));
  await (await reg.pushManager.getSubscription())?.unsubscribe();
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) as BufferSource });
  await api("push_on", { subscription: sub.toJSON() });
}
export async function turnOffPush(): Promise<void> {
  const sub = await currentPush();
  if (!sub) return;
  await api("push_off", { endpoint: sub.endpoint }).catch(() => undefined);
  await sub.unsubscribe();
}
