/**
 * Registo único de TODOS os menus e submenus controláveis por utilizador.
 * A chave é o caminho do menu (igual ao usado no menu lateral e nas abas dos hubs). Uma linha em
 * user_menu_permissions com a chave e allowed=false bloqueia; allowed=true libera.
 * Perfil "marketing" parte de tudo bloqueado e só vê o que estiver liberado.
 */
export interface AccessMenuItem { key: string; label: string }
export interface AccessMenuGroup { id: string; label: string; items: AccessMenuItem[] }

export const ACCESS_MENU_GROUPS: AccessMenuGroup[] = [
  { id: "geral", label: "Visão Geral", items: [{ key: "/", label: "Dashboard Executivo" }] },
  {
    id: "vendas", label: "Vendas", items: [
      { key: "/crm", label: "CRM Comercial" },
      { key: "/vendas?tab=relatorios", label: "Relatórios de Vendas" },
      { key: "/vendas?tab=metas", label: "Metas" },
      { key: "/vendas?tab=pagamento", label: "Relatório de Pagamento" },
      { key: "/vendas?tab=atendimento", label: "Conversas (WhatsApp / Instagram)" },
      { key: "/vendas?tab=chamadas", label: "Ligações" },
      { key: "/vendas?tab=carrinhos", label: "Carrinhos Abandonados" },
      { key: "/vendas?tab=propostas", label: "Propostas PDV" },
      { key: "/vendas?tab=inteligencia", label: "Inteligência de Vendas" },
    ],
  },
  {
    id: "inteligencia", label: "Inteligência Comercial", items: [
      { key: "/nexus-intelligence", label: "Nexus Intelligence" },
      { key: "/opportunities", label: "Centro de Oportunidades" },
    ],
  },
  {
    id: "operacoes", label: "Produtos, Compras e Logística", items: [
      { key: "/operacoes?tab=catalogo", label: "Catálogo & Estoque" },
      { key: "/operacoes?tab=catalogo&sub=pdv", label: "PDV Assistido" },
      { key: "/catalog-ai", label: "Auditoria SEO / Catálogo IA" },
      { key: "/operacoes?tab=compras-china", label: "Compras China" },
      { key: "/operacoes?tab=transportadoras", label: "Transportadoras" },
      { key: "/operacoes?tab=ecommerce", label: "E-commerce (visão geral)" },
      { key: "/operacoes?tab=ecommerce&sub=auditoria", label: "Relatórios Avançados (E-commerce)" },
      { key: "/operacoes?tab=ecommerce&sub=visao", label: "Saúde E-commerce" },
      { key: "/operacoes?tab=importar", label: "Importação Inteligente" },
    ],
  },
  {
    id: "marketing", label: "Marketing, IA e Conteúdo", items: [
      { key: "/ga4", label: "Google Analytics 4" },
      { key: "/ia?tab=estudio", label: "Estúdio Criativo" },
      { key: "/ia?tab=titulos", label: "Títulos Virais" },
      { key: "/ia?tab=blog", label: "Blog & eBook" },
      { key: "/ia?tab=conteudo", label: "Hub de Conteúdo" },
      { key: "/ia?tab=score", label: "Score de Crédito" },
      { key: "/ia?tab=reclame", label: "Reclame Aqui" },
      { key: "/ia?tab=seo", label: "Auditoria SEO (IA)" },
      { key: "/ai-insights", label: "AI Insights / Auditoria" },
    ],
  },
  {
    id: "atendimento", label: "WhatsApp e Atendimento", items: [
      { key: "/whatsapp-metrics", label: "Métricas do WhatsApp" },
      { key: "/whatsapp-teams", label: "Equipas e Filas" },
      { key: "/whatsapp-chatbot-test", label: "Simulador do Chatbot" },
    ],
  },
  {
    id: "admin", label: "Administração", items: [
      { key: "/fiscal", label: "Fiscal" },
      { key: "/audit-tools", label: "Audit Tools" },
      { key: "/admin?tab=configuracoes", label: "Configurações" },
    ],
  },
];

export const SPECIAL_PERMISSIONS: AccessMenuItem[] = [
  { key: "can_upload", label: "📤 Upload / Importação de planilhas" },
  { key: "can_audit_orders", label: "🔎 Auditoria de pedidos (cancelamentos e pedidos do site)" },
];

export const ALL_ACCESS_KEYS: string[] = [
  ...ACCESS_MENU_GROUPS.flatMap((g) => g.items.map((i) => i.key)),
  ...SPECIAL_PERMISSIONS.map((i) => i.key),
];

export type AccessRole = "user" | "financeiro" | "marketing" | "gerente" | "admin";

export const ROLE_LABELS: Record<AccessRole, string> = {
  user: "Vendedor",
  financeiro: "Financeiro",
  marketing: "Marketing",
  gerente: "Gerente",
  admin: "Administrador",
};

/** Menus liberados por padrão para o perfil Marketing (o admin ajusta por utilizador). */
export const MARKETING_DEFAULT_ALLOWED = new Set<string>([
  "/vendas?tab=carrinhos",
  "/operacoes?tab=catalogo",
  "/catalog-ai",
  "/ga4",
  "/ia?tab=estudio",
  "/ia?tab=titulos",
  "/ia?tab=blog",
  "/ia?tab=conteudo",
  "/ia?tab=reclame",
  "/ia?tab=seo",
]);

/** Permissões iniciais sugeridas para cada perfil (true = liberado). */
export function presetForRole(role: AccessRole): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  for (const key of ALL_ACCESS_KEYS) {
    if (role === "marketing") out[key] = MARKETING_DEFAULT_ALLOWED.has(key);
    else out[key] = key === "can_upload" || key === "can_audit_orders" ? role === "gerente" || role === "financeiro" : true;
  }
  return out;
}

/** Primeiro menu que o utilizador pode abrir (usado para redirecionar quando o Dashboard está bloqueado). */
export function firstAllowedPath(canAccess: (path: string) => boolean): string | null {
  for (const group of ACCESS_MENU_GROUPS) {
    for (const item of group.items) if (canAccess(item.key)) return item.key;
  }
  return null;
}
