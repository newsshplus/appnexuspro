import { ReactNode, Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Tabs } from "@/components/ui/tabs";
import { Loader2, LayoutGrid, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { ModuleCard } from "@/components/ui/module-card";
import { BreadcrumbNav } from "@/components/BreadcrumbNav";
import AppSidebar from "@/components/AppSidebar";

export interface HubTab {
  value: string;
  label: string;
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
    <div className={cn("flex min-h-screen bg-background", className)}>
      <AppSidebar />
      <div className="flex-1 overflow-auto">
        <div className="max-w-[1600px] mx-auto px-3 sm:px-4 md:px-8 pt-16 md:pt-6 pb-4">
        <div className="mb-3 sm:mb-4">
          <BreadcrumbNav items={[{ label: title }, ...(active ? [{ label: active.label }] : [])]} className="mb-2" />
          <h1 className="text-xl sm:text-2xl md:text-3xl font-semibold tracking-tight text-foreground">{title}</h1>
          {description && (
            <p className="text-xs sm:text-sm text-muted-foreground mt-1 line-clamp-2">{description}</p>
          )}
        </div>

        <Tabs value={current} onValueChange={setTab} className="w-full">
          <div className="sticky top-0 md:top-0 z-20 -mx-3 sm:-mx-4 md:-mx-8 px-3 sm:px-4 md:px-8 py-2 bg-background/90 backdrop-blur-md border-b border-border/60">
            <div
              role="tablist"
              className={cn(
                "grid gap-2 sm:gap-2.5",
                "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6",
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
                    icon={Icon}
                    title={t.label}
                    active={isActive}
                    onSelect={() => setTab(t.value)}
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
          className={cn("animate-in fade-in-50 duration-200", tab.value !== active?.value && "hidden")}
        >
          <Suspense fallback={
            <div className="flex items-center justify-center py-24">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          }>
            {tab.render()}
          </Suspense>
        </div>
      ))}
      </div>
    </div>
  );
}
