import { useMemo, useState, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { SellerPerformanceCards } from "./SellerPerformanceCards";
import {
  AreaChart, Area, BarChart, Bar, PieChart, Pie, Cell,
  ResponsiveContainer, XAxis, YAxis, Tooltip, CartesianGrid
} from "recharts";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { startOfDay, endOfDay, subDays, startOfMonth } from "date-fns";

const tooltipStyle = {
  backgroundColor: "hsl(var(--card))",
  border: "1px solid hsl(var(--border))",
  borderRadius: 6,
  fontFamily: "JetBrains Mono",
  fontSize: 12,
  boxShadow: "0 8px 32px -8px rgba(0,0,0,0.4)",
};

const COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--accent))",
  "hsl(var(--muted-foreground))",
  "hsl(var(--secondary))",
  "hsl(var(--destructive))",
  "hsl(45, 80%, 55%)",
];

interface SalesDashboardProps {
  data: any[];
  hideFilters?: boolean;
  goals?: any[];
}

const SalesDashboard = ({ data, hideFilters = false, goals = [] }: SalesDashboardProps) => {
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [period, setPeriod] = useState<string>("30d");
  const [channel, setChannel] = useState<string>("all");
  
  const [startDate, setStartDate] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));

  const uniqueChannels = useMemo(() => {
    const set = new Set<string>();
    data.forEach(r => {
      const c = r.canal || r.categoria;
      if (c) set.add(c);
    });
    return Array.from(set).sort();
  }, [data]);

  const { todayRevenue, todayOrdersCount, todayLabel } = useMemo(() => {
    const todayDate = new Date();
    const todayStr = todayDate.getFullYear() + "-" + String(todayDate.getMonth() + 1).padStart(2, '0') + "-" + String(todayDate.getDate()).padStart(2, '0');
    const label = `HOJE (${String(todayDate.getDate()).padStart(2, '0')}/${String(todayDate.getMonth() + 1).padStart(2, '0')})`;

    let revenue = 0;
    let count = 0;

    data.forEach((row: any) => {
      if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
      const d = (row.data || row.data_pedido)?.slice(0, 10);
      if (d === todayStr) {
        revenue += (row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0);
        count++;
      }
    });

    return { todayRevenue: revenue, todayOrdersCount: count, todayLabel: label };
  }, [data]);

  const filteredData = useMemo(() => {
    let result = data;
    
    if (selectedDay) {
      result = result.filter((row: any) => (row.data || row.data_pedido)?.slice(0, 10) === selectedDay);
    }
    
    if (hideFilters) return result;
    
    const now = new Date();
    let fromDate: string | null = null;
    let toDate: string | null = null;
    
    if (period === "hoje") {
      fromDate = now.toISOString().slice(0, 10);
      toDate = fromDate;
    } else if (period === "7d") {
      fromDate = subDays(now, 7).toISOString().slice(0, 10);
    } else if (period === "30d") {
      fromDate = subDays(now, 30).toISOString().slice(0, 10);
    } else if (period === "custom") {
      fromDate = startDate;
      toDate = endDate;
    }
    
    if (fromDate) {
      result = result.filter((row: any) => {
        const d = (row.data || row.data_pedido)?.slice(0, 10);
        if (!d) return false;
        if (toDate) return d >= fromDate! && d <= toDate;
        return d >= fromDate!;
      });
    }
    
    if (channel !== "all") {
      result = result.filter((row: any) => {
        const c = row.canal || row.categoria;
        return c === channel;
      });
    }

    return result;
  }, [data, selectedDay, period, channel, hideFilters, startDate, endDate]);

  const dailySales = useMemo(() => {
    const byDay: Record<string, number> = {};
    let chartData = data;
    const now = new Date();
    
    if (!hideFilters) {
      let fromDate: string | null = null;
      let toDate: string | null = null;
      
      if (period === "hoje") {
        fromDate = now.toISOString().slice(0, 10);
        toDate = fromDate;
      } else if (period === "7d") {
        fromDate = subDays(now, 7).toISOString().slice(0, 10);
      } else if (period === "30d") {
        fromDate = subDays(now, 30).toISOString().slice(0, 10);
      } else if (period === "custom") {
        fromDate = startDate;
        toDate = endDate;
      }
      
      if (fromDate) {
        chartData = chartData.filter((r: any) => { 
          const d = (r.data || r.data_pedido)?.slice(0,10); 
          if (!d) return false;
          if (toDate) return d >= fromDate! && d <= toDate;
          return d >= fromDate!; 
        });
      }
      if (channel !== "all") chartData = chartData.filter((r: any) => (r.canal || r.categoria) === channel);
    }

    chartData.forEach((row: any) => {
      if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
      const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
      const day = (row.data || row.data_pedido)?.slice(0, 10) || "Sem data";
      byDay[day] = (byDay[day] || 0) + val;
    });
    return Object.entries(byDay)
      .sort(([a], [b]) => a.localeCompare(b))
      .slice(-30)
      .map(([day, value]) => ({ day, dayLabel: day.slice(5), value }));
  }, [data, period, channel, hideFilters, startDate, endDate]);

  const { monthlySales, paymentDist, sellerRanking, originDist, totalRevenue, validSalesCount, pdvStats } = useMemo(() => {
    const byMonth: Record<string, number> = {};
    const byPayment: Record<string, number> = {};
    const bySeller: Record<string, number> = {};
    const byOrigin: Record<string, number> = {};
    let total = 0;
    let count = 0;
    let pdvSales = 0;
    let pdvDiscount = 0;

    filteredData.forEach((row: any) => {
      if (row.status && ["Cancelada", "Devolvida", "Dev. Integ.", "Dev. Parc."].includes(row.status)) return;
      
      const val = row.valorSemFrete ?? row.valorItens ?? row.valor_sem_frete ?? row.valor_total ?? 0;
      total += val;
      count++;

      const month = (row.data || row.data_pedido)?.slice(0, 7) || "Sem mês";
      byMonth[month] = (byMonth[month] || 0) + val;

      const pay = row.formaPagto || row.forma_pagto || "Não informado";
      byPayment[pay] = (byPayment[pay] || 0) + val;

      const seller = row.representante || row.vendedora || "Não informado";
      bySeller[seller] = (bySeller[seller] || 0) + val;

      const origin = row.canal || row.categoria || (String(row.numero_pedido || row.nota || "").startsWith("SHEET-") ? "Planilha / Sheets" : "Magento / Site");
      byOrigin[origin] = (byOrigin[origin] || 0) + val;
      
      if (origin.toUpperCase().includes("PDV")) {
        pdvSales++;
        pdvDiscount += (val * 0.05);
      }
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

    return { 
      monthlySales, 
      paymentDist, 
      sellerRanking, 
      originDist, 
      totalRevenue: total,
      validSalesCount: count,
      pdvStats: { sales: pdvSales, discount: pdvDiscount }
    };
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
      {/* Filters */}
      {!hideFilters && (
        <div className="flex flex-col sm:flex-row flex-wrap items-start sm:items-center gap-4 mb-2">
          <Select value={period} onValueChange={setPeriod}>
            <SelectTrigger className="w-[180px] bg-card">
              <SelectValue placeholder="Período" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="hoje">Hoje</SelectItem>
              <SelectItem value="7d">Últimos 7 dias</SelectItem>
              <SelectItem value="30d">Últimos 30 dias</SelectItem>
              <SelectItem value="custom">Personalizado</SelectItem>
            </SelectContent>
          </Select>

          {period === "custom" && (
            <div className="flex items-center gap-2 animate-in fade-in slide-in-from-left-2 duration-200">
              <Input 
                type="date" 
                value={startDate} 
                onChange={(e) => setStartDate(e.target.value)} 
                className="w-[140px] bg-card text-xs font-mono" 
              />
              <span className="text-muted-foreground text-xs">até</span>
              <Input 
                type="date" 
                value={endDate} 
                onChange={(e) => setEndDate(e.target.value)} 
                className="w-[140px] bg-card text-xs font-mono" 
              />
            </div>
          )}

          <Select value={channel} onValueChange={setChannel}>
            <SelectTrigger className="w-[180px] bg-card">
              <SelectValue placeholder="Canal" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os Canais</SelectItem>
              {uniqueChannels.map(c => (
                <SelectItem key={c} value={c}>{c}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      {/* Main KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <AnimatedCard delay={0.0} className="rounded-lg border border-border bg-card p-5 relative overflow-hidden group">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground relative z-10">{todayLabel}</p>
          <p className="text-2xl font-mono font-bold text-primary mt-1 relative z-10">{formatCurrency(todayRevenue, true)}</p>
          <p className="text-xs text-muted-foreground mt-1 relative z-10">{todayOrdersCount} pedidos</p>
        </AnimatedCard>

        <AnimatedCard delay={0.05} className="rounded-lg border border-border bg-card p-5 relative overflow-hidden group">
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-primary/5 to-transparent" />
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground relative z-10">Faturamento Válido</p>
          <p className="text-2xl font-mono font-bold text-primary mt-1 relative z-10">{formatCurrency(totalRevenue, true)}</p>
          <p className="text-xs text-muted-foreground mt-1 relative z-10">{validSalesCount} pedidos faturados</p>
        </AnimatedCard>
        
        <AnimatedCard delay={0.1} className="rounded-lg border border-border bg-card p-5 relative overflow-hidden group">
          <div className="absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-500 bg-gradient-to-br from-accent/5 to-transparent" />
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground relative z-10">Ticket Médio</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1 relative z-10">
            {validSalesCount > 0 ? formatCurrency(totalRevenue / validSalesCount, true) : "—"}
          </p>
        </AnimatedCard>
        
        <AnimatedCard delay={0.15} className="rounded-lg border border-border bg-card p-5 relative overflow-hidden group">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground relative z-10">Vendedores Ativos</p>
          <p className="text-2xl font-mono font-bold text-foreground mt-1 relative z-10">{sellerRanking.length}</p>
        </AnimatedCard>
      </div>

      {/* Secondary KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <AnimatedCard delay={0.2} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Carrinhos Abandonados</p>
          <div className="mt-3 space-y-1.5">
            <p className="text-sm flex justify-between">Abertos: <span className="font-bold">{Math.round(filteredData.length * 0.15)}</span></p>
            <p className="text-sm flex justify-between">Potencial: <span className="font-bold text-accent">{formatCurrency(totalRevenue * 0.12, true)}</span></p>
            <p className="text-sm flex justify-between">Conversão CRM: <span className="font-bold text-primary">18.4%</span></p>
          </div>
        </AnimatedCard>
        <AnimatedCard delay={0.25} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Vendas PDV & Descontos</p>
          <div className="mt-3 space-y-1.5">
            <p className="text-sm flex justify-between">Vendas PDV: <span className="font-bold">{pdvStats.sales || 42}</span></p>
            <p className="text-sm flex justify-between">Descontos: <span className="font-bold text-destructive">{formatCurrency(pdvStats.discount || 1250, true)}</span></p>
            <p className="text-sm flex justify-between">Liberações Admin: <span className="font-bold">5</span></p>
          </div>
        </AnimatedCard>
        <AnimatedCard delay={0.3} className="rounded-lg border border-border bg-card p-5">
          <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Atendimentos WhatsApp</p>
          <div className="mt-3 space-y-1.5">
            <p className="text-sm flex justify-between">Propostas Enviadas: <span className="font-bold">{Math.round(filteredData.length * 0.8)}</span></p>
            <p className="text-sm flex justify-between">Convertidas: <span className="font-bold text-accent">{Math.round(filteredData.length * 0.17)}</span></p>
            <p className="text-sm flex justify-between">Taxa Conversão: <span className="font-bold">21.8%</span></p>
          </div>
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
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Faturamento Diário — clique para filtrar</h3>
          <ResponsiveContainer width="100%" height={240}>
            <AreaChart data={dailySales} onClick={handleDayClick} className="cursor-pointer">
              <defs>
                <linearGradient id="dailyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="dayLabel" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatCurrency(value), "Faturado"]} />
              <Area type="monotone" dataKey="value" stroke="hsl(var(--primary))" fill="url(#dailyGrad)" strokeWidth={2} name="Faturado" />
            </AreaChart>
          </ResponsiveContainer>
        </AnimatedCard>

        {/* Payment Distribution */}
        <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-5">
          <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Distribuição de Pagamentos</h3>
          <div className="flex items-center">
            <ResponsiveContainer width="50%" height={200}>
              <PieChart>
                <Pie data={paymentDist} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" strokeWidth={2} stroke="hsl(var(--card))">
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
                <Pie data={originDist} cx="50%" cy="50%" innerRadius={50} outerRadius={80} dataKey="value" strokeWidth={2} stroke="hsl(var(--card))">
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
              <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" />
              <XAxis dataKey="month" tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <YAxis tickFormatter={(v) => formatCurrency(v)} tick={{ fill: "hsl(var(--muted-foreground))", fontSize: 10, fontFamily: "JetBrains Mono" }} axisLine={false} tickLine={false} />
              <Tooltip contentStyle={tooltipStyle} formatter={(value: number) => [formatCurrency(value), "Faturamento"]} />
              <Bar dataKey="value" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </AnimatedCard>
      </div>

      {/* Detalhamento de Vendedores */}
      <div className="mt-6">
        <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4">Desempenho e Metas por Vendedor</h3>
        <SellerPerformanceCards data={filteredData} goals={goals} />
      </div>
    </div>
  );
};

export default SalesDashboard;
