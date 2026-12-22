import { ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { Loader2, ChevronDown, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { TabActiveContext } from "@/lib/data-refresh";
import { BreadcrumbNav } from "@/components/BreadcrumbNav";

export interface HubTab {
  value: string;
  label: string;
  description?: string;
  icon?: LucideIcon;
  render: () => ReactNode;
  hidden?: boolean;
}

interface HubTabsProps {
  title: string;
  description?: string;
  tabs: HubTab[];
  defaultTab?: string;
  className?: string;
}

export function HubTabs({ title, description, tabs, defaultTab, className }: HubTabsProps) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { pathname } = useLocation();
  const { canAccessPath } = useAuth();
  // Abas bloqueadas para o utilizador nem aparecem (o acesso direto pela URL também é barrado).
  const visibleTabs = useMemo(
    () => tabs.filter(t => !t.hidden && canAccessPath(`${pathname}?tab=${t.value}`)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tabs, pathname, canAccessPath],
  );
  const first = visibleTabs[0]?.value ?? "";
  const requested = searchParams.get("tab") ?? defaultTab ?? first;
  const current = visibleTabs.find(t => t.value === requested)?.value ?? first;
  const active = visibleTabs.find(t => t.value === current);
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set(current ? [current] : []));

  useEffect(() => {
    if (!current) return;
    setVisitedTabs((prev) => {
      if (prev.has(current)) return prev;
      const next = new Set(prev);
      next.add(current);
      return next;
    });
  }, [current]);

  const setTab = (value: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", value);
    setSearchParams(next, { replace: true });
  };

  return (
    <div className={cn("w-full min-h-full bg-background flex flex-col", className)}>
      <div className="max-w-[1600px] w-full mx-auto px-3 sm:px-4 md:px-8 pt-3 md:pt-6 pb-4">
        <BreadcrumbNav items={[{ label: title }, ...(active ? [{ label: active.label }] : [])]} className="mb-2" />
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="truncate text-xl font-semibold leading-tight text-foreground md:text-2xl">{title}</h1>
            {description ? <p className="hidden truncate text-xs text-muted-foreground sm:block">{description}</p> : null}
          </div>
          <label className="sr-only" htmlFor="hub-module-select">Seleccionar módulo de {title}</label>
          <div className="relative w-full max-w-xs">
            <select
              id="hub-module-select"
              value={current}
              onChange={(event) => setTab(event.target.value)}
              aria-label={`Seleccionar módulo de ${title}`}
              className="h-9 w-full appearance-none rounded-lg border border-border bg-card px-3 pr-9 text-sm font-medium text-foreground shadow-sm outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              {visibleTabs.map((tab) => (
                <option key={tab.value} value={tab.value}>{tab.label}</option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          </div>
        </div>
      </div>

      {visibleTabs.filter((tab) => visitedTabs.has(tab.value)).map((tab) => (
        <div
          key={tab.value}
          id={`hub-panel-${tab.value}`}
          role="tabpanel"
          aria-label={tab.label}
          className={cn("animate-in fade-in-50 duration-200 flex-1", tab.value !== active?.value && "hidden")}
        >
          <Suspense fallback={
            <div className="flex items-center justify-center py-24" role="status" aria-live="polite">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
              <span className="sr-only">A carregar módulo</span>
            </div>
          }>
            <TabActiveContext.Provider value={tab.value === active?.value}>{tab.render()}</TabActiveContext.Provider>
          </Suspense>
        </div>
      ))}
    </div>
  );
}
