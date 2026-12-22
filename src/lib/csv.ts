/** Baixa uma planilha CSV que o Excel em português abre direto. Texto que começa com =, +, - ou @ não vira fórmula. */
export function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const esc = (v: unknown) => { const s = String(v ?? ""); return `"${(typeof v !== "number" && /^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const blob = new Blob(["\uFEFF" + [head, ...rows].map((r) => r.map(esc).join(";")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}
