import { useState, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Calculator, Loader2, Plus, X, Sparkles, ExternalLink, Tag, Shield, TrendingDown, CheckCircle, AlertTriangle, XCircle, Info } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface FiscalItem {
  id: string;
  sku: string;
  descricao: string;
  valor_prazo: number;
  valor_vista: number;
  valor_promo_vista: number | null;
  valor_promo_prazo: number | null;
  ipi_percent: number;
}

interface GoogleFeedMatch {
  product_id: string;
  title: string;
  price: number;
  sale_price: number | null;
  image_link: string | null;
  link: string | null;
}

interface SimResult {
  ncm_atual: string;
  ncm_atual_correto: boolean;
  ncm_atual_observacao: string;
  ipi_atual_percent: number;
  ii_atual_percent: number;
  valor_ipi_atual: number;
  preco_sem_ipi: number;
  ncm_sugerido: string | null;
  ncm_sugerido_descricao: string;
  ipi_sugerido_percent: number;
  ii_sugerido_percent: number;
  valor_ipi_sugerido: number;
  economia_ipi_unidade: number;
  economia_ii_unidade: number;
  economia_total_unidade: number;
  justificativa: string;
  risco: "BAIXO" | "MEDIO" | "ALTO";
  risco_detalhe: string;
}

interface SkuSlot {
  id: number;
  search: string;
  results: FiscalItem[];
  showDropdown: boolean;
  searching: boolean;
  selected: FiscalItem | null;
  feedMatch: GoogleFeedMatch | null;
  simResult: SimResult | null;
  simulating: boolean;
  desconto: string;
}

const MAX_SLOTS = 5;

const fmt = (v: number | null | undefined) =>
  (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const riscoColor = (r: string) => {
  if (r === "BAIXO") return "text-chart-up";
  if (r === "MEDIO") return "text-yellow-400";
  return "text-chart-down";
};

const RiscoIcon = ({ risco }: { risco: string }) => {
  if (risco === "BAIXO") return <CheckCircle className="w-3.5 h-3.5 text-chart-up" />;
  if (risco === "MEDIO") return <AlertTriangle className="w-3.5 h-3.5 text-yellow-500" />;
  return <XCircle className="w-3.5 h-3.5 text-chart-down" />;
};

const createSlot = (id: number): SkuSlot => ({
  id,
  search: "",
  results: [],
  showDropdown: false,
  searching: false,
  selected: null,
  feedMatch: null,
  simResult: null,
  simulating: false,
  desconto: "",
});

const ComparadorSkus = () => {
  const [slots, setSlots] = useState<SkuSlot[]>([createSlot(1), createSlot(2)]);
  const [condicao, setCondicao] = useState<"vista" | "prazo">("vista");
  const [simulatingAll, setSimulatingAll] = useState(false);
  const [previewSlot, setPreviewSlot] = useState<number | null>(null);

  const updateSlot = (id: number, patch: Partial<SkuSlot>) => {
    setSlots((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const addSlot = () => {
    if (slots.length >= MAX_SLOTS) return;
    setSlots((prev) => [...prev, createSlot(Date.now())]);
  };

  const removeSlot = (id: number) => {
    if (slots.length <= 2) return;
    setSlots((prev) => prev.filter((s) => s.id !== id));
  };

  const searchProducts = useCallback(async (slotId: number, term: string) => {
    if (term.length < 2) {
      updateSlot(slotId, { results: [], showDropdown: false });
      return;
    }
    updateSlot(slotId, { searching: true });
    const { data } = await supabase
      .from("fiscal_items")
      .select("id, sku, descricao, valor_prazo, valor_vista, valor_promo_vista, valor_promo_prazo, ipi_percent")
      .or(`sku.ilike.%${term}%,descricao.ilike.%${term}%`)
      .limit(8);
    updateSlot(slotId, { results: (data as FiscalItem[]) || [], showDropdown: true, searching: false });
  }, []);

  const selectProduct = async (slotId: number, item: FiscalItem) => {
    updateSlot(slotId, {
      selected: item,
      search: `${item.sku} - ${item.descricao}`,
      showDropdown: false,
      simResult: null,
    });

    const { data: exactMatch } = await supabase
      .from("google_feed_products")
      .select("product_id, title, price, sale_price, image_link, link")
      .eq("product_id", item.sku)
      .limit(1);

    let feedData = exactMatch;
    if (!exactMatch?.length) {
      const { data: fuzzy } = await supabase
        .from("google_feed_products")
        .select("product_id, title, price, sale_price, image_link, link")
        .or(`product_id.ilike.%${item.sku}%,title.ilike.%${item.sku}%`)
        .limit(1);
      feedData = fuzzy;
    }

    if (feedData?.length) {
      updateSlot(slotId, { feedMatch: feedData[0] as GoogleFeedMatch });
    }
  };

  const getEffectivePrice = (slot: SkuSlot) => {
    if (!slot.selected) return 0;
    const item = slot.selected;
    const fm = slot.feedMatch;
    const fp = fm?.price && fm.price > 0 ? fm.price : null;
    const fs = fm?.sale_price && fm.sale_price > 0 ? fm.sale_price : null;
    let base: number;
    if (condicao === "vista") {
      base = fs ?? (item.valor_promo_vista && item.valor_promo_vista > 0 ? item.valor_promo_vista : (fp ?? item.valor_vista));
    } else {
      base = fp ?? (item.valor_promo_prazo && item.valor_promo_prazo > 0 ? item.valor_promo_prazo : item.valor_prazo);
    }
    const d = parseFloat((slot.desconto || "").replace(",", ".")) || 0;
    if (d > 0 && d < 100) base = base * (1 - d / 100);
    return base;
  };

  const simulateAll = async () => {
    const activeSlots = slots.filter((s) => s.selected);
    if (activeSlots.length === 0) {
      toast.error("Selecione pelo menos um produto");
      return;
    }
    setSimulatingAll(true);

    const promises = activeSlots.map(async (slot) => {
      updateSlot(slot.id, { simulating: true, simResult: null });
      try {
        const item = slot.selected!;
        const fm = slot.feedMatch;
        const fp = fm?.price && fm.price > 0 ? fm.price : null;
        const fs = fm?.sale_price && fm.sale_price > 0 ? fm.sale_price : null;
        const hasVpv = item.valor_promo_vista && item.valor_promo_vista > 0;
        const hasVpp = item.valor_promo_prazo && item.valor_promo_prazo > 0;

        const vistaBase = fs ?? (hasVpv ? item.valor_promo_vista! : (fp ?? item.valor_vista));
        const prazoBase = fp ?? (hasVpp ? item.valor_promo_prazo! : item.valor_prazo);
        const d = parseFloat((slot.desconto || "").replace(",", ".")) || 0;
        const factor = d > 0 && d < 100 ? (1 - d / 100) : 1;
        const vistaPrice = +(vistaBase * factor).toFixed(2);
        const prazoPrice = +(prazoBase * factor).toFixed(2);

        const { data, error } = await supabase.functions.invoke("simulate-ipi", {
          body: {
            sku: item.sku,
            descricao: item.descricao,
            ipiPercent: item.ipi_percent,
            valorVista: vistaPrice,
            valorPrazo: prazoPrice,
            condicao,
          },
        });
        if (error) throw error;
        if (data?.error && !data.ncm_atual) throw new Error(data.error);
        updateSlot(slot.id, { simResult: data, simulating: false });
      } catch (e: any) {
        toast.error(`Erro no SKU ${slot.selected?.sku}: ${e.message}`);
        updateSlot(slot.id, { simulating: false });
      }
    });

    await Promise.all(promises);
    setSimulatingAll(false);
  };

  const activeSlots = slots.filter((s) => s.selected);
  const hasResults = slots.some((s) => s.simResult);
  const previewData = previewSlot !== null ? slots.find((s) => s.id === previewSlot) : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 bg-secondary/30 rounded-xl border border-border shadow-inner">
        <div className="flex items-center gap-4">
          <div className="p-3.5 rounded-xl bg-primary shadow-lg shadow-primary/20">
            <Calculator className="w-8 h-8 text-white" />
          </div>
          <div>
            <h2 className="text-2xl font-mono font-black text-foreground tracking-tighter uppercase">Comparador Multi-SKU</h2>
            <p className="text-xs text-primary font-mono font-bold tracking-widest flex items-center gap-1">
              <Sparkles className="w-3 h-3" /> ANÁLISE DE PERFORMANCE FISCAL COM IA
            </p>
          </div>
        </div>
        
        {/* Condition toggle moved inside header for better layout */}
        <div className="flex items-center gap-3 bg-background/50 p-1.5 rounded-lg border border-border">
          <span className="hidden lg:inline text-[10px] font-mono uppercase text-muted-foreground font-bold px-2">Pagamento:</span>
          <div className="flex gap-1">
            {(["vista", "prazo"] as const).map((k) => (
              <button key={k} onClick={() => setCondicao(k)}
                className={`px-4 py-2 rounded-md text-xs font-mono font-bold transition-all uppercase tracking-widest ${condicao === k ? "bg-primary text-white shadow-md" : "text-muted-foreground hover:text-foreground hover:bg-secondary"}`}>
                {k === "vista" ? "À Vista" : "À Prazo"}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* SKU slots */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {slots.map((slot, idx) => (
          <AnimatedCard key={slot.id} delay={idx * 0.05} hover={false}
            className={`rounded-xl border shadow-sm p-6 relative overflow-hidden ${slot.selected ? "border-primary/40 bg-primary/[0.03]" : "border-border bg-card"}`}>
            
            {/* Background design element */}
            {slot.selected && (
              <div className="absolute top-0 right-0 w-32 h-32 bg-primary/5 rounded-full -mr-16 -mt-16 blur-3xl pointer-events-none" />
            )}

            <div className="flex items-center justify-between mb-4 relative z-10">
              <span className="text-[10px] font-mono text-muted-foreground font-bold uppercase tracking-wider bg-secondary px-2 py-0.5 rounded">SKU {idx + 1}</span>
              {slots.length > 2 && (
                <button onClick={() => removeSlot(slot.id)} className="p-1.5 rounded-full hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition-colors">
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="relative z-10 mb-4">
              <input type="text" value={slot.search}
                onChange={(e) => {
                  updateSlot(slot.id, { search: e.target.value, selected: null, simResult: null });
                  const val = e.target.value;
                  setTimeout(() => {
                    if (val.trim().length >= 2) searchProducts(slot.id, val);
                  }, 300);
                }}
                onFocus={() => slot.results.length > 0 && updateSlot(slot.id, { showDropdown: true })}
                placeholder="Digite SKU ou Nome do produto..."
                className="w-full px-4 py-2.5 bg-secondary/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all shadow-inner" />
              {slot.searching && <Loader2 className="absolute right-2 top-1/2 -translate-y-1/2 w-3 h-3 text-primary animate-spin" />}
              <AnimatePresence>
                {slot.showDropdown && slot.results.length > 0 && (
                  <motion.div initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
                    className="absolute z-50 left-0 right-0 top-full mt-2 bg-card border border-border rounded-xl shadow-2xl max-h-64 overflow-y-auto backdrop-blur-md">
                    {slot.results.map((item) => (
                      <button key={item.id} onClick={() => selectProduct(slot.id, item)}
                        className="w-full flex flex-col gap-1 px-4 py-3 hover:bg-primary/5 transition-all text-left border-b border-border/50 last:border-0 group">
                        <span className="text-sm font-mono text-primary font-black group-hover:translate-x-1 transition-transform">{item.sku}</span>
                        <span className="text-xs text-muted-foreground line-clamp-1">{item.descricao}</span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Selected product mini card */}
            {slot.selected && (
              <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mt-2 space-y-4 relative z-10">
                {slot.feedMatch?.image_link && (
                  <button onClick={() => setPreviewSlot(slot.id)} className="w-full group overflow-hidden rounded-xl border border-border bg-white p-2 transition-all hover:shadow-md">
                    <img src={slot.feedMatch.image_link} alt={slot.selected.descricao}
                      className="w-full h-32 object-contain group-hover:scale-105 transition-transform duration-300" />
                  </button>
                )}
                
                <div className="space-y-1">
                  <p className="text-sm text-foreground font-bold leading-tight line-clamp-2 min-h-[2.5rem]">{slot.selected.descricao}</p>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-xl bg-background/50 border border-border/50 text-center shadow-sm">
                    <p className="text-[10px] font-mono text-muted-foreground uppercase mb-1">IPI</p>
                    <p className="text-lg font-mono font-bold text-foreground">{slot.selected.ipi_percent}%</p>
                  </div>
                  <div className="p-3 rounded-xl bg-primary/10 border border-primary/20 text-center shadow-sm">
                    <p className="text-[10px] font-mono text-primary uppercase mb-1">Preço Final</p>
                    <p className="text-lg font-mono font-bold text-primary">{fmt(getEffectivePrice(slot))}</p>
                  </div>
                </div>

                <div className="bg-background/40 p-3 rounded-xl border border-border/40">
                  <label className="text-[10px] font-mono uppercase text-muted-foreground font-bold block mb-2">Desconto Adicional (%)</label>
                  <div className="relative">
                    <input type="text" inputMode="decimal" value={slot.desconto}
                      onChange={(e) => updateSlot(slot.id, { desconto: e.target.value, simResult: null })}
                      placeholder="0"
                      className={`w-full px-3 py-2 pr-8 border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary/20 transition-all ${slot.desconto ? "bg-chart-up/5 border-chart-up/30 text-chart-up font-bold" : "bg-secondary/30 border-border text-foreground"}`} />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">%</span>
                  </div>
                </div>

                {/* Reverse calc mini */}
                <div className="p-4 rounded-xl bg-primary/5 border border-primary/10 space-y-2 shadow-inner">
                  <p className="text-[10px] font-mono text-primary font-black tracking-widest uppercase">ENGENHARIA REVERSA</p>
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Preço Líquido</span>
                      <span className="text-foreground font-bold">{fmt(getEffectivePrice(slot) / (1 + slot.selected.ipi_percent / 100))}</span>
                    </div>
                    <div className="flex justify-between text-xs font-mono">
                      <span className="text-muted-foreground">Valor IPI</span>
                      <span className="text-foreground font-bold">{fmt(getEffectivePrice(slot) - getEffectivePrice(slot) / (1 + slot.selected.ipi_percent / 100))}</span>
                    </div>
                  </div>
                </div>

                {/* Simulation result mini */}
                {slot.simulating && (
                  <div className="flex flex-col items-center justify-center py-6 gap-2 bg-primary/[0.02] rounded-xl border border-dashed border-primary/20">
                    <Loader2 className="w-8 h-8 text-primary animate-spin" />
                    <span className="text-xs font-mono text-primary animate-pulse">Consultando IA...</span>
                  </div>
                )}
                {slot.simResult && (
                  <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} className="space-y-3">
                    <div className="flex items-center justify-center py-2 px-3 bg-secondary/50 rounded-full border border-border w-fit mx-auto">
                      <RiscoIcon risco={slot.simResult.risco} />
                      <span className={`text-xs font-mono font-black ml-2 ${riscoColor(slot.simResult.risco)}`}>
                        RISCO {slot.simResult.risco}
                      </span>
                    </div>
                    
                    <div className="p-4 rounded-xl bg-card border border-border shadow-sm space-y-2">
                      <div className="flex justify-between items-center text-xs font-mono">
                        <span className="text-muted-foreground uppercase">NCM ATUAL</span>
                        <span className="text-foreground font-black bg-secondary px-2 py-0.5 rounded">{slot.simResult.ncm_atual}</span>
                      </div>
                      <div className="flex justify-between items-center text-xs font-mono">
                        <span className="text-muted-foreground uppercase">IPI ATUAL</span>
                        <span className="text-foreground font-bold">{slot.simResult.ipi_atual_percent}%</span>
                      </div>
                      
                      {slot.simResult.ncm_sugerido && slot.simResult.ncm_sugerido !== slot.simResult.ncm_atual && (
                        <div className="pt-2 mt-2 border-t border-dashed border-border">
                          <div className="flex justify-between items-center text-xs font-mono text-primary font-bold mb-1">
                            <span className="uppercase">NCM SUGERIDO</span>
                            <span className="bg-primary/10 px-2 py-0.5 rounded">{slot.simResult.ncm_sugerido}</span>
                          </div>
                          <div className="flex justify-between items-center text-xs font-mono">
                            <span className="text-muted-foreground uppercase">IPI SUGERIDO</span>
                            <span className="text-chart-up font-black text-sm">{slot.simResult.ipi_sugerido_percent}%</span>
                          </div>
                        </div>
                      )}
                    </div>

                    {slot.simResult.economia_total_unidade > 0 && (
                      <div className="p-4 rounded-xl bg-chart-up/10 border-2 border-chart-up/30 text-center shadow-md transform hover:scale-[1.02] transition-transform">
                        <p className="text-[10px] font-mono text-chart-up font-black tracking-widest uppercase mb-1">ECONOMIA ESTIMADA</p>
                        <p className="text-2xl font-mono font-black text-chart-up">{fmt(slot.simResult.economia_total_unidade)}</p>
                        <p className="text-[10px] text-chart-up/70 font-mono">por unidade</p>
                      </div>
                    )}
                  </motion.div>
                )}
              </motion.div>
            )}
          </AnimatedCard>
        ))}

        {slots.length < MAX_SLOTS && (
          <button onClick={addSlot}
            className="rounded-xl border-2 border-dashed border-border bg-secondary/20 p-8 flex flex-col items-center justify-center gap-3 hover:border-primary/40 hover:bg-primary/[0.05] hover:text-primary transition-all group min-h-[300px]">
            <div className="p-4 rounded-full bg-background border border-border group-hover:border-primary/30 group-hover:scale-110 transition-all shadow-sm">
              <Plus className="w-8 h-8 text-muted-foreground group-hover:text-primary" />
            </div>
            <span className="text-xs font-mono text-muted-foreground font-black uppercase tracking-widest group-hover:text-primary">ADICIONAR SKU</span>
          </button>
        )}
      </div>

      {/* Simulate All button */}
      <button onClick={simulateAll} disabled={activeSlots.length === 0 || simulatingAll}
        className="w-full px-6 py-5 rounded-xl bg-primary text-primary-foreground font-mono text-base font-black hover:bg-primary/90 transition-all shadow-lg hover:shadow-primary/20 hover:-translate-y-0.5 active:translate-y-0 disabled:opacity-50 disabled:translate-y-0 flex items-center justify-center gap-3 uppercase tracking-widest">
        {simulatingAll ? <Loader2 className="w-6 h-6 animate-spin" /> : <Sparkles className="w-6 h-6" />}
        ANALISAR {activeSlots.length} PRODUTO{activeSlots.length !== 1 ? "S" : ""} COM IA
      </button>

      {/* Comparison table when results exist */}
      <AnimatePresence>
        {hasResults && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}>
            <AnimatedCard delay={0.1} hover={false} className="rounded-xl border border-border bg-card p-8 overflow-x-auto shadow-lg backdrop-blur-sm">
              <div className="flex items-center gap-3 mb-6">
                <div className="p-2 bg-primary/10 rounded-lg">
                  <Shield className="w-5 h-5 text-primary" />
                </div>
                <span className="text-base font-mono font-black text-foreground uppercase tracking-widest">Tabela Comparativa de Inteligência</span>
              </div>
              <table className="w-full text-xs font-mono">
                <thead>
                  <tr className="border-b-2 border-border/50">
                    <th className="text-left py-4 px-4 text-muted-foreground text-[10px] uppercase font-black tracking-widest">Métrica Analisada</th>
                    {slots.filter((s) => s.simResult).map((slot, i) => (
                      <th key={slot.id} className="text-center py-4 px-4 text-primary text-xs uppercase min-w-[160px] font-black tracking-widest bg-primary/5 rounded-t-lg">
                        {slot.selected?.sku}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/30">
                  {[
                    { label: "Preço Final", getValue: (s: SkuSlot) => fmt(getEffectivePrice(s)) },
                    { label: "Base (sem IPI)", getValue: (s: SkuSlot) => fmt(s.simResult!.preco_sem_ipi) },
                    { label: "IPI Embutido", getValue: (s: SkuSlot) => fmt(s.simResult!.valor_ipi_atual) },
                    { label: "NCM Atual", getValue: (s: SkuSlot) => s.simResult!.ncm_atual },
                    { label: "IPI Atual", getValue: (s: SkuSlot) => `${s.simResult!.ipi_atual_percent}%` },
                    { label: "II Atual", getValue: (s: SkuSlot) => `${s.simResult!.ii_atual_percent}%` },
                    { label: "NCM Sugerido", getValue: (s: SkuSlot) => s.simResult!.ncm_sugerido || "—" },
                    { label: "IPI Sugerido", getValue: (s: SkuSlot) => s.simResult!.ncm_sugerido ? `${s.simResult!.ipi_sugerido_percent}%` : "—" },
                    { label: "Economia/Unid.", getValue: (s: SkuSlot) => s.simResult!.economia_total_unidade > 0 ? fmt(s.simResult!.economia_total_unidade) : "—", highlight: true },
                    { label: "Nível de Risco", getValue: (s: SkuSlot) => s.simResult!.risco, isRisco: true },
                  ].map((row) => (
                    <tr key={row.label} className="group hover:bg-primary/[0.02] transition-colors">
                      <td className="py-4 px-4 text-muted-foreground text-[10px] uppercase font-bold tracking-wider">{row.label}</td>
                      {slots.filter((s) => s.simResult).map((slot) => (
                        <td key={slot.id} className={`py-4 px-4 text-center font-mono font-black text-sm ${
                          (row as any).highlight ? "text-chart-up bg-chart-up/[0.03]" :
                          (row as any).isRisco ? riscoColor(slot.simResult!.risco) + " bg-secondary/20" :
                          "text-foreground"
                        }`}>
                          {(row as any).isRisco ? (
                            <span className="inline-flex items-center gap-2 justify-center">
                              <RiscoIcon risco={slot.simResult!.risco} />
                              {row.getValue(slot)}
                            </span>
                          ) : row.getValue(slot)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </AnimatedCard>

            {/* Total savings */}
            {(() => {
              const totalEconomia = slots
                .filter((s) => s.simResult && s.simResult.economia_total_unidade > 0)
                .reduce((sum, s) => sum + s.simResult!.economia_total_unidade, 0);
              if (totalEconomia <= 0) return null;
              return (
                <div className="rounded-xl bg-gradient-to-r from-chart-up to-emerald-600 p-8 flex flex-col sm:flex-row items-center justify-between mt-8 shadow-xl border border-emerald-400/20 gap-6">
                  <div className="flex items-center gap-5">
                    <div className="p-3 bg-white/20 rounded-full backdrop-blur-sm border border-white/30">
                      <TrendingDown className="w-8 h-8 text-white" />
                    </div>
                    <div>
                      <h3 className="text-xl font-black text-white font-mono tracking-tight uppercase">ECONOMIA TOTAL IDENTIFICADA</h3>
                      <p className="text-sm text-white/90 font-mono">Soma das reduções tributárias de todos os SKUs analisados</p>
                    </div>
                  </div>
                  <p className="text-4xl sm:text-5xl font-mono font-black text-white drop-shadow-lg">{fmt(totalEconomia)}</p>
                </div>
              );
            })()}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Preview Dialog */}
      <Dialog open={previewSlot !== null} onOpenChange={() => setPreviewSlot(null)}>
        <DialogContent className="max-w-3xl w-[95vw] p-0 overflow-hidden">
          <DialogHeader className="p-4 pb-2 border-b border-border">
            <DialogTitle className="text-xs font-mono text-muted-foreground flex items-center gap-1">
              <span>Produto / </span>
              <span className="text-primary">{previewData?.selected?.sku}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="flex items-center justify-center bg-secondary/30 rounded-lg border border-border p-4 min-h-[250px]">
              {previewData?.feedMatch?.image_link ? (
                <img src={previewData.feedMatch.image_link} alt={previewData.selected?.descricao || ""}
                  className="max-h-[300px] max-w-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <Tag className="w-10 h-10" />
                  <p className="text-sm font-mono">Sem imagem</p>
                </div>
              )}
            </div>
            <div className="flex flex-col gap-3">
              <h2 className="text-lg font-bold text-foreground leading-snug">{previewData?.feedMatch?.title || previewData?.selected?.descricao}</h2>
              {previewData?.feedMatch && (
                <div className="space-y-1">
                  {previewData.feedMatch.sale_price && previewData.feedMatch.sale_price > 0 && (
                    <p className="text-sm text-muted-foreground">De: <span className="line-through">{fmt(previewData.feedMatch.price)}</span></p>
                  )}
                  <p className="text-2xl font-bold text-chart-up font-mono">
                    {fmt(previewData.feedMatch.sale_price && previewData.feedMatch.sale_price > 0 ? previewData.feedMatch.sale_price : previewData.feedMatch.price)}
                  </p>
                </div>
              )}
              {previewData?.selected && (
                <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-1">
                  <p className="text-[10px] font-mono text-primary font-bold uppercase">Engenharia Reversa</p>
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Base (sem IPI)</span>
                    <span className="text-foreground font-bold">{fmt(getEffectivePrice(previewData) / (1 + previewData.selected.ipi_percent / 100))}</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">IPI ({previewData.selected.ipi_percent}%)</span>
                    <span className="text-foreground font-bold">{fmt(getEffectivePrice(previewData) - getEffectivePrice(previewData) / (1 + previewData.selected.ipi_percent / 100))}</span>
                  </div>
                </div>
              )}
              {previewData?.feedMatch?.link && (
                <a href={previewData.feedMatch.link} target="_blank" rel="noopener noreferrer"
                  onClick={() => setPreviewSlot(null)}
                  className="mt-2 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-chart-up text-white text-sm font-bold hover:bg-chart-up/90 transition-colors w-full">
                  <ExternalLink className="w-4 h-4" /> Ver no Site
                </a>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default ComparadorSkus;
