import { useMemo, useState, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid
} from "recharts";
import type { SalesRow } from "@/lib/google-sheets";

const tooltipStyle = {
  backgroundColor: "hsl(220 18% 13%)",
  border: "1px solid hsl(220 15% 20%)",
  borderRadius: 6,
  fontFamily: "JetBrains Mono",
  fontSize: 12,
};

const COLORS = [
  "hsl(185, 70%, 50%)",
  "hsl(160, 60%, 45%)",
  "hsl(215, 15%, 55%)",
  "hsl(220, 15%, 30%)",
  "hsl(0, 70%, 55%)",
  "hsl(45, 80%, 55%)",
];

interface SalesDashboardProps {
  data: SalesRow[];
}

const SalesDashboard = ({ data }: SalesDashboardProps) => {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);

  // Filter data by selected day
  const filteredData = useMemo(() => {
    if (!selectedDay) return data;
    return data.filter((row: any) => (row.data || row.data_pedido)?.slice(0, 10) === selectedDay);
  }, [data, selectedDay]);

  // Build daily chart from ALL data (unfiltered) so the chart always shows all days
  const dailySales = useMemo(() => {
    const byDay: Record<string, number> = {};
    data.forEach((row: any) => {
      const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
      const day = (row.data || row.data_pedido)?.slice(0, 10) || "Sem data";
      byDay[day] = (byDay[day] || 0) + val;
    });
    return Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([day, value]) => ({ day, dayLabel: day.slice(5), value }));
  }, [data]);

  // Build KPIs and other charts from filtered data
  const { monthlySales, paymentDist, sellerRanking, originDist, totalRevenue } = useMemo(() => {
    const byMonth: Record<string, number> = {};
    const byPayment: Record<string, number> = {};
    const bySeller: Record<string, number> = {};
    const byOrigin: Record<string, number> = {};
    let total = 0;

    filteredData.forEach((row: any) => {
      const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
      total += val;

      const month = (row.data || row.data_pedido)?.slice(0, 7) || "Sem mês";
      byMonth[month] = (byMonth[month] || 0) + val;

      const pay = row.formaPagto || row.forma_pagto || "Não informado";
      byPayment[pay] = (byPayment[pay] || 0) + val;

      const seller = row.representante || row.vendedora || "Não informado";
      bySeller[seller] = (bySeller[seller] || 0) + val;

      const origin = row.canal || row.categoria || (String(row.numero_pedido || row.nota || "").startsWith("SHEET-") ? "Planilha / Sheets" : "Magento / Site");
      byOrigin[origin] = (byOrigin[origin] || 0) + val;
    });

    const monthlySales = Object.entries(byMonth)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, value]) => ({ month, value }));

    const paymentTotal = Object.values(byPayment).reduce((a, b) => a + b, 0);
    const paymentDist = Object.entries(byPayment)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6)
      .map(([name, value], i) => ({
        name,
        value: Math.round((value / (paymentTotal || 1)) * 100),
        color: COLORS[i % COLORS.length],
      }));

    const originTotal = Object.values(byOrigin).reduce((a, b) => a + b, 0);
    const originDist = Object.entries(byOrigin)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 6)
      .map(([name, value], i) => ({
        name,
        value: Math.round((value / (originTotal || 1)) * 100),
        color: COLORS[(i + 2) % COLORS.length],
      }));

    const sellerRanking = Object.entries(bySeller)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([name, value]) => ({ name, value }));

    return { monthlySales, paymentDist, sellerRanking, originDist, totalRevenue: total };
  }, [filteredData]);

  const handleDayClick = useCallback((chartData: any) => {
    if (!chartData?.activePayload?.[0]) return;
    const clickedDay = chartData.activePayload[0].payload.day;
    setSelectedDay((prev) => (prev === clickedDay ? null : clickedDay));
  }, []);

  const formatCurrency = (val: number, full = false) => {
    if (full) {
      return val.toLocaleString("pt-BR", {
        style: "currency",
        currency: "BRL",
      });
    }
    return val >= 1_000_000
      ? `R$ ${(val / 1_000_000).toFixed(1)}M`
      : `R$ ${(val / 1_000).toFixed(0)}K`;
  };

  return (
    <div className="space-y-6">
      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AnimatedCard delay={0.05} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Total de Vendas</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1">{formatCurrency(totalRevenue, true)}</p>
          <p className="text-xs text-muted-foreground mt-1">{filteredData.length} registros</p>
        </AnimatedCard>
        <AnimatedCard delay={0.1} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Ticket Médio</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1">
            {filteredData.length > 0 ? formatCurrency(totalRevenue / filteredData.length, true) : "—"}
          </p>
        </AnimatedCard>
        <AnimatedCard delay={0.15} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Vendedores Ativos</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1">{sellerRanking.length}</p>
        </AnimatedCard>
      </div>

      {selectedDay && (
        <div className="flex items-center gap-2 px-1">
          <span className="text-xs font-mono text-primary">Filtrando por: {selectedDay}</span>
          <button onClick={() => setSelectedDay(null)} className="text-xs text-muted-foreground hover:text-foreground underline">Limpar filtro</button>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Daily Sales */}
        <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Vendas Diárias (Últimos 30 dias) — clique para filtrar</h3>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={dailySales} onClick={handleDayClick} className="cursor-pointer">
              <defs>
                <linearGradient id="dailyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(185 70% 50%)" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="hsl(185 70% 50%)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 15% 20%)" />
              <XAxis dataKey="dayLabel" tick={{ fill: "hsl(215 15% 55%)", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fill: "hsl(215 15% 55%)", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatCurrency(value), "Vendas"]} />
              <Area type="monotone" dataKey="value" stroke="hsl(185 70% 50%)" fill="url(#dailyGrad)" strokeWidth={2} name="Vendas" />
            </AreaChart>
          </ResponsiveContainer>
        </AnimatedCard>

        {/* Payment Distribution */}
        <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Distribuição de Pagamentos</h3>
          <div className="flex items-center">
            <ResponsiveContainer width="50%" height={200}>
              <PieChart>
                <Pie data={paymentDist} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" strokeWidth={2} stroke="hsl(220 18% 13%)">
                  {paymentDist.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-2">
              {paymentDist.map((m) => (
                <div key={m.name} className="flex items-center gap-2 text-xs">
                  <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="text-muted-foreground truncate max-w-[120px]">{m.name}</span>
                  <span className="font-mono text-foreground font-bold">{m.value}%</span>
                </div>
              ))}
            </div>
          </div>
        </AnimatedCard>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* Origin Distribution */}
        <AnimatedCard delay={0.20} hover={false} className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Distribuição por Origem (Canal)</h3>
          <div className="flex items-center">
            <ResponsiveContainer width="50%" height={200}>
              <PieChart>
                <Pie data={originDist} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" strokeWidth={2} stroke="hsl(220 18% 13%)">
                  {originDist.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} />
              </PieChart>
            </ResponsiveContainer>
            <div className="space-y-2">
              {originDist.map((m) => (
                <div key={m.name} className="flex items-center gap-2 text-xs">
                  <span className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ backgroundColor: m.color }} />
                  <span className="text-muted-foreground truncate max-w-[120px]">{m.name}</span>
                  <span className="font-mono text-foreground font-bold">{m.value}%</span>
                </div>
              ))}
            </div>
          </div>
        </AnimatedCard>

        {/* Monthly Trend */}
        <AnimatedCard delay={0.25} hover={false} className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Tendência Mensal</h3>
          <ResponsiveContainer width="100%" height={240}>
            <BarChart data={monthlySales} barGap={4}>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(220 15% 20%)" />
              <XAxis dataKey="month" tick={{ fill: "hsl(215 15% 55%)", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fill: "hsl(215 15% 55%)", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatCurrency(value), "Vendas"]} />
              <Bar dataKey="value" fill="hsl(185 70% 50%)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </AnimatedCard>
      </div>

      {/* Seller Ranking */}
      <AnimatedCard delay={0.30} hover={false} className="rounded-lg border border-border bg-card p-5">
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Ranking de Vendedores</h3>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
          {sellerRanking.map((s, i) => {
            const maxVal = sellerRanking[0]?.value || 1;
            const pct = Math.round((s.value / maxVal) * 100);
            return (
              <div key={s.name}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-foreground truncate max-w-[140px]">{s.name}</span>
                  <span className="font-mono text-muted-foreground">{formatCurrency(s.value)}</span>
                </div>
                <div className="h-2 rounded-full bg-secondary overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{ width: `${pct}%`, opacity: 1 - i * 0.08 }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </AnimatedCard>
    </div>
  );
};

export default SalesDashboard;
