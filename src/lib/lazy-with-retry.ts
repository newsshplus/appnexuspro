import { lazy, ComponentType } from "react";

const RELOAD_STATE_KEY = "nexus:chunk-reload-state:v2";
const RECOVERY_WINDOW_MS = 2 * 60_000;
// Um único reload automático evita ciclos de recarga quando o deploy está inconsistente.
const MAX_RECOVERY_RELOADS = 1;
const MODULE_LOAD_TIMEOUT_MS = 20_000;

type ReloadState = {
  count: number;
  ts: number;
  path: string;
};

function getReloadState(): ReloadState | null {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_STATE_KEY);
    if (!raw) return null;
    return JSON.parse(raw) as ReloadState;
  } catch {
    return null;
  }
}

export function isChunkLoadError(err: unknown) {
  const message = String((err as { message?: unknown })?.message || err || "");
  const name = String((err as { name?: unknown })?.name || "");

  return (
    name.includes("ChunkLoadError") ||
    message.includes("ChunkLoadError") ||
    message.includes("Failed to fetch dynamically imported module") ||
    message.includes("Importing a module script failed") ||
    message.includes("error loading dynamically imported module") ||
    message.includes("Loading chunk") ||
    message.includes("Module script load failed") ||
    message.includes("dynamically imported module") ||
    message.includes("Failed to load module script") ||
    message.includes("Expected a JavaScript module script") ||
    message.includes('MIME type of "text/html"')
  );
}

function isAssetScriptTarget(target: unknown) {
  const element = target as { src?: string; href?: string } | null;
  const url = String(element?.src || element?.href || "");
  return url.includes("/assets/") && url.endsWith(".js");
}

export function recoverFromChunkError() {
  const now = Date.now();
  const currentUrl = new URL(window.location.href);
  currentUrl.searchParams.delete("__chunk_reload");
  currentUrl.searchParams.delete("__chunk_recovery");
  const currentPath = `${currentUrl.pathname}${currentUrl.search}${currentUrl.hash}`;
  const state = getReloadState();
  const recentSameRoute =
    state && state.path === currentPath && now - state.ts < RECOVERY_WINDOW_MS;

  if (recentSameRoute && state.count >= MAX_RECOVERY_RELOADS) {
    return false;
  }

  window.sessionStorage.setItem(
    RELOAD_STATE_KEY,
    JSON.stringify({
      count: recentSameRoute ? state.count + 1 : 1,
      ts: now,
      path: currentPath,
    }),
  );

  const url = new URL(window.location.href);
  url.searchParams.set("__chunk_reload", String(now));
  window.location.replace(url.toString());
  return true;
}

function cleanupChunkReloadParam() {
  const url = new URL(window.location.href);
  window.sessionStorage.removeItem(RELOAD_STATE_KEY);

  if (!url.searchParams.has("__chunk_reload") && !url.searchParams.has("__chunk_recovery")) return;

  url.searchParams.delete("__chunk_reload");
  url.searchParams.delete("__chunk_recovery");
  window.history.replaceState(window.history.state, document.title, `${url.pathname}${url.search}${url.hash}`);
}

/**
 * React.lazy com recuperação limitada e timeout.
 * Um chunk antigo pode justificar um único reload; falhas persistentes são
 * encaminhadas ao ErrorBoundary em vez de manter uma Promise pendente.
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    try {
      const mod = await Promise.race([
        factory(),
        new Promise<{ default: T }>((_, reject) => {
          timeoutId = setTimeout(
            () => reject(new Error("O módulo demorou mais de 20 segundos para carregar.")),
            MODULE_LOAD_TIMEOUT_MS,
          );
        }),
      ]);
      cleanupChunkReloadParam();
      return mod;
    } catch (err: unknown) {
      if (isChunkLoadError(err)) {
        // Se a navegação não acontecer, o ErrorBoundary apresenta uma saída recuperável.
        recoverFromChunkError();
      }
      throw err;
    } finally {
      if (timeoutId !== undefined) clearTimeout(timeoutId);
    }
  });
}

export function setupChunkErrorRecovery() {
  window.addEventListener("vite:preloadError", ((event: Event) => {
    const preloadEvent = event as Event & { payload?: unknown };
    if (
      (isChunkLoadError(preloadEvent.payload) || isAssetScriptTarget(preloadEvent.payload)) &&
      recoverFromChunkError()
    ) {
      event.preventDefault();
    }
  }) as EventListener);

  window.addEventListener("unhandledrejection", (event) => {
    if (isChunkLoadError(event.reason) && recoverFromChunkError()) {
      event.preventDefault();
    }
  });

  window.addEventListener("error", (event) => {
    if (isChunkLoadError(event.error || event.message) || isAssetScriptTarget(event.target)) {
      if (recoverFromChunkError()) {
        event.preventDefault();
      }
    }
  }, true);
}
