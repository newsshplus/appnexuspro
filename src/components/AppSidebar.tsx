import { useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { motion, AnimatePresence } from "framer-motion";
import {
  LayoutDashboard, FileBarChart, Receipt, Truck,
  Users, Settings, ChevronLeft, ChevronRight, ChevronDown, Zap, Brain,
  LogOut, UserCog, Menu, Target, Banknote, KeyRound, ShoppingBag, Euro,
  ExternalLink, Shield, PenTool, Palette, Mic, Video, Film,
  BarChart3, Package, Sparkles, Activity, Settings2, type LucideIcon,
  Link, Globe, FileText, Home, Star, Heart, Bell, Mail,
  Calendar, Clock, Search, Camera, Image, Music, Map,
  Phone, MessageSquare, Send, Download, Upload, Bookmark,
  Award, Gift, Coffee, Briefcase, Database, Server,
  Monitor, Smartphone, Wifi, Lock, Unlock, Eye,
  TrendingUp, DollarSign, CreditCard, ShoppingCart,
  Layers, Grid, List, Filter, Sliders, Terminal,
  Code, Bug, Rocket, Flame, Landmark,
  Sun, Moon, ShieldCheck, GripVertical, RotateCcw, ChevronUp, ChevronDown as ChevronDownIcon
} from "lucide-react";

const iconMap: Record<string, LucideIcon> = {
  "external-link": ExternalLink, "link": Link, "globe": Globe, "file-text": FileText,
  "home": Home, "star": Star, "heart": Heart, "bell": Bell, "mail": Mail,
  "calendar": Calendar, "clock": Clock, "search": Search, "camera": Camera,
  "image": Image, "music": Music, "map": Map, "phone": Phone,
  "message-square": MessageSquare, "send": Send, "download": Download, "upload": Upload,
  "bookmark": Bookmark, "award": Award, "gift": Gift, "coffee": Coffee,
  "briefcase": Briefcase, "database": Database, "server": Server, "monitor": Monitor,
  "smartphone": Smartphone, "wifi": Wifi, "lock": Lock, "unlock": Unlock, "eye": Eye,
  "trending-up": TrendingUp, "dollar-sign": DollarSign, "credit-card": CreditCard,
  "shopping-cart": ShoppingCart, "shopping-bag": ShoppingBag, "layers": Layers,
  "grid": Grid, "list": List, "filter": Filter, "sliders": Sliders,
  "terminal": Terminal, "code": Code, "bug": Bug, "rocket": Rocket, "flame": Flame,
  "zap": Zap, "settings": Settings, "users": Users, "user-cog": UserCog,
  "bar-chart": BarChart3, "target": Target, "shield": Shield, "truck": Truck,
  "receipt": Receipt, "package": Package, "pen-tool": PenTool, "palette": Palette,
  "mic": Mic, "video": Video, "film": Film, "sparkles": Sparkles,
  "layout-dashboard": LayoutDashboard, "brain": Brain, "landmark": Landmark
};

const getIconComponent = (iconName: string | null): LucideIcon => {
  if (!iconName) return ExternalLink;
  return iconMap[iconName] || ExternalLink;
};

import { useAuth } from "@/hooks/useAuth";
import { isMenuPathAllowed } from "@/lib/menu-access";
import { useTheme } from "@/hooks/useTheme";

import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import ChangePasswordDialog from "@/components/ChangePasswordDialog";
import { useUserMenuLayout } from "@/hooks/useUserMenuLayout";
import { toast } from "sonner";

type MenuTreeProps = {
  items: NavItem[];
  parentMap: Record<string, string | null>;
  customizing: boolean;
  onMoveInto: (path: string, parentPath: string | null) => void;
  isActive: (path: string) => boolean;
  onNavigate: (path: string) => void;
  compact?: boolean;
};

const MenuTree = ({ items, parentMap, customizing, onMoveInto, isActive, onNavigate, compact = false }: MenuTreeProps) => {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const renderLevel = (parentPath: string | null, depth: number): JSX.Element[] =>
    items.filter(item => (parentMap[item.path] ?? null) === parentPath).map(item => {
      const Icon = item.icon;
      const children = items.some(candidate => parentMap[candidate.path] === item.path);
      const isOpen = expanded[item.path] ?? false;
      return (
        <div key={item.path} className="min-w-0">
          <div className="flex items-center gap-1" style={{ paddingLeft: Math.min(depth, 5) * 12 }}>
            <button onClick={() => children ? setExpanded(prev => ({ ...prev, [item.path]: !isOpen })) : onNavigate(item.path)}
              className={cn("min-w-0 flex-1 flex items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-colors",
                isActive(item.path) ? "bg-primary/10 text-primary font-semibold" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground")}>
              <Icon className={compact ? "h-3.5 w-3.5 shrink-0" : "h-4 w-4 shrink-0"} />
              <span className="truncate">{item.label}</span>
              {children && <ChevronDown className={cn("ml-auto h-3.5 w-3.5 transition-transform", isOpen && "rotate-180")} />}
            </button>
            {customizing && <select aria-label={`Menu pai de ${item.label}`} className="h-7 max-w-[112px] rounded border border-border bg-background text-[10px]"
              value={parentMap[item.path] ?? ""} onChange={event => onMoveInto(item.path, event.target.value || null)}>
              <option value="">Nível principal</option>
              {items.filter(candidate => candidate.path !== item.path).map(candidate => <option key={candidate.path} value={candidate.path}>{candidate.label}</option>)}
            </select>}
          </div>
          {children && isOpen && <div className="space-y-0.5">{renderLevel(item.path, depth + 1)}</div>}
        </div>
      );
    });
  return <div className="space-y-0.5">{renderLevel(null, 0)}</div>;
};

const AI_TOKENS_CACHE_MS = 5 * 60 * 1000;
const getAiTokenCacheKey = (userId: string) => `ai_tokens_sidebar_${userId}`;

interface CustomLink {
  id: string;
  label: string;
  url: string;
  icon: string;
  sort_order: number;
}

interface NavItem {
  icon: LucideIcon;
  label: string;
  path: string;
  adminOnly?: boolean;
}

interface NavGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  items: NavItem[];
}

export const navGroups: NavGroup[] = [
  {
    key: "visao-geral",
    label: "Visão Geral",
    icon: LayoutDashboard,
    items: [{ icon: LayoutDashboard, label: "Dashboard Executivo", path: "/" }],
  },
  {
    key: "vendas",
    label: "Vendas",
    icon: BarChart3,
    items: [
      { icon: Users, label: "CRM Comercial", path: "/crm" },
      { icon: BarChart3, label: "Relatórios de Vendas", path: "/vendas?tab=relatorios" },
      { icon: Target, label: "Metas", path: "/vendas?tab=metas" },
      { icon: CreditCard, label: "Relatório de Pagamento", path: "/vendas?tab=pagamento" },
    ],
  },
  {
    key: "inteligencia-comercial",
    label: "Inteligência Comercial",
    icon: Sparkles,
    items: [
      { icon: TrendingUp, label: "Inteligência de Vendas", path: "/vendas?tab=inteligencia" },
      { icon: Brain, label: "Nexus Intelligence", path: "/nexus-intelligence" },
      { icon: Award, label: "Centro de Oportunidades", path: "/opportunities" },
    ],
  },
  {
    key: "produtos-estoque",
    label: "Produtos e Estoque",
    icon: Package,
    items: [
      { icon: Package, label: "Catálogo & Estoque", path: "/operacoes?tab=catalogo" },
      { icon: Search, label: "Auditoria SEO / Catálogo IA", path: "/catalog-ai" },
    ],
  },
  {
    key: "compras-china",
    label: "Compras China",
    icon: ShoppingBag,
    items: [
      { icon: ShoppingBag, label: "Compras China", path: "/operacoes?tab=compras-china" },
      { icon: Truck, label: "Transportadoras", path: "/operacoes?tab=transportadoras" },
    ],
  },
  {
    key: "pdv",
    label: "PDV",
    icon: Receipt,
    items: [
      { icon: ShoppingCart, label: "PDV Assistido", path: "/operacoes?tab=catalogo&sub=pdv" },
      { icon: FileText, label: "Propostas PDV", path: "/vendas?tab=propostas" },
      { icon: ShieldCheck, label: "Aprovações de Desconto", path: "/vendas?tab=aprovacoes", adminOnly: true },
    ],
  },
  {
    key: "carrinhos",
    label: "Carrinhos Abandonados",
    icon: ShoppingCart,
    items: [{ icon: ShoppingCart, label: "Carrinhos Abandonados", path: "/vendas?tab=carrinhos" }],
  },
  {
    key: "importacao",
    label: "Importação de Dados",
    icon: Upload,
    items: [{ icon: Upload, label: "Importação Inteligente", path: "/operacoes?tab=importar" }],
  },
  {
    key: "relatorios",
    label: "Relatórios",
    icon: FileBarChart,
    items: [
      { icon: TrendingUp, label: "Relatórios Avançados (E-commerce)", path: "/operacoes?tab=ecommerce&sub=auditoria" },
      { icon: Activity, label: "Saúde E-commerce", path: "/operacoes?tab=ecommerce&sub=visao" },
      { icon: BarChart3, label: "Google Analytics 4", path: "/ga4", adminOnly: true },
    ],
  },
  {
    key: "administracao",
    label: "Administração",
    icon: Shield,
    items: [
      { icon: Receipt, label: "Fiscal", path: "/fiscal" },
      { icon: Brain, label: "Ferramentas IA", path: "/ia" },
      { icon: MessageSquare, label: "WhatsApp", path: "/whatsapp-inbox" },
      { icon: BarChart3, label: "Métricas do WhatsApp", path: "/whatsapp-metrics" },
      { icon: BarChart3, label: "AI Insights / Auditoria", path: "/ai-insights" },
      { icon: Settings2, label: "Configurações", path: "/admin?tab=configuracoes" },
      { icon: Phone, label: "Telefonia SIP", path: "/telefonia", adminOnly: true },
      { icon: Shield, label: "Painel Admin", path: "/admin", adminOnly: true },
    ],
  },
];

export const allNavItems = navGroups.flatMap(g => g.items);

const useNavHelpers = () => {
  const location = useLocation();
  const { isAdmin, menuPermissions, canUpload } = useAuth();
  const [customLinks, setCustomLinks] = useState<CustomLink[]>([]);

  useEffect(() => {
    const load = async () => {
      try {
        const { data, error } = await (supabase as any).from("custom_links").select("*").order("sort_order");
        if (error) throw error;
        setCustomLinks(data || []);
      } catch (err) {
        console.error("Error loading custom links:", err);
      }
    };
    load();
  }, []);

  const isAllowed = (path: string) => {
    if (isAdmin) return true;
    return isMenuPathAllowed(path, menuPermissions, canUpload);
  };

  const isActive = (path: string) => {
    if (path.includes("?")) {
      const [pp, qs] = path.split("?");
      if (location.pathname !== pp) return false;
      const have = new URLSearchParams(location.search);
      return [...new URLSearchParams(qs)].every(([k, v]) => have.get(k) === v);
    }
    if (path === "/") return location.pathname === "/" || location.pathname === "/war-room";
    if (path === "/relatorios") return location.pathname === "/relatorios";
    if (path === "/metas") return location.pathname === "/metas";
    if (path === "/fiscal") return ["/fiscal", "/repositorio", "/ncm-auditor", "/simulador", "/classificador"].includes(location.pathname);
    if (path === "/whatsapp-inbox") return ["/whatsapp", "/whatsapp-inbox"].includes(location.pathname);
    return location.pathname.startsWith(path);
  };

  const isGroupActive = (group: NavGroup) => group.items.some(i => isActive(i.path));

  return { isAllowed, isActive, isGroupActive, isAdmin, location, customLinks };
};

const MobileHeader = () => {
  const [open, setOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState("");
  const [customizing, setCustomizing] = useState(false);
  const { isActive, isAllowed, isGroupActive, isAdmin, location, customLinks } = useNavHelpers();
  const { signOut, user } = useAuth();
  const { layout, orderedGroups, orderedItems, reorderGroups, reorderItems, moveItemToGroup, moveItemInto, toggleGroup: saveGroupToggle, restore, saving } = useUserMenuLayout(user?.id, navGroups);
  const { theme, toggleTheme } = useTheme();

  const navigate = useNavigate();
  const go = (path: string) => { navigate(path); setOpen(false); setMenuSearch(""); };
  const toggleGroup = (key: string) => { const group = navGroups.find(item => item.key === key); saveGroupToggle(key, group ? isGroupActive(group) : false); };
  const moveGroup = (key: string, direction: -1 | 1) => { const index = orderedGroups.findIndex(group => group.key === key); const target = orderedGroups[index + direction]; if (target) reorderGroups(key, target.key); };
  const moveItem = (groupKey: string, path: string, direction: -1 | 1) => { const group = navGroups.find(item => item.key === groupKey); if (!group) return; const order = layout.itemOrder[groupKey] || group.items.map(item => item.path); const index = order.indexOf(path); if (order[index + direction]) reorderItems(groupKey, path, order[index + direction]); };
  const restoreMenu = async () => { const ok = await restore(); if (ok) { setCustomizing(false); toast.success("Menu restaurado para a organização original."); } else toast.error("Não foi possível restaurar o menu. Tente novamente."); };

  return (
    <div className="md:hidden fixed top-0 left-0 right-0 z-50 h-16 bg-background/95 backdrop-blur-md border-b border-border flex items-center px-4 gap-3 shadow-sm">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button variant="ghost" size="icon" className="shrink-0 rounded-lg hover:bg-accent transition-all duration-300">
            <Menu className="w-5 h-5" />
          </Button>
        </SheetTrigger>
        <SheetContent side="left" className="w-[280px] p-0 rounded-r-2xl border-r shadow-2xl">
          <div className="flex items-center gap-3 px-6 h-16 border-b border-border">
            <div className="w-9 h-9 rounded-xl bg-primary shadow-sm flex items-center justify-center">
              <Zap className="w-5 h-5 text-primary-foreground" />
            </div>
            <span className="font-sans font-bold text-lg text-foreground tracking-tight">NEXUS</span>
          </div>

          <div className="border-b border-border px-3 py-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <input
                type="search"
                value={menuSearch}
                onChange={(event) => setMenuSearch(event.target.value)}
                placeholder="Pesquisar módulos..."
                aria-label="Pesquisar módulos no menu"
                className="h-10 w-full rounded-lg border border-border bg-background pl-9 pr-3 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20"
              />
            </div>
          </div>

          <div className="flex gap-2 border-b border-border px-3 py-2"><Button size="sm" variant={customizing ? "default" : "outline"} className="flex-1" onClick={() => setCustomizing(value => !value)}>{customizing ? "Concluir" : "Personalizar menu"}</Button>{customizing && <Button size="sm" variant="outline" onClick={() => void restoreMenu()} disabled={saving}><RotateCcw className="mr-1 h-4 w-4" /> Restaurar</Button>}</div>
          <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto">
            {orderedGroups.map(group => {
              const query = menuSearch.trim().toLocaleLowerCase();
              const visibleItems = orderedItems(group.key).filter(i => isAllowed(i.path) && (!i.adminOnly || isAdmin) && (!query || i.label.toLocaleLowerCase().includes(query) || group.label.toLocaleLowerCase().includes(query))).sort((a, b) => (layout.itemOrder[group.key] || group.items.map(item => item.path)).indexOf(a.path) - (layout.itemOrder[group.key] || group.items.map(item => item.path)).indexOf(b.path));
              if (visibleItems.length === 0) return null;
              const isSingle = visibleItems.length === 1;
              const isOpen = query.length > 0 || (layout.openGroups[group.key] ?? isGroupActive(group));
              const GroupIcon = group.icon;

              if (isSingle) {
                const item = visibleItems[0];
                const Icon = item.icon;
                return (
                  <div key={group.key} draggable={customizing} onDragStart={event => { if (customizing) event.dataTransfer.setData("text/plain", `group:${group.key}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source.startsWith("group:")) reorderGroups(source.slice(6), group.key); else if (source.startsWith("item:")) { const [, sourceGroup, ...pathParts] = source.split(":"); moveItemToGroup(sourceGroup, group.key, pathParts.join(":")); } }} className="flex items-center gap-1">
                  {customizing && <><GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, -1)} aria-label="Mover grupo para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, 1)} aria-label="Mover grupo para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                  <button onClick={() => go(item.path)}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-all duration-150",
                      isActive(item.path) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    )}>
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    <span>{item.label}</span>
                  </button>
                  </div>
                );
              }

              return (
                <div key={group.key} draggable={customizing} onDragStart={event => { if (customizing) event.dataTransfer.setData("text/plain", `group:${group.key}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source.startsWith("group:")) reorderGroups(source.slice(6), group.key); else if (source.startsWith("item:")) { const [, sourceGroup, ...pathParts] = source.split(":"); moveItemToGroup(sourceGroup, group.key, pathParts.join(":")); } }}>
                  <div className="flex items-center gap-1">{customizing && <><GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, -1)} aria-label="Mover grupo para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, 1)} aria-label="Mover grupo para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                  <button onClick={() => toggleGroup(group.key)}
                    className={cn(
                      "w-full flex items-center justify-between px-3 py-2 rounded-lg text-[12px] font-semibold uppercase tracking-wider transition-all duration-150",
                      isGroupActive(group) ? "text-primary" : "text-muted-foreground hover:text-foreground"
                    )}>
                    <span className="flex items-center gap-2">
                      <GroupIcon className="w-3.5 h-3.5" />
                      {group.label}
                    </span>
                    <ChevronDown className={cn("w-3.5 h-3.5 transition-transform", isOpen && "rotate-180")} />
                  </button></div>
                  <AnimatePresence initial={false}>
                    {isOpen && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.2 }} className="overflow-hidden">
                        <div className="pl-2 space-y-0.5 pb-1">
                          {visibleItems.map(({ icon: Icon, label, path }) => (
                            <div key={path} draggable={customizing} onDragStart={event => { event.stopPropagation(); if (customizing) event.dataTransfer.setData("text/plain", `item:${group.key}:${path}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); event.stopPropagation(); const source = event.dataTransfer.getData("text/plain"); const prefix = `item:${group.key}:`; if (source.startsWith(prefix)) reorderItems(group.key, source.slice(prefix.length), path); }} className="flex items-center gap-1">
                            {customizing && <><GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveItem(group.key, path, -1)} aria-label="Mover submenu para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveItem(group.key, path, 1)} aria-label="Mover submenu para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                            <button onClick={() => go(path)}
                              className={cn(
                                "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-150",
                                isActive(path) ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                              )}>
                              <Icon className="w-4 h-4 flex-shrink-0" />
                              <span>{label}</span>
                            </button></div>
                          ))}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}
            {menuSearch.trim() && !navGroups.some(group => group.items.some(item => isAllowed(item.path) && (!item.adminOnly || isAdmin) && (item.label.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase()) || group.label.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase())))) && !customLinks.some(link => isAllowed(`/link/${link.id}`) && link.label.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase())) && (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">Nenhum módulo encontrado.</p>
            )}
{customLinks.filter(link => isAllowed(`/link/${link.id}`) && (!menuSearch.trim() || link.label.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase()))).length > 0 && (
              <div className="mt-2 pt-2 border-t border-border/50 space-y-0.5">
                {customLinks.filter(link => isAllowed(`/link/${link.id}`) && (!menuSearch.trim() || link.label.toLocaleLowerCase().includes(menuSearch.trim().toLocaleLowerCase()))).map(link => (
                  <button key={link.id} onClick={() => go(`/link/${link.id}`)}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-all duration-150",
                      location.pathname === `/link/${link.id}` ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    )}>
                    {(() => { const IC = getIconComponent(link.icon); return <IC className="w-4 h-4 flex-shrink-0" />; })()}
                    <span>{link.label}</span>
                  </button>
                ))}
              </div>
            )}
          </nav>

          <div className="absolute bottom-0 left-0 right-0 p-3 border-t border-border space-y-2">
            {user && (
              <div className="flex items-center gap-2 px-2 py-1">
                <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center">
                  <span className="text-[9px] font-mono font-bold text-primary">{(user.email || "U")[0].toUpperCase()}</span>
                </div>
                <span className="text-[11px] text-muted-foreground truncate">{user.email}</span>
              </div>
            )}
            <button
              onClick={toggleTheme}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors">
              {theme === "light" ? <Moon className="w-4 h-4 flex-shrink-0" /> : <Sun className="w-4 h-4 flex-shrink-0" />}
              <span>{theme === "light" ? "Tema Escuro" : "Tema Claro"}</span>
            </button>
            <ChangePasswordDialog>
              <button className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-muted-foreground hover:bg-accent hover:text-accent-foreground transition-colors">
                <KeyRound className="w-4 h-4 flex-shrink-0" />
                <span>Alterar Senha</span>
              </button>
            </ChangePasswordDialog>
            <button onClick={() => { signOut(); go("/login"); setOpen(false); }}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-destructive hover:bg-destructive/10 transition-colors">
              <LogOut className="w-4 h-4 flex-shrink-0" />
              <span>Sair</span>
            </button>
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex items-center gap-2">
        <div className="w-7 h-7 rounded-md bg-primary/10 border border-primary/20 flex items-center justify-center">
          <Zap className="w-3.5 h-3.5 text-primary" />
        </div>
        <span className="font-mono font-bold text-sm text-foreground tracking-tight">NEXUS</span>
      </div>
    </div>
  );
};

const AppSidebar = () => {
  const [hovered, setHovered] = useState(false);
  const [customizing, setCustomizing] = useState(false);
  const { isActive, isAllowed, isGroupActive, isAdmin, location, customLinks } = useNavHelpers();
  const { signOut, user } = useAuth();
  const { layout, orderedGroups, reorderGroups, reorderItems, moveItemInto, toggleGroup: saveGroupToggle, setCollapsed: saveCollapsed, restore, saving } = useUserMenuLayout(user?.id, navGroups);
  const { theme, toggleTheme } = useTheme();

  const [tokensRemaining, setTokensRemaining] = useState<number | null>(null);
  const { isAdmin: isAuthAdmin } = useAuth();

  const isExpanded = !layout.collapsed || hovered;

  const navigate = useNavigate();
  const go = (path: string) => { navigate(path); };

  const toggleGroup = (key: string) => saveGroupToggle(key);
  const moveGroup = (key: string, direction: -1 | 1) => { const index = orderedGroups.findIndex(group => group.key === key); const target = orderedGroups[index + direction]; if (target) reorderGroups(key, target.key); };
  const moveItem = (groupKey: string, path: string, direction: -1 | 1) => { const group = navGroups.find(item => item.key === groupKey); if (!group) return; const order = layout.itemOrder[groupKey] || group.items.map(item => item.path); const index = order.indexOf(path); if (order[index + direction]) reorderItems(groupKey, path, order[index + direction]); };
  const restoreMenu = async () => { const ok = await restore(); if (ok) { setCustomizing(false); toast.success("Menu restaurado para a organização original."); } else toast.error("Não foi possível restaurar o menu. Tente novamente."); };

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const cacheKey = getAiTokenCacheKey(user.id);
      try {
        const cachedRaw = localStorage.getItem(cacheKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as { value: number; timestamp: number };
          if (Date.now() - cached.timestamp < AI_TOKENS_CACHE_MS) {
            setTokensRemaining(cached.value);
            return;
          }
        }
      } catch (e) {
        console.warn("Failed to read token cache:", e);
      }

      try {
        const { data, error } = await (supabase as any).from("ai_tokens").select("tokens_remaining").eq("user_id", user.id).single();
        if (error) throw error;
        if (data) {
          setTokensRemaining(data.tokens_remaining);
          try {
            localStorage.setItem(cacheKey, JSON.stringify({ value: data.tokens_remaining, timestamp: Date.now() }));
          } catch {}
        }
      } catch (err) {
        console.error("Error loading tokens:", err);
      }
    };
    load();
    const interval = setInterval(load, AI_TOKENS_CACHE_MS);
    return () => clearInterval(interval);
  }, [user]);

  return (
    <>
      <MobileHeader />
      <div className="md:hidden h-16 shrink-0" />

      <motion.aside
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        animate={{ width: isExpanded ? 220 : 64 }}
        transition={{ duration: 0.2, ease: "easeInOut" }}
        className="hidden md:flex flex-col min-h-screen bg-sidebar border-r border-sidebar-border sticky top-0 h-screen z-30"
      >
        <div className="flex items-center gap-3 px-4 h-16 border-b border-sidebar-border">
          <div className="w-9 h-9 rounded-xl bg-primary shadow-sm flex items-center justify-center flex-shrink-0">
            <Zap className="w-5 h-5 text-primary-foreground" />
          </div>
          <AnimatePresence>
            {isExpanded && (
              <motion.span initial={{ opacity: 0, width: 0 }} animate={{ opacity: 1, width: "auto" }} exit={{ opacity: 0, width: 0 }}
                className="font-sans font-bold text-lg text-foreground tracking-tight whitespace-nowrap">
                NEXUS
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <nav className="flex-1 py-3 px-2 space-y-1 overflow-y-auto overflow-x-hidden">
          <div className="mb-2 flex gap-1 px-1"><Button size="sm" variant={customizing ? "default" : "outline"} className="flex-1" onClick={() => setCustomizing(value => !value)}>{customizing ? "Concluir" : "Personalizar menu"}</Button>{customizing && <Button size="sm" variant="outline" onClick={() => void restoreMenu()} disabled={saving} title="Restaurar menu original"><RotateCcw className="h-4 w-4" /></Button>}</div>
          {orderedGroups.map(group => {
            const visibleItems = group.items.filter(i => isAllowed(i.path) && (!i.adminOnly || isAdmin)).sort((a, b) => (layout.itemOrder[group.key] || group.items.map(item => item.path)).indexOf(a.path) - (layout.itemOrder[group.key] || group.items.map(item => item.path)).indexOf(b.path));
            if (visibleItems.length === 0) return null;
            const isSingle = visibleItems.length === 1;
            const isOpen = layout.openGroups[group.key] ?? isGroupActive(group);
            const GroupIcon = group.icon;
            const groupActive = isGroupActive(group);

            if (isSingle) {
              const item = visibleItems[0];
              const Icon = item.icon;
              const active = isActive(item.path);
              return (
                <div key={group.key} draggable={customizing} onDragStart={event => { if (customizing) event.dataTransfer.setData("text/plain", `group:${group.key}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source.startsWith("group:")) reorderGroups(source.slice(6), group.key); else if (source.startsWith("item:")) { const [, sourceGroup, ...pathParts] = source.split(":"); moveItemToGroup(sourceGroup, group.key, pathParts.join(":")); } }} className="flex items-center gap-1">
                {customizing && <><GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, -1)} aria-label="Mover grupo para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, 1)} aria-label="Mover grupo para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                <button onClick={() => go(item.path)}
                  className={cn(
                    "w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] font-semibold transition-all duration-300 group",
                    active ? "bg-primary text-primary-foreground shadow-md shadow-primary/20" : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                  )}
                  title={!isExpanded ? item.label : undefined}>
                  <Icon className="w-4 h-4 flex-shrink-0" />
                  <AnimatePresence>
                    {isExpanded && (
                      <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">
                        {item.label}
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button></div>
              );
            }

            return (
              <div key={group.key} draggable={customizing} onDragStart={event => { if (customizing) event.dataTransfer.setData("text/plain", `group:${group.key}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); const source = event.dataTransfer.getData("text/plain"); if (source.startsWith("group:")) reorderGroups(source.slice(6), group.key); else if (source.startsWith("item:")) { const [, sourceGroup, ...pathParts] = source.split(":"); moveItemToGroup(sourceGroup, group.key, pathParts.join(":")); } }}>
                <div className="flex items-center gap-1">{customizing && <><GripVertical className="h-4 w-4 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, -1)} aria-label="Mover grupo para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveGroup(group.key, 1)} aria-label="Mover grupo para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                <button onClick={() => isExpanded ? toggleGroup(group.key) : go(visibleItems[0].path)}
                  className={cn(
                    "w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-[11px] font-bold uppercase tracking-widest transition-all duration-300",
                    groupActive ? "text-primary" : "text-sidebar-foreground/50 hover:text-sidebar-foreground"
                  )}
                  title={!isExpanded ? group.label : undefined}>
                  <span className="flex items-center gap-2.5">
                    <GroupIcon className="w-4 h-4 flex-shrink-0" />
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">
                          {group.label}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </span>
                  {isExpanded && (
                    <ChevronDown className={cn("w-3.5 h-3.5 transition-transform flex-shrink-0", isOpen && "rotate-180")} />
                  )}
                </button></div>
                <AnimatePresence initial={false}>
                  {isOpen && isExpanded && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }} className="overflow-hidden">
                      <div className="pl-2 space-y-0.5 pb-1">
                        {visibleItems.map(({ icon: Icon, label, path }) => {
                          const active = isActive(path);
                          return (
                            <div key={path} draggable={customizing} onDragStart={event => { event.stopPropagation(); if (customizing) event.dataTransfer.setData("text/plain", `item:${group.key}:${path}`); }} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); event.stopPropagation(); const source = event.dataTransfer.getData("text/plain"); const prefix = `item:${group.key}:`; if (source.startsWith(prefix)) reorderItems(group.key, source.slice(prefix.length), path); }} className="flex items-center gap-1">
                            {customizing && <><GripVertical className="h-3.5 w-3.5 shrink-0 cursor-grab text-muted-foreground" /><div className="flex flex-col"><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveItem(group.key, path, -1)} aria-label="Mover submenu para cima"><ChevronUp className="h-3 w-3" /></Button><Button size="icon" variant="ghost" className="h-5 w-5" onClick={() => moveItem(group.key, path, 1)} aria-label="Mover submenu para baixo"><ChevronDownIcon className="h-3 w-3" /></Button></div></>}
                            <button onClick={() => go(path)}
                              className={cn(
                                "w-full flex items-center gap-3 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-300",
                                active ? "bg-primary/10 text-primary font-semibold" : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-foreground"
                              )}>
                              <Icon className="w-3.5 h-3.5 flex-shrink-0" />
                              <span className="whitespace-nowrap">{label}</span>
                            </button></div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
{customLinks.filter(link => isAllowed(`/link/${link.id}`)).length > 0 && (
            <div className="mt-2 pt-2 border-t border-sidebar-border/50 space-y-0.5">
              {customLinks.filter(link => isAllowed(`/link/${link.id}`)).map(link => {
                const active = location.pathname === `/link/${link.id}`;
                return (
                  <button key={link.id} onClick={() => go(`/link/${link.id}`)}
                    className={cn(
                      "w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all duration-150",
                      active
                        ? "bg-primary/10 text-primary"
                        : "text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                    )}
                    title={!isExpanded ? link.label : undefined}>
                    {(() => { const IC = getIconComponent(link.icon); return <IC className="w-4 h-4 flex-shrink-0" />; })()}
                    <AnimatePresence>
                      {isExpanded && (
                        <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">
                          {link.label}
                        </motion.span>
                      )}
                    </AnimatePresence>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className="p-2 border-t border-sidebar-border space-y-1">
          <div className="flex items-center gap-2 px-2 py-1.5 rounded-lg bg-accent/5 border border-accent/20">
            <Brain className="w-3.5 h-3.5 text-accent flex-shrink-0" />
            <AnimatePresence>
              {isExpanded && (
                <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex items-center gap-1">
                  <span className={`text-[11px] font-mono font-bold ${tokensRemaining && tokensRemaining > 0 ? "text-accent" : isAuthAdmin ? "text-emerald-500" : "text-destructive"}`}>
                    {isAuthAdmin ? "∞" : (tokensRemaining ?? 0)}
                  </span>
                  <span className="text-[10px] text-muted-foreground uppercase tracking-tighter">
                    {isAuthAdmin ? "ADMIN" : "tokens IA"}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
          {user && (
            <div className="flex items-center gap-2 px-2 py-1">
              <div className="w-6 h-6 rounded-full bg-primary/10 flex items-center justify-center flex-shrink-0">
                <span className="text-[9px] font-mono font-bold text-primary">{(user.email || "U")[0].toUpperCase()}</span>
              </div>
              <AnimatePresence>
                {isExpanded && (
                  <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="text-[11px] text-muted-foreground truncate">
                    {user.email}
                  </motion.span>
                )}
              </AnimatePresence>
            </div>
          )}
          <button
            onClick={toggleTheme}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
            title={!isExpanded ? (theme === "light" ? "Tema Escuro" : "Tema Claro") : undefined}>
            {theme === "light" ? <Moon className="w-4 h-4 flex-shrink-0" /> : <Sun className="w-4 h-4 flex-shrink-0" />}
            <AnimatePresence>
              {isExpanded && (
                <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">
                  {theme === "light" ? "Tema Escuro" : "Tema Claro"}
                </motion.span>
              )}
            </AnimatePresence>
          </button>
          <ChangePasswordDialog>
            <button
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
              title={!isExpanded ? "Alterar Senha" : undefined}>
              <KeyRound className="w-4 h-4 flex-shrink-0" />
              <AnimatePresence>
                {isExpanded && (
                  <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">Alterar Senha</motion.span>
                )}
              </AnimatePresence>
            </button>
          </ChangePasswordDialog>
          <button onClick={() => { signOut(); go("/login"); }}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] text-destructive hover:bg-destructive/10 transition-colors"
            title={!isExpanded ? "Sair" : undefined}>
            <LogOut className="w-4 h-4 flex-shrink-0" />
            <AnimatePresence>
              {isExpanded && (
                <motion.span initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="whitespace-nowrap">Sair</motion.span>
              )}
            </AnimatePresence>
          </button>
        </div>

        <button onClick={() => saveCollapsed(!layout.collapsed)}
          className="absolute top-3.5 -right-3 w-6 h-6 rounded-full bg-card border border-border flex items-center justify-center text-muted-foreground hover:text-foreground transition-colors z-10">
          {layout.collapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronLeft className="w-3 h-3" />}
        </button>
      </motion.aside>
    </>
  );
};

export default AppSidebar;
