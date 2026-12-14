/**
 * Matriz de compatibilidade das permissões de menu.
 *
 * Mantém as chaves históricas gravadas em user_menu_permissions e associa-as
 * aos destinos actuais dos hubs. Ausência de registo mantém o comportamento
 * legado; apenas uma negação explícita bloqueia o acesso. Operações sensíveis
 * continuam a exigir autorização no servidor/Edge Function e RLS.
 */
export const MENU_PERMISSION_ALIASES: Record<string, string[]> = {
  "/": [],
  "/war-room": ["/"],
  "/vendas?tab=relatorios": ["/relatorios", "/clientes"],
  "/vendas?tab=metas": ["/metas"],
  "/vendas?tab=pagamento": ["/pagamento"],
  "/vendas?tab=carrinhos": ["/abandoned-carts"],
  "/vendas?tab=inteligencia": ["/relatorios"],
  "/vendas?tab=propostas": ["/relatorios"],
  "/vendas?tab=aprovacoes": [],
  "/nexus-intelligence": [],
  "/opportunities": [],
  "/telefonia": [],\n  "/telefonia?mode=workspace": [],\n  "/telefonia?mode=admin": [],\n  "/vendas?tab=atendimento": ["/whatsapp-inbox", "/whatsapp"],\n  "/vendas?tab=chamadas": ["/telefonia"],
  "/ga4": [],
  "/operacoes?tab=catalogo": ["/intranet-busca"],
  "/operacoes?tab=catalogo&sub=pdv": [],
  "/catalog-ai": [],
  "/operacoes?tab=compras-china": [],
  "/operacoes?tab=transportadoras": ["/transportadoras"],
  "/operacoes?tab=importar": ["can_upload"],
  "/operacoes?tab=ecommerce&sub=auditoria": ["/magento-bi"],
  "/operacoes?tab=ecommerce&sub=visao": ["/ecommerce-health"],
  "/fiscal": ["/fiscal"],
  "/ia": [],
  "/ia?tab=estudio": ["/estudio-criativo"],
  "/ia?tab=titulos": ["/titulos-virais"],
  "/ia?tab=blog": ["/blog-vendas"],
  "/ia?tab=conteudo": ["/criativos"],
  "/ia?tab=score": ["/score"],
  "/whatsapp-inbox": ["/whatsapp"],
  "/whatsapp-metrics": ["/whatsapp-inbox", "/whatsapp"],
  "/ai-insights": ["/ai-insights"],
  "/admin?tab=configuracoes": ["/configuracoes"],
  "/admin": ["/configuracoes"],
  "/audit-tools": ["/audit-tools"],
};

function normalizeMenuPath(path: string): string {
  const [pathname, rawSearch = ""] = path.split("?");
  const params = new URLSearchParams(rawSearch);
  const normalizedSearch = [...params.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("&");
  return normalizedSearch ? `${pathname}?${normalizedSearch}` : pathname;
}

export function getMenuPermissionKeys(path: string): string[] {
  const [pathname, rawSearch = ""] = path.split("?");
  const currentParams = new URLSearchParams(rawSearch);
  const matchingEntry = Object.entries(MENU_PERMISSION_ALIASES)
    .map(([registeredPath, aliases]) => {
      const [registeredPathname, registeredSearch = ""] = registeredPath.split("?");
      const requiredParams = new URLSearchParams(registeredSearch);
      const matches = registeredPathname === pathname &&
        [...requiredParams.entries()].every(([key, value]) => currentParams.get(key) === value);
      return { registeredPath, aliases, matches, specificity: [...requiredParams].length };
    })
    .filter((entry) => entry.matches)
    .sort((a, b) => b.specificity - a.specificity)[0];

  const normalized = normalizeMenuPath(path);
  return [matchingEntry?.registeredPath || normalized, ...(matchingEntry?.aliases || [])];
}

export function isMenuPathAllowed(
  path: string,
  permissions: Record<string, boolean>,
  canUpload = false,
): boolean {
  const keys = getMenuPermissionKeys(path);
  if (keys.includes("can_upload")) return canUpload;
  return !keys.some((key) => permissions[key] === false);
}
