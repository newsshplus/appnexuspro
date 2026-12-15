// Condensa o relatório de consulta do Sniper Buscas (texto) para a análise de crédito.
// Minimização de dados (LGPD): mantém dados da empresa, sócios (CPF mascarado) e estatísticas do quadro
// de funcionários; descarta linhas individuais de CAGED/RAIS/FGTS (CPF, nascimento, mãe, salário).

const SECTION_RE = /^([A-ZÀ-Ý][A-ZÀ-Ý0-9 ·\/\-]+?)(?:\s*·\s*(.+))?$/;

export function isSniperReport(text: string): boolean {
  return /sniper\s*buscas/i.test(text) && /DADOS DA EMPRESA/i.test(text);
}

const maskCpf = (cpf: string) => cpf.replace(/(\d{3})\.(\d{3})\.(\d{3})-(\d{2})/, "***.$2.$3-**");

function splitSections(text: string): Map<string, string[]> {
  const lines = text.split(/\r?\n/);
  const out = new Map<string, string[]>();
  let current: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    const next = (lines[i + 1] || "").trim();
    if (line && /^-{5,}$/.test(next) && SECTION_RE.test(line)) {
      current = line;
      out.set(current, []);
      i++;
      continue;
    }
    if (current && line) out.get(current)!.push(line);
  }
  return out;
}

function parseMoney(v: string): number | null {
  const m = v.match(/R\$\s*([\d.]+,\d{2})/);
  return m ? Number(m[1].replace(/\./g, "").replace(",", ".")) : null;
}

function staffStats(rows: string[]) {
  const records = rows.filter((r) => /^(Ano:|Nome:)/.test(r));
  const active = records.filter((r) => /Situação:\s*Ativo/i.test(r));
  const salaries = active.map((r) => parseMoney((r.match(/Salário:\s*(R\$\s*[\d.]+,\d{2})/) || [])[1] || "")).filter((n): n is number => n !== null);
  const years = [...new Set(records.map((r) => (r.match(/^Ano:\s*(\d{4})/) || [])[1]).filter(Boolean))].sort();
  const firms = [...new Set(records.map((r) => (r.match(/Empresa:\s*([^|]+)/) || [])[1]?.trim()).filter(Boolean))];
  const dismissed = records.filter((r) => /Situação:\s*Desligado|Desligamento:\s*\d{2}\/\d{2}\/\d{4}/i.test(r)).length;
  return {
    total: records.length,
    active: active.length,
    dismissed,
    avgActiveSalary: salaries.length ? salaries.reduce((a, b) => a + b, 0) / salaries.length : null,
    years,
    firms,
  };
}

export function condenseSniperReport(text: string): string {
  if (!isSniperReport(text)) return text;
  const sections = splitSections(text);
  const out: string[] = ["RELATÓRIO SNIPER BUSCAS (condensado; dados pessoais individuais omitidos por LGPD)"];
  const head = text.split(/\r?\n/).slice(0, 6).map((l) => l.trim()).filter((l) => l && !/^=+$/.test(l) && !/^[-=]+$/.test(l) && !/^(DADOS DA EMPRESA)/i.test(l));
  if (head.length) out.push(`Cabeçalho: ${head.slice(0, 3).join(" | ")}`);

  for (const [title, rows] of sections) {
    const t = title.toUpperCase();
    if (t.startsWith("DADOS DA EMPRESA") || t.startsWith("ENDEREÇO E CONTATO")) {
      out.push(`\n## ${title}`, ...rows);
    } else if (t.startsWith("QUADRO SOCIETÁRIO")) {
      out.push(`\n## ${title}`);
      let socio: string[] = [];
      const flush = () => { if (socio.length) out.push(socio.join(" | ")); socio = []; };
      for (const r of rows) {
        if (r.startsWith("•")) { flush(); socio.push(r.replace(/^•\s*/, "")); }
        else if (/^CPF:/i.test(r)) socio.push(`CPF: ${maskCpf(r.replace(/^CPF:\s*/i, ""))}`);
        else if (/^Faixa etária:/i.test(r)) socio.push(r);
      }
      flush();
    } else if (t.startsWith("MOVIMENTAÇÕES NO CAGED") || t.startsWith("VÍNCULOS NA RAIS") || t.startsWith("REGISTROS DE FGTS")) {
      const s = staffStats(rows);
      const parts = [`${s.total} registro(s) listado(s)`, `${s.active} ativo(s)`, `${s.dismissed} desligamento(s)`];
      if (s.avgActiveSalary !== null) parts.push(`salário médio dos ativos R$ ${s.avgActiveSalary.toFixed(2).replace(".", ",")}`);
      if (s.years.length) parts.push(`anos: ${s.years.join(", ")}`);
      if (s.firms.length > 1) parts.push(`razões sociais anteriores/atuais: ${s.firms.join(" / ")}`);
      out.push(`\n## ${title}`, parts.join("; "), "(linhas individuais omitidas)");
    } else {
      out.push(`\n## ${title}`, ...rows.slice(0, 20));
    }
  }
  return out.join("\n");
}
