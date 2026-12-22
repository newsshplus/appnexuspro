import { createContext, useContext, useEffect, useRef, useState, type SetStateAction } from "react";
import { markGlobalRefresh } from "@/lib/persistent-cache";

/**
 * Aviso único de "os dados mudaram", para o sistema INTEIRO. Quem grava ou sincroniza chama notifyDataChanged();
 * toda tela que mostra dados usa useOnDataChanged/useDataVersion (ou React Query/useCachedData, já ligados aqui).
 * A tela aberta recarrega na hora; as abas já visitadas recarregam depois, uma de cada vez, sem travar o celular.
 */
export const DATA_CHANGED = "nexus:data-changed";
/** sync: esta aba sincronizou; local: gravação ou botão desta aba; remote: outra aba, outro usuário ou o servidor. */
export type ChangeOrigin = "sync" | "local" | "remote";

const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel("nexus-data-changed");
let timer: ReturnType<typeof setTimeout> | undefined;
let pending: ChangeOrigin | null = null;
let lastNotify = 0;
const RANK: Record<ChangeOrigin, number> = { remote: 0, local: 1, sync: 2 };

export const lastNotifyAt = () => lastNotify;

export function notifyDataChanged(origin: ChangeOrigin = "local", share = true) {
  markGlobalRefresh();
  lastNotify = Date.now();
  if (!pending || RANK[origin] > RANK[pending]) pending = origin;
  if (share && origin !== "remote") channel?.postMessage("changed");
  clearTimeout(timer);
  timer = setTimeout(() => { // vários avisos seguidos viram um só
    const detail = { origin: pending };
    pending = null;
    window.dispatchEvent(new CustomEvent(DATA_CHANGED, { detail }));
  }, 60);
}
if (channel) channel.onmessage = () => notifyDataChanged("remote", false);

/** Falso dentro de uma aba de hub que está montada, mas escondida. */
export const TabActiveContext = createContext(true);

let silent = false;
/** Roda uma carga por trás dos dados que já estão na tela. */
export const quietReload = (fn: () => unknown) => {
  silent = true;
  try { return Promise.resolve(fn()).catch((e) => console.warn("[data-refresh]", e)); }
  catch (e) { console.warn("[data-refresh]", e); return Promise.resolve(); }
  finally { silent = false; }
};
/** Use em setLoading(startLoading()): na atualização automática mantém os dados na tela em vez de trocar por um carregando. */
export const startLoading = (): SetStateAction<boolean> => (silent ? (current: boolean) => current : true);

interface Entry { dirty: boolean; run: () => unknown }
const hidden: Entry[] = [];
let draining = false;
const refreshEntry = (e: Entry) => { e.dirty = false; return quietReload(e.run); };
async function drain() {
  if (draining) return;
  draining = true;
  await new Promise((r) => setTimeout(r, 1500)); // a tela aberta vai primeiro
  while (hidden.length) { const e = hidden.shift()!; if (e.dirty) await refreshEntry(e); }
  draining = false;
}

/** Recarrega quando os dados mudam em qualquer setor, aba do navegador ou usuário. */
export function useOnDataChanged(reload: () => unknown) {
  const active = useContext(TabActiveContext);
  const activeRef = useRef(active);
  activeRef.current = active;
  const latest = useRef(reload);
  latest.current = reload;
  const entry = useRef<Entry>();
  if (!entry.current) entry.current = { dirty: false, run: () => latest.current() };

  useEffect(() => {
    const e = entry.current!;
    const onChange = () => {
      if (activeRef.current) { void refreshEntry(e); return; }
      e.dirty = true;
      if (!hidden.includes(e)) hidden.push(e);
      void drain();
    };
    window.addEventListener(DATA_CHANGED, onChange);
    return () => { e.dirty = false; window.removeEventListener(DATA_CHANGED, onChange); };
  }, []);
  useEffect(() => { if (active && entry.current!.dirty) void refreshEntry(entry.current!); }, [active]);
}

/** Para telas que carregam dentro do próprio useEffect: ponha `version` nas dependências e use setLoading(start()). */
export function useDataVersion() {
  const [version, setVersion] = useState(0);
  const seen = useRef(0);
  useOnDataChanged(() => setVersion((v) => v + 1));
  const start = (): SetStateAction<boolean> => {
    if (seen.current === version) return true;
    seen.current = version;
    return (current: boolean) => current;
  };
  return { version, start };
}
