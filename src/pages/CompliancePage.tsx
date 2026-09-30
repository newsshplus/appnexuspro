import { useState, useEffect } from "react";
import { AnimatedPage, AnimatedCard } from "@/components/AnimatedComponents";
import { DashboardHeader } from "@/components/DashboardHeader";
import { supabase } from "@/integrations/supabase/client";
import { Shield, CheckCircle, AlertTriangle, XCircle, Search, BarChart3, FileText } from "lucide-react";

interface ComplianceItem {
  sku: string;
  descricao: string;
  ncm: string | null;
  ipi_percent: number | null;
  hasNcm: boolean;
  hasValidIpi: boolean;
  hasDescription: boolean;
  score: number;
  status: "compliant" | "warning" | "critical";
}

const CompliancePage = () => {
  const [items, setItems] = useState<ComplianceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [filter, setFilter] = useState<"all" | "compliant" | "warning" | "critical">("all");
  const [stats, setStats] = useState({ total: 0, compliant: 0, warning: 0, critical: 0, avgScore: 0 });

  useEffect(() => {
    loadCompliance();
  }, []);

  const loadCompliance = async () => {
    setLoading(true);
    const { data } = await supabase
      .from("fiscal_items")
      .select("sku, descricao, ncm, ipi_percent");

    if (data) {
      const complianceItems: ComplianceItem[] = data.map(item => {
        const hasNcm = !!item.ncm && item.ncm.length >= 6;
        const hasValidIpi = item.ipi_percent != null && item.ipi_percent >= 0;
        const hasDescription = !!item.descricao && item.descricao.length > 5;

        let score = 0;
        if (hasNcm) score += 40;
        if (hasValidIpi) score += 30;
        if (hasDescription) score += 30;

        const status: ComplianceItem["status"] = score >= 80 ? "compliant" : score >= 50 ? "warning" : "critical";

        return { sku: item.sku, descricao: item.descricao, ncm: item.ncm, ipi_percent: item.ipi_percent, hasNcm, hasValidIpi, hasDescription, score, status };
      });

      const compliant = complianceItems.filter(i => i.status === "compliant").length;
      const warning = complianceItems.filter(i => i.status === "warning").length;
      const critical = complianceItems.filter(i => i.status === "critical").length;
      const avgScore = complianceItems.length > 0 ? complianceItems.reduce((s, i) => s + i.score, 0) / complianceItems.length : 0;

      setStats({ total: complianceItems.length, compliant, warning, critical, avgScore });
      setItems(complianceItems);
    }
    setLoading(false);
  };

  const filtered = items.filter(i => {
    if (filter !== "all" && i.status !== filter) return false;
    if (searchTerm) {
      const q = searchTerm.toLowerCase();
      return i.sku.toLowerCase().includes(q) || i.descricao.toLowerCase().includes(q);
    }
    return true;
  }).slice(0, 500);

  const statusConfig = {
    compliant: { icon: <CheckCircle className="w-4 h-4 text-chart-up" />, label: "CONFORME", style: "bg-chart-up/10 text-chart-up border-chart-up/20" },
    warning: { icon: <AlertTriangle className="w-4 h-4 text-yellow-400" />, label: "ATENÇÃO", style: "bg-yellow-400/10 text-yellow-400 border-yellow-400/20" },
    critical: { icon: <XCircle className="w-4 h-4 text-chart-down" />, label: "CRÍTICO", style: "bg-chart-down/10 text-chart-down border-chart-down/20" },
  };

  return (
    <div className="min-h-screen bg-background">
      <main className="p-3 sm:p-6 lg:p-8 overflow-auto">
        <AnimatedPage>
          <DashboardHeader title="Compliance" subtitle="Monitoramento de conformidade fiscal" />

          <div className="space-y-6">
            {/* KPIs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <AnimatedCard delay={0.05} className="rounded-lg border border-border bg-card p-5">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Score Médio</span>
                  <div className="p-2 rounded-md bg-primary/10"><BarChart3 className="w-4 h-4 text-primary" /></div>
                </div>
                <div className="text-3xl font-mono font-bold text-foreground">{stats.avgScore.toFixed(0)}%</div>
                <div className="mt-2 h-2 rounded-full bg-secondary">
                  <div className={`h-full rounded-full transition-all ${stats.avgScore >= 80 ? "bg-chart-up" : stats.avgScore >= 50 ? "bg-yellow-400" : "bg-chart-down"}`} style={{ width: `${stats.avgScore}%` }} />
                </div>
              </AnimatedCard>
              {[
                { title: "Conformes", value: stats.compliant, color: "text-chart-up", icon: <CheckCircle className="w-4 h-4" /> },
                { title: "Atenção", value: stats.warning, color: "text-yellow-400", icon: <AlertTriangle className="w-4 h-4" /> },
                { title: "Críticos", value: stats.critical, color: "text-chart-down", icon: <XCircle className="w-4 h-4" /> },
              ].map((kpi, i) => (
                <AnimatedCard key={kpi.title} delay={(i + 1) * 0.08} className="rounded-lg border border-border bg-card p-5">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-mono uppercase tracking-widest text-muted-foreground">{kpi.title}</span>
                    <div className={`p-2 rounded-md bg-primary/10 ${kpi.color}`}>{kpi.icon}</div>
                  </div>
                  <div className="text-2xl font-mono font-bold text-foreground">{kpi.value.toLocaleString("pt-BR")}</div>
                  <p className="text-[10px] font-mono text-muted-foreground mt-1">{stats.total > 0 ? ((kpi.value / stats.total) * 100).toFixed(1) : 0}% do total</p>
                </AnimatedCard>
              ))}
            </div>

            {/* Compliance Criteria */}
            <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-5">
              <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                <Shield className="w-4 h-4 text-primary" /> Critérios de Conformidade
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { label: "NCM Cadastrado", desc: "SKU possui NCM válido (≥6 dígitos)", weight: "40 pts" },
                  { label: "IPI Definido", desc: "Alíquota IPI informada e ≥ 0", weight: "30 pts" },
                  { label: "Descrição Completa", desc: "Descrição com mais de 5 caracteres", weight: "30 pts" },
                ].map(c => (
                  <div key={c.label} className="p-3 rounded-lg bg-secondary/50 border border-border">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-mono font-bold text-foreground">{c.label}</span>
                      <span className="text-[10px] font-mono text-primary">{c.weight}</span>
                    </div>
                    <p className="text-[10px] text-muted-foreground">{c.desc}</p>
                  </div>
                ))}
              </div>
            </AnimatedCard>

            {/* Items List */}
            <AnimatedCard delay={0.2} hover={false} className="rounded-lg border border-border bg-card p-5">
              <div className="flex items-center gap-3 mb-4 flex-wrap">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                  <input type="text" placeholder="Buscar SKU ou descrição..."
                    value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                    className="w-full pl-10 pr-4 py-2 bg-secondary border border-border rounded-md text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary" />
                </div>
                <div className="flex gap-1">
                  {(["all", "compliant", "warning", "critical"] as const).map(f => (
                    <button key={f} onClick={() => setFilter(f)}
                      className={`px-3 py-1.5 rounded-md text-xs font-mono transition-colors ${
                        filter === f ? "bg-primary/10 text-primary border border-primary/20" : "bg-secondary text-muted-foreground hover:text-foreground border border-transparent"
                      }`}>
                      {f === "all" ? "Todos" : f === "compliant" ? "Conformes" : f === "warning" ? "Atenção" : "Críticos"}
                    </button>
                  ))}
                </div>
              </div>

              {loading ? (
                <div className="flex items-center justify-center py-16">
                  <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border">
                        {["SKU", "Descrição", "NCM", "IPI", "Score", "Status", "Checklist"].map(h => (
                          <th key={h} className="text-left py-3 px-2 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filtered.map(item => {
                        const cfg = statusConfig[item.status];
                        return (
                          <tr key={item.sku} className="border-b border-border/50 hover:bg-secondary/50 transition-colors">
                            <td className="py-3 px-2 text-xs font-mono text-muted-foreground">#{item.sku}</td>
                            <td className="py-3 px-2 text-xs text-foreground max-w-[200px] truncate">{item.descricao}</td>
                            <td className="py-3 px-2 text-xs font-mono text-primary">{item.ncm || "—"}</td>
                            <td className="py-3 px-2 text-xs font-mono text-foreground">{item.ipi_percent ?? "—"}%</td>
                            <td className="py-3 px-2">
                              <div className="flex items-center gap-2">
                                <div className="w-12 h-1.5 rounded-full bg-secondary">
                                  <div className={`h-full rounded-full ${item.score >= 80 ? "bg-chart-up" : item.score >= 50 ? "bg-yellow-400" : "bg-chart-down"}`} style={{ width: `${item.score}%` }} />
                                </div>
                                <span className="text-[10px] font-mono text-muted-foreground">{item.score}%</span>
                              </div>
                            </td>
                            <td className="py-3 px-2">
                              <span className={`px-2 py-0.5 rounded text-[10px] font-mono border ${cfg.style}`}>{cfg.label}</span>
                            </td>
                            <td className="py-3 px-2">
                              <div className="flex gap-1">
                                <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] ${item.hasNcm ? "bg-chart-up/10 text-chart-up" : "bg-chart-down/10 text-chart-down"}`}>
                                  {item.hasNcm ? "✓" : "✗"}
                                </span>
                                <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] ${item.hasValidIpi ? "bg-chart-up/10 text-chart-up" : "bg-chart-down/10 text-chart-down"}`}>
                                  {item.hasValidIpi ? "✓" : "✗"}
                                </span>
                                <span className={`w-5 h-5 rounded flex items-center justify-center text-[10px] ${item.hasDescription ? "bg-chart-up/10 text-chart-up" : "bg-chart-down/10 text-chart-down"}`}>
                                  {item.hasDescription ? "✓" : "✗"}
                                </span>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                  <p className="text-[10px] font-mono text-muted-foreground mt-3">Exibindo {filtered.length} de {items.length} itens</p>
                </div>
              )}
            </AnimatedCard>
          </div>
        </AnimatedPage>
      </main>
    </div>
  );
};

export default CompliancePage;
