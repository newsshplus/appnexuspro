const keyFor = (userId: string) => `nexuspro:user-menu-layout:${userId}`;

export function readMenuPreferenceCache(userId: string): unknown | null {
  try {
    const raw = window.localStorage.getItem(keyFor(userId));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeMenuPreferenceCache(userId: string, preferences: unknown): boolean {
  try {
    window.localStorage.setItem(keyFor(userId), JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function clearMenuPreferenceCache(userId: string): void {
  try {
    window.localStorage.removeItem(keyFor(userId));
  } catch {
    // A restauração remota ainda pode ser concluída quando o armazenamento local está bloqueado.
  }
}
