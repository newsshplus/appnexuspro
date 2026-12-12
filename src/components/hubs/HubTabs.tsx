import { ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs } from "@/components/ui/tabs";
import { Loader2, LayoutGrid, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ModuleCard } from "@/components/ui/module-card";
import { BreadcrumbNav } from "@/components/BreadcrumbNav";
import { PageHeader } from "@/components/design-system";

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
  const visibleTabs = useMemo(() => tabs.filter(t => !t.hidden), [tabs]);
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
      <div className="max-w-[1600px] w-full mx-auto px-3 sm:px-4 md:px-8 pt-16 md:pt-6 pb-4">
        <BreadcrumbNav items={[{ label: title }, ...(active ? [{ label: active.label }] : [])]} className="mb-3" />
        <PageHeader
          eyebrow="Área de trabalho"
          title={title}
          description={description}
          className="mb-4 border-b-0 pb-0"
        />

        <Tabs value={current} onValueChange={setTab} className="w-full">
          <div className="sticky top-0 z-20 -mx-3 sm:-mx-4 md:-mx-8 border-b border-border/60 bg-background/95 px-3 py-2 backdrop-blur-md sm:px-4 md:px-8">
            <div
              role="tablist"
              aria-label={`Módulos de ${title}`}
              className={cn(
                "flex gap-2 overflow-x-auto overscroll-x-contain pb-1 [scrollbar-width:thin] md:grid md:overflow-visible md:pb-0",
                "md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7",
              )}
            >
              {visibleTabs.map((t) => {
                const Icon = t.icon ?? LayoutGrid;
                const isActive = t.value === current;
                return (
                  <ModuleCard
                    key={t.value}
                    role="tab"
                    aria-selected={isActive}
                    aria-controls={`hub-panel-${t.value}`}
                    icon={Icon}
                    title={t.label}
                    description={t.description}
                    active={isActive}
                    onSelect={() => setTab(t.value)}
                    className="w-[176px] shrink-0 md:w-full md:min-w-0"
                  />
                );
              })}
            </div>
          </div>
        </Tabs>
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
            {tab.render()}
          </Suspense>
        </div>
      ))}
    </div>
  );
}
