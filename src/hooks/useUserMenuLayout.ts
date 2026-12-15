import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { clearMenuPreferenceCache, readMenuPreferenceCache, writeMenuPreferenceCache } from "@/lib/menuPreferenceCache";
import { isMissingSchemaError } from "@/lib/supabaseErrors";
import { toast } from "sonner";

export interface MenuGroupDefinition {
  key: string;
  items: Array<{ path: string }>;
}

export interface UserMenuLayout {
  groupOrder: string[];
  itemOrder: Record<string, string[]>;
  parentMap: Record<string, string | null>;
  openGroups: Record<string, boolean>;
  collapsed: boolean;
}

const createDefaultLayout = (groups: MenuGroupDefinition[]): UserMenuLayout => ({
  groupOrder: groups.map((group) => group.key),
  itemOrder: Object.fromEntries(groups.map((group) => [group.key, group.items.map((item) => item.path)])),
  parentMap: {},
  openGroups: {},
  collapsed: false,
});

const normalizeLayout = (value: unknown, groups: MenuGroupDefinition[]): UserMenuLayout => {
  const defaults = createDefaultLayout(groups);
  if (!value || typeof value !== "object") return defaults;
  const stored = value as Partial<UserMenuLayout>;
  const validGroupKeys = new Set(defaults.groupOrder);
  const groupOrder = [
    ...(Array.isArray(stored.groupOrder) ? stored.groupOrder.filter((key): key is string => typeof key === "string" && validGroupKeys.has(key)) : []),
    ...defaults.groupOrder,
  ].filter((key, index, all) => all.indexOf(key) === index);

  const itemOrder: Record<string, string[]> = {};
  groups.forEach((group) => {
    const validPaths = new Set(group.items.map((item) => item.path));
    const saved = stored.itemOrder?.[group.key];
    itemOrder[group.key] = [
      ...(Array.isArray(saved) ? saved.filter((path): path is string => typeof path === "string" && validPaths.has(path)) : []),
      ...group.items.map((item) => item.path),
    ].filter((path, index, all) => all.indexOf(path) === index);
  });

  const parentMap: Record<string, string | null> = {};
  const allPaths = new Set(groups.flatMap((group) => group.items.map((item) => item.path)));
  if (stored.parentMap && typeof stored.parentMap === "object") {
    Object.entries(stored.parentMap).forEach(([path, parent]) => {
      if (allPaths.has(path) && (parent === null || (typeof parent === "string" && allPaths.has(parent) && parent !== path))) parentMap[path] = parent;
    });
  }
  Object.keys(parentMap).forEach((path) => {
    const seen = new Set([path]);
    let parent = parentMap[path];
    while (parent) {
      if (seen.has(parent)) { delete parentMap[path]; break; }
      seen.add(parent);
      parent = parentMap[parent] ?? null;
    }
  });

  const openGroups: Record<string, boolean> = {};
  groups.forEach((group) => {
    if (typeof stored.openGroups?.[group.key] === "boolean") openGroups[group.key] = stored.openGroups[group.key];
  });

  return {
    groupOrder,
    itemOrder,
    parentMap,
    openGroups,
    collapsed: typeof stored.collapsed === "boolean" ? stored.collapsed : defaults.collapsed,
  };
};

export function useUserMenuLayout<T extends MenuGroupDefinition>(userId: string | undefined, groups: T[]) {
  const [layout, setLayout] = useState<UserMenuLayout>(() => createDefaultLayout(groups));
  const [loading, setLoading] = useState(Boolean(userId));
  const [saving, setSaving] = useState(false);

  const defaults = useMemo(() => createDefaultLayout(groups), [groups]);

  useEffect(() => {
    let active = true;
    if (!userId) {
      setLayout(defaults);
      setLoading(false);
      return;
    }
    setLoading(true);
    void (async () => {
      const { data, error } = await (supabase as any)
        .from("user_menu_preferences")
        .select("preferences")
        .eq("user_id", userId)
        .maybeSingle();
      if (!active) return;
      const cached = readMenuPreferenceCache(userId);
      if (error) {
        if (!isMissingSchemaError(error, "user_menu_preferences")) {
          console.error("[menu] Não foi possível carregar a organização pessoal:", error);
        }
        setLayout(normalizeLayout(cached, groups));
      } else {
        setLayout(normalizeLayout(data?.preferences ?? cached, groups));
        if (data?.preferences) writeMenuPreferenceCache(userId, data.preferences);
      }
      setLoading(false);
    })();
    return () => { active = false; };
  }, [userId, defaults, groups]);

  const persist = useCallback(async (next: UserMenuLayout) => {
    setLayout(next);
    window.dispatchEvent(new CustomEvent("nexus-menu-layout-updated", { detail: { userId, layout: next } }));
    if (!userId) return true;
    const cached = writeMenuPreferenceCache(userId, next);
    setSaving(true);
    const { error } = await (supabase as any)
      .from("user_menu_preferences")
      .upsert({
        user_id: userId,
        preferences: next,
        updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
    setSaving(false);
    if (error) {
      if (cached && isMissingSchemaError(error, "user_menu_preferences")) {
        console.warn("[menu] Tabela remota ainda não instalada; organização pessoal guardada neste navegador.");
        return true;
      }
      console.error("[menu] Não foi possível guardar a organização pessoal:", error);
      toast.error(cached ? "Organização guardada neste navegador, mas não sincronizada." : "Não foi possível guardar a organização do menu.", {
        description: String((error as { message?: unknown })?.message || "Tente novamente."),
      });
      return false;
    }
    writeMenuPreferenceCache(userId, next);
    return true;
  }, [userId]);

  const reorderGroups = useCallback((source: string, target: string) => {
    if (source === target) return;
    const nextOrder = [...layout.groupOrder];
    const from = nextOrder.indexOf(source);
    const to = nextOrder.indexOf(target);
    if (from < 0 || to < 0) return;
    nextOrder.splice(from, 1);
    nextOrder.splice(to, 0, source);
    void persist({ ...layout, groupOrder: nextOrder });
  }, [layout, persist]);

  const reorderItems = useCallback((groupKey: string, source: string, target: string) => {
    if (source === target) return;
    const nextItems = [...(layout.itemOrder[groupKey] || [])];
    const from = nextItems.indexOf(source);
    const to = nextItems.indexOf(target);
    if (from < 0 || to < 0) return;
    nextItems.splice(from, 1);
    nextItems.splice(to, 0, source);
    void persist({ ...layout, itemOrder: { ...layout.itemOrder, [groupKey]: nextItems } });
  }, [layout, persist]);

  const moveItemToGroup = useCallback((sourceGroupKey: string, targetGroupKey: string, path: string, beforePath?: string) => {
    if (sourceGroupKey === targetGroupKey) {
      if (beforePath) reorderItems(sourceGroupKey, path, beforePath);
      return;
    }
    const allItems = new Map(groups.flatMap((group) => group.items.map((item) => [item.path, item] as const)));
    const targetGroup = groups.find((group) => group.key === targetGroupKey);
    if (!allItems.has(path) || !targetGroup) return;
    const sourceOrder = [...(layout.itemOrder[sourceGroupKey] || [])];
    const targetOrder = [...(layout.itemOrder[targetGroupKey] || targetGroup.items.map((item) => item.path))];
    if (!sourceOrder.includes(path) || targetOrder.includes(path)) return;
    sourceOrder.splice(sourceOrder.indexOf(path), 1);
    const insertionIndex = beforePath ? targetOrder.indexOf(beforePath) : -1;
    targetOrder.splice(insertionIndex >= 0 ? insertionIndex : targetOrder.length, 0, path);
    void persist({ ...layout, itemOrder: { ...layout.itemOrder, [sourceGroupKey]: sourceOrder, [targetGroupKey]: targetOrder } });
  }, [groups, layout, persist, reorderItems]);

  const moveItemInto = useCallback((path: string, parentPath: string | null) => {
    const allPaths = new Set(groups.flatMap((group) => group.items.map((item) => item.path)));
    if (!allPaths.has(path) || (parentPath !== null && (!allPaths.has(parentPath) || parentPath === path))) return;
    let ancestor = parentPath;
    while (ancestor) {
      if (ancestor === path) return;
      ancestor = layout.parentMap[ancestor] ?? null;
    }
    const parentMap = { ...layout.parentMap, [path]: parentPath };
    void persist({ ...layout, parentMap });
  }, [groups, layout, persist]);

  const toggleGroup = useCallback((groupKey: string, defaultOpen = false) => {
    void persist({
      ...layout,
      openGroups: { ...layout.openGroups, [groupKey]: !(layout.openGroups[groupKey] ?? defaultOpen) },
    });
  }, [layout, persist]);

  const setCollapsed = useCallback((collapsed: boolean) => {
    void persist({ ...layout, collapsed });
  }, [layout, persist]);

  const restore = useCallback(async () => {
    if (!userId) { setLayout(defaults); return true; }
    clearMenuPreferenceCache(userId);
    setSaving(true);
    const { error } = await (supabase as any)
      .from("user_menu_preferences")
      .delete()
      .eq("user_id", userId);
    setSaving(false);
    if (error && !isMissingSchemaError(error, "user_menu_preferences")) {
      console.error("[menu] Não foi possível restaurar o menu:", error);
      return false;
    }
    setLayout(defaults);
    window.dispatchEvent(new CustomEvent("nexus-menu-layout-updated", { detail: { userId, layout: defaults } }));
    return true;
  }, [defaults, userId]);

  useEffect(() => {
    const syncLayout = (event: Event) => {
      const detail = (event as CustomEvent<{ userId: string; layout: UserMenuLayout }>).detail;
      if (detail?.userId === userId) setLayout(detail.layout);
    };
    window.addEventListener("nexus-menu-layout-updated", syncLayout);
    return () => window.removeEventListener("nexus-menu-layout-updated", syncLayout);
  }, [userId]);

  const orderedItems = useCallback((groupKey: string) => {
    const allItems = new Map(groups.flatMap((group) => group.items.map((item) => [item.path, item] as const)));
    const paths = layout.itemOrder[groupKey] || groups.find((group) => group.key === groupKey)?.items.map((item) => item.path) || [];
    return paths.map((path) => allItems.get(path)).filter((item): item is T["items"][number] => Boolean(item));
  }, [groups, layout.itemOrder]);

  const orderedGroups = useMemo(() => {
    const byKey = new Map(groups.map((group) => [group.key, group]));
    return layout.groupOrder.map((key) => byKey.get(key)).filter((group): group is T => Boolean(group));
  }, [groups, layout.groupOrder]);

  return { layout, loading, saving, orderedGroups, orderedItems, reorderGroups, reorderItems, moveItemToGroup, moveItemInto, toggleGroup, setCollapsed, restore };
}
