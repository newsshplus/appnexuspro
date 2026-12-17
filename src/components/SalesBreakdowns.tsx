import { useMemo } from "react";
import { ResponsiveContainer, Treemap, Tooltip } from "recharts";
import { isCountableSale, saleValue } from "@/lib/salesRules";

/**
 * Painéis do Power BI que o Dashboard ainda não tinha (sobre "Valor S/Frete" e a regra oficial de faturamento):
 * condição de recebimento, PJ/PF, UF (com ICMS destino) e cidade.
 */

const brl = (n: number) => (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const pct = (n: number) => `${(n * 100).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
const norm = (s: unknown) => String(s ?? "").trim().toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

interface Item { name: string; value: number; count: number; extra?: number }

function groupBy(rows: any[], keyOf: (r: any) => string, extraOf?: (r: any) => number): Item[] {
  const m = new Map<string, { value: number; orders: Set<string>; extra: number }>();
  rows.forEach((r, i) => {
    const key = keyOf(r).trim() || "(não informado)";
    const g = m.get(key) || { value: 0, orders: new Set<string>(), extra: 0 };
    g.value += saleValue(r);
    g.orders.add(String(r.numero_pedido ?? `row-${i}`));
    if (extraOf) g.extra += extraOf(r);
    m.set(key, g);
  });
  return [...m.entries()]
    .map(([name, g]) => ({ name, value: g.value, count: g.orders.size, extra: extraOf ? g.extra : undefined }))
    .sort((a, b) => b.value - a.value);
}

function Panel({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`rounded-lg border border-border bg-card overflow-hidden ${className}`}>
      <div className="bg-primary/90 text-primary-foreground text-center text-sm font-semibold py-2 px-3">{title}</div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function Bars({ items, max = 10 }: { items: Item[]; max?: number }) {
  const shown = items.slice(0, max);
  const top = Math.max(...shown.map((i) => i.value), 1);
  const total = items.reduce((s, i) => s + i.value, 0) || 1;
  if (shown.length === 0) return <p className="text-sm text-foreground/70">Sem dados no período.</p>;
  return (
    <div className="space-y-2">
      {shown.map((i) => (
        <div key={i.name}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium text-foreground" title={i.name}>{i.name}</span>
            <span className="whitespace-nowrap font-semibold text-foreground">{brl(i.value)} <span className="text-xs font-normal text-foreground/70">· {pct(i.value / total)}</span></span>
          </div>
          <div className="h-2.5 rounded bg-muted overflow-hidden">
            <div className="h-full rounded bg-primary" style={{ width: `${Math.max(2, (i.value / top) * 100)}%` }} />
          </div>
        </div>
      ))}
      {items.length > max && <p className="text-xs text-foreground/70">+ {items.length - max} outros ({brl(items.slice(max).reduce((s, i) => s + i.value, 0))})</p>}
    </div>
  );
}

const TREE_COLORS = ["#0b4a8a", "#1274d6", "#3aa0f2", "#59b95c", "#76c0a4", "#5aaef7", "#3a8f4a", "#9bd39a", "#6fa0cf", "#a8d8c2"];

function TreeCell(props: any) {
  const { x, y, width, height, index, name, pctLabel } = props;
  if (width < 4 || height < 4) return null;
  return (
    <g>
      <rect x={x} y={y} width={width} height={height} fill={TREE_COLORS[index % TREE_COLORS.length]} stroke="hsl(var(--card))" strokeWidth={2} />
      {width > 36 && height > 30 && (
        <>
          <text x={x + 6} y={y + 18} fill="#fff" fontSize={14} fontWeight={700}>{name}</text>
          {height > 48 && <text x={x + 6} y={y + height - 8} fill="#fff" fontSize={12}>{pctLabel}</text>}
        </>
      )}
    </g>
  );
}

function useBreakdowns(data: any[]) {
  return useMemo(() => {
    // Só o que o Dashboard ainda não mostra (status, empresa, canal e representante já existem lá).
    const fat = (data || []).filter(isCountableSale);
    const total = fat.reduce((s, r) => s + saleValue(r), 0);
    const tipo = (r: any) => {
      const t = norm(r.tipo_cliente);
      return t.startsWith("pj") || t.includes("jur") ? "Jurídica" : t.startsWith("pf") || t.includes("fis") ? "Física" : "";
    };
    return {
      total,
      byTipo: groupBy(fat, tipo),
      byPagto: groupBy(fat, (r) => String(r.forma_pagto || "")),
      byUf: groupBy(fat, (r) => String(r.estado || "").toUpperCase(), (r) => Number(r.icms_uf_destino) || 0),
      byCidade: groupBy(fat, (r) => String(r.cidade || "")),
    };
  }, [data]);
}

/** Bloco principal (meio da página): condição de recebimento, PJ/PF e mapa/tabela por UF. */
export function SalesBreakdownsMain({ data }: { data: any[] }) {
  const view = useBreakdowns(data);
  if (!data || data.length === 0) return null;
  const treeData = view.byUf.filter((u) => u.value > 0).slice(0, 14).map((u) => ({ name: u.name, size: u.value, pctLabel: pct(u.value / (view.total || 1)) }));
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Venda por condição de recebimento"><Bars items={view.byPagto} max={12} /></Panel>
        <Panel title="Valor PJ / PF"><Bars items={view.byTipo} /></Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        {treeData.length > 0 && (
          <Panel title="Valor por UF">
            <div style={{ height: 300 }}>
              <ResponsiveContainer width="100%" height="100%">
                <Treemap data={treeData} dataKey="size" stroke="hsl(var(--card))" content={<TreeCell />} isAnimationActive={false}>
                  <Tooltip formatter={(v: any) => brl(Number(v))} />
                </Treemap>
              </ResponsiveContainer>
            </div>
          </Panel>
        )}
        <Panel title="Venda por UF (com ICMS UF destino)">
          <div className="max-h-[300px] overflow-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card"><tr className="text-left text-foreground/80"><th className="py-1">UF</th><th className="py-1 text-right">Valor S/Frete</th><th className="py-1 text-right">ICMS UF destino</th></tr></thead>
              <tbody>
                {view.byUf.map((u) => (
                  <tr key={u.name} className="border-t border-border/60">
                    <td className="py-1.5 font-medium">{u.name}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">{brl(u.value)}</td>
                    <td className="py-1.5 text-right whitespace-nowrap">{brl(u.extra || 0)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-semibold sticky bottom-0 bg-card">
                  <td className="py-1.5">Total</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{brl(view.total)}</td>
                  <td className="py-1.5 text-right whitespace-nowrap">{brl(view.byUf.reduce((s, u) => s + (u.extra || 0), 0))}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </div>
  );
}

/** Bloco secundário (fim da página): valor por cidade. */
export function SalesBreakdownsMore({ data }: { data: any[] }) {
  const view = useBreakdowns(data);
  if (!data || data.length === 0) return null;
  return (
    <Panel title="Valor S/Frete por cidade">
      <div className="max-h-96 overflow-auto">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-card"><tr className="text-left text-foreground/80"><th className="py-1">Cidade</th><th className="py-1 text-right">Valor S/Frete</th><th className="py-1 text-right">Notas</th></tr></thead>
          <tbody>
            {view.byCidade.slice(0, 80).map((c) => (
              <tr key={c.name} className="border-t border-border/60">
                <td className="py-1.5 font-medium">{c.name}</td>
                <td className="py-1.5 text-right whitespace-nowrap">{brl(c.value)}</td>
                <td className="py-1.5 text-right">{c.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
