import { useEffect, useRef, type ReactNode } from "react";

const MOBILE = "(max-width: 767px)";

/** Escreve em cada célula o nome da coluna, para a tabela virar cartões no celular (estilos em .stacked-tables no index.css). */
function label(root: HTMLElement) {
  for (const table of Array.from(root.querySelectorAll("table"))) {
    const heads = Array.from(table.tHead?.rows ?? []).pop()?.cells;
    if (!heads) continue;
    const names = Array.from(heads, (h) => (h.textContent || "").replace(/[⇅▲▼]/g, "").trim());
    for (const body of Array.from(table.tBodies)) for (const row of Array.from(body.rows)) Array.from(row.cells).forEach((cell, i) => {
      const wide = cell.colSpan > 1, name = wide ? "" : names[i] || "", empty = !wide && !cell.querySelector("img,button,input,svg,a") && /^[\s—-]*$/.test(cell.textContent || "");
      if (cell.dataset.label !== name) cell.dataset.label = name;
      if (cell.hasAttribute("data-empty") !== empty) cell.toggleAttribute("data-empty", empty);
    });
  }
}

/** No celular, mostra as tabelas de dentro como cartões, sem precisar arrastar para o lado. No computador nada muda. */
export default function StackedTables({ className = "", children }: { className?: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia(MOBILE); let frame = 0;
    const run = () => { if (!media?.matches || frame) return; frame = requestAnimationFrame(() => { frame = 0; label(root); }); };
    run();
    const observer = new MutationObserver(run);
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    media?.addEventListener?.("change", run);
    return () => { cancelAnimationFrame(frame); observer.disconnect(); media?.removeEventListener?.("change", run); };
  }, []);
  return <div ref={ref} className={`stacked-tables ${className}`}>{children}</div>;
}

type Sort = { key: string; dir: "asc" | "desc" } | null;
/** Ordenação no celular, onde o cabeçalho da tabela não aparece. */
export function MobileSort({ options, sort, onSort }: { options: (string | readonly [string, string])[]; sort: Sort; onSort: (sort: Sort) => void }) {
  const list = options.map((o) => (typeof o === "string" ? ([o, o] as const) : o)).filter(([, key]) => key);
  return (
    <div className="mb-2 flex gap-2 md:hidden">
      <select aria-label="Ordenar por" className="h-10 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm" value={sort?.key ?? ""} onChange={(e) => onSort(e.target.value ? { key: e.target.value, dir: sort?.dir ?? "desc" } : null)}>
        <option value="">Ordenar por</option>{list.map(([name, key]) => <option key={key} value={key}>{name}</option>)}
      </select>
      {sort && <button type="button" className="h-10 shrink-0 rounded-md border border-input px-3 text-sm" onClick={() => onSort({ ...sort, dir: sort.dir === "desc" ? "asc" : "desc" })}>{sort.dir === "desc" ? "Maior primeiro" : "Menor primeiro"}</button>}
    </div>
  );
}
