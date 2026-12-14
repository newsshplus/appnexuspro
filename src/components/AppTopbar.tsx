import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Command as CommandIcon, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useAuth } from "@/hooks/useAuth";
import { isMenuPathAllowed } from "@/lib/menu-access";
import { navGroups } from "@/components/AppSidebar";

function matchesRoute(path: string, pathname: string, search: string) {
  const [targetPath, targetQuery = ""] = path.split("?");
  if (targetPath === "/") return pathname === "/" || pathname === "/war-room";
  if (targetPath !== pathname) return false;

  const currentParams = new URLSearchParams(search);
  return [...new URLSearchParams(targetQuery)].every(
    ([key, value]) => currentParams.get(key) === value,
  );
}

export default function AppTopbar() {
  const location = useLocation();
  const navigate = useNavigate();
  const { isAdmin, menuPermissions, canUpload } = useAuth();
  const [searchOpen, setSearchOpen] = useState(false);

  const availableGroups = useMemo(
    () =>
      navGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) =>
              (!item.adminOnly || isAdmin) &&
              (isAdmin || isMenuPathAllowed(item.path, menuPermissions, canUpload)),
          ),
        }))
        .filter((group) => group.items.length > 0),
    [isAdmin, menuPermissions, canUpload],
  );

  const currentItem = useMemo(() => {
    const matches = navGroups.flatMap((group) =>
      group.items
        .filter((item) => matchesRoute(item.path, location.pathname, location.search))
        .map((item) => ({ group, item, specificity: item.path.length })),
    );
    matches.sort((a, b) => b.specificity - a.specificity);
    return matches[0] ?? null;
  }, [location.pathname, location.search]);

  useEffect(() => {
    const handleShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setSearchOpen(true);
      }
    };

    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, []);

  const openRoute = (path: string) => {
    navigate(path);
    setSearchOpen(false);
  };

  return (
    <>
      <header className="sticky top-0 z-20 hidden min-h-14 items-center justify-between gap-3 border-b border-border/70 bg-background/90 px-4 py-2 backdrop-blur-xl md:flex sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-2 text-xs">
          <span className="shrink-0 font-semibold tracking-[0.14em] text-primary">NEXUS</span>
          <span className="text-muted-foreground/50">/</span>
          <span className="truncate text-muted-foreground">
            {currentItem?.group.label ?? "Workspace"}
          </span>
          {currentItem && (
            <>
              <span className="text-muted-foreground/50">/</span>
              <span className="truncate font-medium text-foreground">{currentItem.item.label}</span>
            </>
          )}
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSearchOpen(true)}
          aria-label="Pesquisar módulos"
          className="h-9 shrink-0 gap-2 border-border/80 bg-card/70 px-3 text-muted-foreground hover:text-foreground"
        >
          <Search className="h-4 w-4" />
          <span className="hidden sm:inline">Pesquisar módulo</span>
          <span className="sm:hidden">Pesquisar</span>
          <kbd className="ml-1 hidden items-center gap-0.5 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-flex">
            <CommandIcon className="h-3 w-3" /> K
          </kbd>
        </Button>
      </header>

      <CommandDialog open={searchOpen} onOpenChange={setSearchOpen}>
        <CommandInput placeholder="Pesquisar módulos e áreas..." />
        <CommandList>
          <CommandEmpty>Nenhum módulo encontrado.</CommandEmpty>
          {availableGroups.map((group) => (
            <CommandGroup key={group.key} heading={group.label}>
              {group.items.map((item) => (
                <CommandItem
                  key={item.path}
                  value={group.label + " " + item.label + " " + item.path}
                  onSelect={() => openRoute(item.path)}
                  className="gap-3"
                >
                  <item.icon className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <span>{item.label}</span>
                  <span className="ml-auto truncate text-xs text-muted-foreground/60">
                    {group.label}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          ))}
        </CommandList>
      </CommandDialog>
    </>
  );
}
