/**
 * Remove, e impede que volte, o selo "Edit with Lovable" que a hospedagem injeta nas páginas publicadas.
 * Três camadas: CSS (index.html + aqui), remoção ativa via MutationObserver e bloqueio do script no build (vite.config.ts).
 */
const SELECTOR = [
  "#lovable-badge", '[id*="lovable" i]', '[class*="lovable" i]', '[id*="gptengineer" i]', '[class*="gptengineer" i]',
  'a[href*="lovable.dev" i]', 'a[href*="lovable.app" i]', 'a[href*="gptengineer" i]',
  'iframe[src*="lovable" i]', 'iframe[src*="gpteng" i]', 'script[src*="gptengineer" i]', 'script[src*="gpteng.co" i]',
].join(",");

const looksLikeBadge = (el: Element): boolean => {
  if (el.matches?.(SELECTOR)) return true;
  const text = (el.textContent || "").trim();
  if (text.length > 0 && text.length < 40 && /^edit with\s/i.test(text)) {
    const pos = getComputedStyle(el as HTMLElement).position;
    return pos === "fixed" || pos === "absolute" || /lovable/i.test(text);
  }
  return false;
};

const sweep = (root: ParentNode) => {
  try {
    root.querySelectorAll?.(SELECTOR).forEach((n) => n.remove());
  } catch { /* ignora */ }
};

export function blockLovableBadge() {
  if (typeof document === "undefined") return;
  try {
    if (!document.getElementById("no-lovable-badge-style")) {
      const style = document.createElement("style");
      style.id = "no-lovable-badge-style";
      style.textContent = `${SELECTOR}{display:none!important;visibility:hidden!important;opacity:0!important;pointer-events:none!important;width:0!important;height:0!important}`;
      (document.head || document.documentElement).appendChild(style);
    }
  } catch { /* ignora */ }

  sweep(document);
  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      m.addedNodes.forEach((node) => {
        if (!(node instanceof Element)) return;
        if (looksLikeBadge(node)) { node.remove(); return; }
        sweep(node);
        // selo sem id/classe reconhecível: texto "Edit with ..." em elemento fixo (só filhos diretos do body)
        if (node.parentElement === document.body) {
          node.querySelectorAll("*").forEach((c) => { if (looksLikeBadge(c)) (c.closest("body > *") || c).remove(); });
        }
      });
    }
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  // rede de segurança: varredura periódica leve
  setInterval(() => sweep(document), 3000);
}
