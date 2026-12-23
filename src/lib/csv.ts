/** Baixa uma planilha CSV que o Excel em português abre direto. Texto que começa com =, +, - ou @ não vira fórmula. */
export function downloadCsv(name: string, head: string[], rows: unknown[][]) {
  const esc = (v: unknown) => { const s = String(v ?? ""); return `"${(typeof v !== "number" && /^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`; };
  const blob = new Blob(["\uFEFF" + [head, ...rows].map((r) => r.map(esc).join(";")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = name; a.click(); URL.revokeObjectURL(a.href);
}

/** Lê um CSV com vírgula, aspas e quebra de linha dentro da célula. */
export function parseCsvText(text: string): string[][] {
  const rows: string[][] = []; let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true; else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; } else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); } return rows;
}
