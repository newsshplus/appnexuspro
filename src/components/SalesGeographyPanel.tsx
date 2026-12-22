import { useState, useMemo } from "react";
import CustomerRegionMap from "@/components/CustomerRegionMap";
import { saleValue } from "@/lib/salesRules";
import { AnimatedCard } from "@/components/AnimatedComponents";
import { MapPin, ChevronDown, ChevronRight, TrendingUp, TrendingDown, Minus } from "lucide-react";
import {
  Bar, BarChart, ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid, Cell,
} from "recharts";

interface SalesOrder {
  estado: string;
  cidade: string;
  valor_sem_frete: number;
  valor_total: number;
  status: string;
  categoria: string;
}

interface Props {
  vendasFiltered: SalesOrder[];
  prevVendasFiltered: SalesOrder[];
}

const PIE_COLORS = [
  "hsl(var(--primary))", "hsl(var(--accent))", "hsl(var(--destructive))",
  "hsl(45 80% 55%)", "hsl(280 60% 55%)", "hsl(200 70% 50%)",
  "hsl(150 60% 45%)", "hsl(330 60% 55%)", "hsl(20 70% 50%)", "hsl(100 50% 45%)",
];

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 6,
  fontFamily: "JetBrains Mono",
  fontSize: 11,
};

const formatCurrency = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const getValue = (d: SalesOrder) => saleValue(d);

export const SalesGeographyPanel = ({ vendasFiltered, prevVendasFiltered }: Props) => {
  const [expandedState, setExpandedState] = useState<string | null>(null);

  // Current period by state
  const byEstado = useMemo(() => {
    const map: Record<string, { value: number; cities: Record<string, number> }> = {};
    vendasFiltered.forEach(d => {
      const estado = d.estado?.trim() || "N/A";
      const cidade = d.cidade?.trim() || "N/A";
      if (!map[estado]) map[estado] = { value: 0, cities: {} };
      const v = getValue(d);
      map[estado].value += v;
      map[estado].cities[cidade] = (map[estado].cities[cidade] || 0) + v;
    });
    const total = Object.values(map).reduce((s, e) => s + e.value, 0);
    return Object.entries(map)
      .map(([name, data]) => ({
        name,
        value: data.value,
        pct: total > 0 ? (data.value / total) * 100 : 0,
        cities: Object.entries(data.cities)
          .map(([city, val]) => ({ name: city, value: val, pct: data.value > 0 ? (val / data.value) * 100 : 0 }))
          .sort((a, b) => b.value - a.value),
      }))
      .sort((a, b) => b.value - a.value);
  }, [vendasFiltered]);

  // Previous period by state
  const prevByEstado = useMemo(() => {
    const map: Record<string, number> = {};
    prevVendasFiltered.forEach(d => {
      const estado = d.estado?.trim() || "N/A";
      map[estado] = (map[estado] || 0) + getValue(d);
    });
    return map;
  }, [prevVendasFiltered]);

  // Previous period by city (for expanded state)
  const prevByCidade = useMemo(() => {
    if (!expandedState) return {};
    const map: Record<string, number> = {};
    prevVendasFiltered
      .filter(d => (d.estado?.trim() || "N/A") === expandedState)
      .forEach(d => {
        const cidade = d.cidade?.trim() || "N/A";
        map[cidade] = (map[cidade] || 0) + getValue(d);
      });
    return map;
  }, [prevVendasFiltered, expandedState]);

  const totalCurrent = byEstado.reduce((s, e) => s + e.value, 0);
  const totalPrev = Object.values(prevByEstado).reduce((s, v) => s + v, 0);
  const totalYoY = totalPrev > 0 ? ((totalCurrent - totalPrev) / totalPrev) * 100 : null;

  const YoYBadge = ({ current, previous }: { current: number; previous: number | undefined }) => {
    if (!previous || previous === 0) return <span className="text-[9px] font-mono text-muted-foreground">novo</span>;
    const change = ((current - previous) / previous) * 100;
    if (Math.abs(change) < 0.5) return <Minus className="w-3 h-3 text-muted-foreground" />;
    return (
      <span className={`flex items-center gap-0.5 text-[10px] font-mono font-bold ${change > 0 ? "text-accent" : "text-destructive"}`}>
        {change > 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
        {change > 0 ? "+" : ""}{change.toFixed(1)}%
      </span>
    );
  };

  const chartData = byEstado.slice(0, 15);

  return (
    <AnimatedCard delay={0.25} hover={false} className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between mb-5">
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground flex items-center gap-2">
          <MapPin className="w-3.5 h-3.5 text-primary" /> Vendas por Estado & Município
        </h3>
        {totalYoY !== null && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-secondary border border-border">
            <span className="text-[9px] font-mono uppercase text-muted-foreground">YoY Total</span>
            <span className={`text-xs font-mono font-bold ${totalYoY > 0 ? "text-accent" : totalYoY < 0 ? "text-destructive" : "text-muted-foreground"}`}>
              {totalYoY > 0 ? "+" : ""}{totalYoY.toFixed(1)}%
            </span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Chart */}
        <div>
          <ResponsiveContainer width="100%" height={Math.max(chartData.length * 32, 200)}>
            <BarChart data={chartData} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis type="number" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} tickFormatter={(v: number) => formatCurrency(v)} />
              <YAxis dataKey="name" type="category" width={40} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip formatter={(v: number) => formatCurrency(v)} contentStyle={tooltipStyle} />
              <Bar dataKey="value" radius={[0, 6, 6, 0]} name="Vendas">
                {chartData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Table */}
        <div className="overflow-y-auto max-h-[500px]">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-card z-10">
              <tr className="border-b border-border">
                <th className="text-left py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">UF</th>
                <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Vendas</th>
                <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">% Total</th>
                <th className="text-right py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">Ano Ant.</th>
                <th className="text-center py-2 px-2 text-[10px] font-mono uppercase text-muted-foreground">YoY</th>
              </tr>
            </thead>
            <tbody>
              {byEstado.map((estado, i) => {
                const isExpanded = expandedState === estado.name;
                const prevVal = prevByEstado[estado.name];
                return (
                  <> 
                    <tr
                      key={estado.name}
                      className="border-b border-border/50 hover:bg-secondary/50 cursor-pointer transition-colors"
                      onClick={() => setExpandedState(isExpanded ? null : estado.name)}
                    >
                      <td className="py-2 px-2 text-xs font-mono text-primary font-bold flex items-center gap-1">
                        {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                        <span className="w-3 h-3 rounded-sm flex-shrink-0" style={{ backgroundColor: PIE_COLORS[i % PIE_COLORS.length] }} />
                        {estado.name}
                      </td>
                      <td className="py-2 px-2 text-xs font-mono text-foreground text-right">{formatCurrency(estado.value)}</td>
                      <td className="py-2 px-2 text-xs font-mono text-muted-foreground text-right">{estado.pct.toFixed(1)}%</td>
                      <td className="py-2 px-2 text-xs font-mono text-muted-foreground text-right">{prevVal ? formatCurrency(prevVal) : "—"}</td>
                      <td className="py-2 px-2 text-center"><YoYBadge current={estado.value} previous={prevVal} /></td>
                    </tr>
                    {isExpanded && estado.cities.map(city => (
                      <tr key={`${estado.name}-${city.name}`} className="border-b border-border/30 bg-secondary/20">
                        <td className="py-1.5 px-2 pl-8 text-[11px] font-mono text-muted-foreground">{city.name}</td>
                        <td className="py-1.5 px-2 text-[11px] font-mono text-foreground text-right">{formatCurrency(city.value)}</td>
                        <td className="py-1.5 px-2 text-[11px] font-mono text-muted-foreground text-right">{city.pct.toFixed(1)}%</td>
                        <td className="py-1.5 px-2 text-[11px] font-mono text-muted-foreground text-right">
                          {prevByCidade[city.name] ? formatCurrency(prevByCidade[city.name]) : "—"}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <YoYBadge current={city.value} previous={prevByCidade[city.name]} />
                        </td>
                      </tr>
                    ))}
                  </>
                );
              })}
              {/* Total row */}
              <tr className="border-t-2 border-border">
                <td className="py-2 px-2 text-xs font-bold">Total</td>
                <td className="py-2 px-2 text-xs font-mono font-bold text-primary text-right">{formatCurrency(totalCurrent)}</td>
                <td className="py-2 px-2 text-xs font-mono font-bold text-right">100%</td>
                <td className="py-2 px-2 text-xs font-mono font-bold text-muted-foreground text-right">{totalPrev > 0 ? formatCurrency(totalPrev) : "—"}</td>
                <td className="py-2 px-2 text-center">{totalYoY !== null && <YoYBadge current={totalCurrent} previous={totalPrev} />}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
      <CustomerRegionMap />
    </AnimatedCard>
  );
};
