import { useState, useEffect, useCallback } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Calculator, Loader2, TrendingDown, Shield, Info, Sparkles, CreditCard, Banknote, Tag, Calendar, CheckCircle, AlertTriangle, XCircle, ExternalLink } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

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
  sale_price_effective_date_start: string | null;
  sale_price_effective_date_end: string | null;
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

const SimuladorIpi = () => {
  const [search, setSearch] = useState("");
  const [results, setResults] = useState<FiscalItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [showDropdown, setShowDropdown] = useState(false);
  const [selected, setSelected] = useState<FiscalItem | null>(null);
  const [condicao, setCondicao] = useState<"vista" | "prazo">("vista");
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState<SimResult | null>(null);
  const [feedMatch, setFeedMatch] = useState<GoogleFeedMatch | null>(null);
  const [manualPreco, setManualPreco] = useState<string>("");
  const [manualIpi, setManualIpi] = useState<string>("");
  const [manualDesconto, setManualDesconto] = useState<string>("");
  const [showProductPreview, setShowProductPreview] = useState(false);

  const searchProducts = useCallback(async (term: string) => {
    if (term.length < 2) { setResults([]); return; }
    setSearching(true);
    const { data } = await supabase
      .from("fiscal_items")
      .select("id, sku, descricao, valor_prazo, valor_vista, valor_promo_vista, valor_promo_prazo, ipi_percent")
      .or(`sku.ilike.%${term}%,descricao.ilike.%${term}%`)
      .limit(10);
    setResults((data as FiscalItem[]) || []);
    setShowDropdown(true);
    setSearching(false);
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { if (search.trim().length >= 2) searchProducts(search); }, 300);
    return () => clearTimeout(t);
  }, [search, searchProducts]);

  const selectProduct = async (item: FiscalItem) => {
    setSelected(item);
    setSearch(`${item.sku} - ${item.descricao}`);
    setShowDropdown(false);
    setSimResult(null);
    setFeedMatch(null);
    setManualPreco("");
    setManualIpi("");

    let feedData: any[] | null = null;
    const { data: exactMatch } = await supabase
      .from("google_feed_products")
      .select("product_id, title, price, sale_price, image_link, link, sale_price_effective_date_start, sale_price_effective_date_end")
      .eq("product_id", item.sku)
      .limit(1);
    
    if (exactMatch?.length) {
      feedData = exactMatch;
    } else {
      const { data: fuzzyMatch } = await supabase
        .from("google_feed_products")
        .select("product_id, title, price, sale_price, image_link, link, sale_price_effective_date_start, sale_price_effective_date_end")
        .or(`product_id.ilike.%${item.sku}%,title.ilike.%${item.sku}%`)
        .limit(1);
      feedData = fuzzyMatch;
    }

    if (feedData?.length) {
      setFeedMatch(feedData[0] as GoogleFeedMatch);
    }
  };

  const handleSimulate = async () => {
    if (!selected) return;
    setSimulating(true);
    setSimResult(null);
    try {
      const manualPrecoNum = manualPreco ? parseFloat(manualPreco.replace(",", ".")) : null;
      const manualIpiNum = manualIpi ? parseFloat(manualIpi.replace(",", ".")) : null;
      const descontoNum = manualDesconto ? parseFloat(manualDesconto.replace(",", ".")) : 0;
      const descontoFactor = descontoNum > 0 && descontoNum < 100 ? (1 - descontoNum / 100) : 1;
      
      const fp = feedMatch?.price && feedMatch.price > 0 ? feedMatch.price : null;
      const fs = feedMatch?.sale_price && feedMatch.sale_price > 0 ? feedMatch.sale_price : null;
      const hasVpv = selected.valor_promo_vista && selected.valor_promo_vista > 0 && selected.valor_promo_vista <= selected.valor_vista * 2;
      const hasVpp = selected.valor_promo_prazo && selected.valor_promo_prazo > 0 && selected.valor_promo_prazo <= selected.valor_prazo * 2;

      const vistaBase = manualPrecoNum ?? fs ?? (hasVpv ? selected.valor_promo_vista! : (fp ?? selected.valor_vista));
      const prazoBase = manualPrecoNum ?? fp ?? (hasVpp ? selected.valor_promo_prazo! : selected.valor_prazo);
      const vistaPrice = +(vistaBase * descontoFactor).toFixed(2);
      const prazoPrice = +(prazoBase * descontoFactor).toFixed(2);
      const ipiToUse = manualIpiNum ?? selected.ipi_percent;
      
      const { data, error } = await supabase.functions.invoke("simulate-ipi", {
        body: {
          sku: selected.sku,
          descricao: selected.descricao,
          ipiPercent: ipiToUse,
          valorVista: vistaPrice,
          valorPrazo: prazoPrice,
          condicao,
          isPromocional: !!(fs || hasVpv || descontoNum > 0),
        },
      });
      if (error) throw error;
      if (data?.error && !data.ncm_atual) throw new Error(data.error);
      setSimResult(data);
    } catch (e: any) {
      toast.error(e.message || "Erro na simulação");
    } finally {
      setSimulating(false);
    }
  };

  const fmt = (v: number | null | undefined) => (v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const riscoColor = (r: string) => {
    if (r === "BAIXO") return "bg-chart-up/10 text-chart-up border-chart-up/20";
    if (r === "MEDIO") return "bg-yellow-400/10 text-yellow-400 border-yellow-400/20";
    return "bg-chart-down/10 text-chart-down border-chart-down/20";
  };

  const isValidPromo = (promo: number | null, regular: number) => {
    if (!promo || promo <= 0) return false;
    if (regular > 0 && promo > regular * 2) return false;
    return true;
  };

  const hasFeedMatch = !!(feedMatch?.price && feedMatch.price > 0);
  const hasFeedSale = !!(feedMatch?.sale_price && feedMatch.sale_price > 0);
  
  const validPromoVista = selected && isValidPromo(selected.valor_promo_vista, selected.valor_vista);
  const validPromoPrazo = selected && isValidPromo(selected.valor_promo_prazo, selected.valor_prazo);
  
  const isPromocional = hasFeedMatch || (condicao === "vista" ? !!validPromoVista : !!validPromoPrazo);

  const precoRegularVista = selected?.valor_vista || 0;
  const precoRegularPrazo = selected?.valor_prazo || 0;

  const precoFeedVista = hasFeedSale ? feedMatch!.sale_price! : (hasFeedMatch ? feedMatch!.price! : 0);
  const precoFeedPrazo = hasFeedMatch ? feedMatch!.price! : 0;

  const precoVistaFinal = precoFeedVista > 0 ? precoFeedVista : (validPromoVista ? selected!.valor_promo_vista! : precoRegularVista);
  const precoPrazoFinal = precoFeedPrazo > 0 ? precoFeedPrazo : (validPromoPrazo ? selected!.valor_promo_prazo! : precoRegularPrazo);

  const precoRegular = condicao === "vista" ? precoRegularVista : precoRegularPrazo;
  const precoAtual = condicao === "vista" ? precoVistaFinal : precoPrazoFinal;
  // Preço e IPI efetivos: respeitam valores editados manualmente e o desconto informado.
  const _mp = manualPreco ? parseFloat(manualPreco.replace(",", ".")) : NaN;
  const _md = manualDesconto ? parseFloat(manualDesconto.replace(",", ".")) : 0;
  const _mi = manualIpi ? parseFloat(manualIpi.replace(",", ".")) : NaN;
  const precoEfetivo = (Number.isFinite(_mp) && _mp > 0 ? _mp : precoAtual) * (_md > 0 && _md < 100 ? 1 - _md / 100 : 1);
  const ipiEfetivo = Number.isFinite(_mi) ? _mi : (selected?.ipi_percent ?? 0);

  const fmtDate = (d: string | null) => {
    if (!d) return "—";
    try { return new Date(d).toLocaleDateString("pt-BR"); } catch { return "—"; }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-3">
        <div className="p-2.5 rounded-lg bg-primary/10 border border-primary/20">
          <Calculator className="w-6 h-6 text-primary" />
        </div>
        <div>
          <h2 className="text-base sm:text-lg font-mono font-bold text-foreground tracking-tight">SIMULADOR DE ENGENHARIA REVERSA</h2>
          <p className="text-[10px] sm:text-xs text-primary font-mono">PREÇO XML VS ALÍQUOTAS ESTRATÉGICAS IA</p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
          <div className="mb-5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2 block">Selecionar Produto (Industrial)</label>
            <div className="relative">
              <input type="text" value={search}
                onChange={(e) => { setSearch(e.target.value); setSelected(null); setSimResult(null); }}
                onFocus={() => results.length > 0 && setShowDropdown(true)}
                placeholder="SKU ou Nome..."
                className="w-full px-4 py-3 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary" />
              {searching && <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-primary animate-spin" />}
              <AnimatePresence>
                {showDropdown && results.length > 0 && (
                  <motion.div initial={{ opacity: 0, y: -5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -5 }}
                    className="absolute z-50 left-0 right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg max-h-64 overflow-y-auto">
                    {results.map((item) => (
                      <button key={item.id} onClick={() => selectProduct(item)}
                        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-secondary/80 transition-colors text-left border-b border-border/50 last:border-0">
                        <span className="px-2 py-0.5 rounded border border-primary/20 text-primary text-xs font-mono bg-primary/5 flex-shrink-0">{item.sku}</span>
                        <span className="text-sm text-foreground truncate flex-1">{item.descricao}</span>
                        <span className="text-xs font-mono text-primary flex-shrink-0">
                          {condicao === "vista" ? fmt((item.valor_promo_vista && item.valor_promo_vista > 0) ? item.valor_promo_vista : item.valor_vista) : fmt((item.valor_promo_prazo && item.valor_promo_prazo > 0) ? item.valor_promo_prazo : item.valor_prazo)}
                        </span>
                      </button>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="mb-5">
            <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-2 block">Condição de Pagamento (XML)</label>
            <div className="flex gap-2">
              {([{ key: "vista" as const, label: "À Vista", icon: Banknote }, { key: "prazo" as const, label: "À Prazo", icon: CreditCard }]).map(({ key, label, icon: Icon }) => (
                <button key={key} onClick={() => { setCondicao(key); setSimResult(null); }}
                  className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-mono transition-all ${condicao === key ? "bg-primary/10 text-primary border border-primary/30" : "bg-secondary text-muted-foreground hover:text-foreground border border-transparent"}`}>
                  <Icon className="w-4 h-4" />{label}
                </button>
              ))}
            </div>
          </div>

          <AnimatePresence>
            {isPromocional && selected && (
              <motion.div initial={{ opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
                className="mb-5 p-4 rounded-lg border border-chart-up/20 bg-chart-up/5">
                <div className="flex items-center gap-2 mb-3">
                  <Tag className="w-4 h-4 text-chart-up" />
                  <span className="text-[10px] font-mono uppercase tracking-widest text-chart-up font-bold">🔥 PREÇO ESPECIAL {hasFeedMatch ? "(GOOGLE FEED)" : "(PLANILHA)"}</span>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[10px] font-mono text-muted-foreground">Feed: À Prazo (g:price)</p>
                    <p className="text-sm font-mono text-foreground font-bold">{hasFeedMatch ? fmt(feedMatch!.price!) : "—"}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-mono text-chart-up">Feed: À Vista (g:sale_price)</p>
                    <p className="text-lg font-mono font-bold text-chart-up">{hasFeedSale ? fmt(feedMatch!.sale_price!) : "—"}</p>
                  </div>
                </div>
                {hasFeedSale && hasFeedMatch && (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-chart-up/10 text-chart-up text-xs font-mono font-bold">
                      -{((1 - feedMatch!.sale_price! / feedMatch!.price!) * 100).toFixed(0)}% desconto à vista
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">Economia: {fmt(feedMatch!.price! - feedMatch!.sale_price!)}</span>
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 block">
                {isPromocional ? `🔥 Preço Promo ${condicao === "vista" ? "À Vista" : "À Prazo"}` : `Preço ${condicao === "vista" ? "À Vista" : "À Prazo"}`} — USADO NA SIMULAÇÃO
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">R$</span>
                <input type="text" inputMode="decimal"
                  value={manualPreco || (selected ? precoAtual.toFixed(2) : "")}
                  onChange={(e) => { setManualPreco(e.target.value); setSimResult(null); }}
                  placeholder="0.00"
                  className={`w-full pl-9 pr-3 py-3 border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary ${manualPreco ? "bg-yellow-50 dark:bg-yellow-900/20 border-yellow-400/40 text-yellow-700 dark:text-yellow-300 font-bold" : isPromocional ? "bg-chart-up/5 border-chart-up/20 text-chart-up font-bold" : "bg-secondary border-border text-foreground"}`} />
                {manualPreco && (
                  <button onClick={() => { setManualPreco(""); setSimResult(null); }} className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-yellow-600 hover:text-yellow-800 underline">resetar</button>
                )}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 block">IPI Industrial (%)</label>
              <div className="relative">
                <input type="text" inputMode="decimal"
                  value={manualIpi || (selected ? String(selected.ipi_percent) : "")}
                  onChange={(e) => { setManualIpi(e.target.value); setSimResult(null); }}
                  placeholder="0"
                  className={`w-full px-3 py-3 border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary ${manualIpi ? "bg-yellow-50 dark:bg-yellow-900/20 border-yellow-400/40 text-yellow-700 dark:text-yellow-300 font-bold" : "bg-secondary border-border text-foreground"}`} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">%</span>
                {manualIpi && (
                  <button onClick={() => { setManualIpi(""); setSimResult(null); }} className="absolute right-8 top-1/2 -translate-y-1/2 text-[10px] font-mono text-yellow-600 hover:text-yellow-800 underline">resetar</button>
                )}
              </div>
            </div>
            <div>
              <label className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground mb-1 block">Desconto (%)</label>
              <div className="relative">
                <input type="text" inputMode="decimal"
                  value={manualDesconto}
                  onChange={(e) => { setManualDesconto(e.target.value); setSimResult(null); }}
                  placeholder="0"
                  className={`w-full px-3 py-3 border rounded-lg text-sm font-mono focus:outline-none focus:ring-2 focus:ring-primary ${manualDesconto ? "bg-chart-up/10 border-chart-up/40 text-chart-up font-bold" : "bg-secondary border-border text-foreground"}`} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground font-mono">%</span>
                {manualDesconto && (
                  <button onClick={() => { setManualDesconto(""); setSimResult(null); }} className="absolute right-8 top-1/2 -translate-y-1/2 text-[10px] font-mono text-chart-up hover:opacity-80 underline">resetar</button>
                )}
              </div>
              {manualDesconto && selected && (() => {
                const d = parseFloat(manualDesconto.replace(",", ".")) || 0;
                if (d <= 0 || d >= 100) return null;
                const base = manualPreco ? parseFloat(manualPreco.replace(",", ".")) : precoAtual;
                const finalP = base * (1 - d / 100);
                return <p className="mt-1 text-[10px] font-mono text-chart-up">→ Preço c/ desc: {fmt(finalP)}</p>;
              })()}
            </div>
            {(manualPreco || manualIpi || manualDesconto) && (
              <p className="col-span-full text-[10px] font-mono text-yellow-600 dark:text-yellow-400 flex items-center gap-1">
                <Info className="w-3 h-3" /> Valores editados manualmente — clique "resetar" para voltar ao original
              </p>
            )}
          </div>


          <button onClick={handleSimulate} disabled={!selected || simulating}
            className="w-full px-5 py-3.5 rounded-lg bg-primary text-primary-foreground font-mono text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2">
            {simulating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
            SIMULAR GANHO ESTRATÉGICO
          </button>
        </AnimatedCard>

        <AnimatedCard delay={0.2} hover={false} className="rounded-lg border border-border bg-card p-6">
          <AnimatePresence mode="wait">
            {!selected && !simulating && (
              <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center h-full min-h-[300px]">
                <div className="flex items-center gap-2 mb-4 text-primary">
                  <Shield className="w-5 h-5" />
                  <span className="text-sm font-mono font-bold">STATUS ATUAL (PLANILHA)</span>
                </div>
                <p className="text-sm text-muted-foreground">AGUARDANDO SELEÇÃO DE PRODUTO</p>
              </motion.div>
            )}
            {selected && !simResult && !simulating && (
              <motion.div key="selected" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}>
                <div className="flex items-center gap-2 mb-4 text-primary">
                  <Shield className="w-5 h-5" />
                  <span className="text-sm font-mono font-bold">STATUS ATUAL (PLANILHA)</span>
                </div>
                <div className="mb-4">
                  <p className="text-[10px] font-mono text-primary uppercase tracking-wider">Item Identificado</p>
                  <p className="text-lg font-bold text-foreground mt-1">{selected.descricao}</p>
                  {feedMatch?.link && (
                    <button
                      onClick={() => setShowProductPreview(true)}
                      className="mt-2 flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary/10 border border-primary/20 text-primary text-xs font-mono hover:bg-primary/20 transition-colors active:scale-[0.97]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Ver Produto no Site
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-lg bg-secondary border border-border text-center">
                    <p className="text-[10px] font-mono text-muted-foreground mb-1">SKU</p>
                    <p className="text-lg font-mono font-bold text-foreground">{selected.sku}</p>
                  </div>
                  <div className={`p-4 rounded-lg text-center ${isPromocional ? "bg-chart-up/5 border border-chart-up/20" : "bg-secondary border border-border"}`}>
                    <p className="text-[10px] font-mono text-muted-foreground mb-1">{isPromocional ? "🔥 Preço Promo" : `Preço ${condicao === "vista" ? "À Vista" : "À Prazo"}`}</p>
                    <p className={`text-lg font-mono font-bold ${isPromocional ? "text-chart-up" : "text-foreground"}`}>{fmt(precoEfetivo)}</p>
                  </div>
                  <div className="p-4 rounded-lg bg-secondary border border-border text-center">
                    <p className="text-[10px] font-mono text-muted-foreground mb-1">IPI Industrial</p>
                    <p className="text-lg font-mono font-bold text-foreground">{ipiEfetivo}%</p>
                  </div>
                </div>
                <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {([["À Vista", precoVistaFinal, "vista"], ["À Prazo", precoPrazoFinal, "prazo"]] as const).map(([label, venda, c]) => {
                    const final = (venda > 0 ? venda : 0) * (_md > 0 && _md < 100 ? 1 - _md / 100 : 1);
                    const base = final / (1 + ipiEfetivo / 100);
                    return (
                      <div key={c} className={`p-3 rounded-lg border space-y-1 ${condicao === c ? "bg-primary/10 border-primary/40" : "bg-primary/5 border-primary/20"}`}>
                        <p className="text-[10px] font-mono text-primary font-bold uppercase">Engenharia Reversa — {label}</p>
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-muted-foreground">Valor Base (sem IPI)</span>
                          <span className="text-foreground font-bold">{fmt(base)}</span>
                        </div>
                        <div className="flex justify-between text-xs font-mono">
                          <span className="text-muted-foreground">IPI ({ipiEfetivo}%)</span>
                          <span className="text-foreground font-bold">{fmt(final - base)}</span>
                        </div>
                        <div className="flex justify-between text-xs font-mono border-t border-primary/20 pt-1">
                          <span className="text-muted-foreground">Valor Final</span>
                          <span className="text-primary font-bold">{fmt(final)}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}
            {simulating && (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                className="flex flex-col items-center justify-center h-full min-h-[300px] gap-4">
                <div className="relative">
                  <div className="w-16 h-16 rounded-full border-2 border-primary/20 flex items-center justify-center">
                    <Sparkles className="w-8 h-8 text-primary animate-pulse" />
                  </div>
                  <div className="absolute inset-0 rounded-full border-2 border-primary/10 animate-ping" />
                </div>
                <p className="font-mono text-sm text-foreground">Analisando com IA...</p>
                <p className="text-xs text-muted-foreground">Validação NCM e otimização tributária</p>
              </motion.div>
            )}
            {simResult && (
              <motion.div key="result" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="space-y-4">
                <div className="flex items-center gap-2 mb-2 text-primary">
                  <Shield className="w-5 h-5" />
                  <span className="text-sm font-mono font-bold">RESULTADO DA ANÁLISE</span>
                </div>
                <div>
                  <p className="text-[10px] font-mono text-primary uppercase tracking-wider">Item Analisado</p>
                  <p className="text-base font-bold text-foreground mt-1">{selected?.descricao}</p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3 rounded-lg bg-secondary border border-border text-center">
                    <p className="text-[10px] font-mono text-muted-foreground mb-1">NCM Atual</p>
                    <p className="text-sm font-mono font-bold text-foreground">{simResult.ncm_atual}</p>
                  </div>
                  <div className="p-3 rounded-lg bg-secondary border border-border text-center">
                    <p className="text-[10px] font-mono text-muted-foreground mb-1">IPI Atual</p>
                    <p className="text-sm font-mono font-bold text-foreground">{simResult.ipi_atual_percent}%</p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </AnimatedCard>
      </div>

      {/* Detailed results */}
      <AnimatePresence>
        {simResult && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            
            <AnimatedCard delay={0.05} hover={false} className="rounded-lg border border-border bg-card p-6">
              <div className="flex items-center gap-3">
                {simResult.ncm_atual_correto ? (
                  <CheckCircle className="w-6 h-6 text-chart-up flex-shrink-0" />
                ) : (
                  <AlertTriangle className="w-6 h-6 text-yellow-500 flex-shrink-0" />
                )}
                <div>
                  <h3 className="text-sm font-mono font-bold text-foreground uppercase">
                    {simResult.ncm_atual_correto ? "NCM ATUAL ESTÁ CORRETO" : "NCM ATUAL PODE SER OTIMIZADO"}
                  </h3>
                  <p className="text-xs text-muted-foreground mt-1">{simResult.ncm_atual_observacao}</p>
                </div>
              </div>
            </AnimatedCard>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-muted-foreground" />
                    <span className="text-xs font-mono font-bold text-foreground uppercase tracking-wider">NCM Atual</span>
                  </div>
                  <span className="px-3 py-1 rounded-md bg-secondary border border-border text-xs font-mono font-bold text-primary">{simResult.ncm_atual}</span>
                </div>
                <div className="space-y-3">
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">IPI</span>
                    <span className="text-lg font-mono font-bold text-foreground">{simResult.ipi_atual_percent}%</span>
                  </div>
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">II (Importação)</span>
                    <span className="text-lg font-mono font-bold text-foreground">{simResult.ii_atual_percent}%</span>
                  </div>
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">Preço sem IPI</span>
                    <span className="text-lg font-mono font-bold text-foreground">{fmt(simResult.preco_sem_ipi)}</span>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span className="text-xs font-mono text-muted-foreground uppercase">IPI Embutido</span>
                    <span className="text-lg font-mono font-bold text-chart-down">{fmt(simResult.valor_ipi_atual)}</span>
                  </div>
                </div>
              </AnimatedCard>

              <AnimatedCard delay={0.15} hover={false} className={`rounded-lg border p-6 ${simResult.ncm_sugerido && simResult.ncm_sugerido !== simResult.ncm_atual ? "border-primary/30 bg-primary/5" : "border-border bg-card"}`}>
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary" />
                    <span className="text-xs font-mono font-bold text-primary uppercase tracking-wider">
                      {simResult.ncm_sugerido && simResult.ncm_sugerido !== simResult.ncm_atual ? "NCM Sugerido (Menor Carga)" : "Sem Alternativa Melhor"}
                    </span>
                  </div>
                  <span className="px-3 py-1 rounded-md bg-primary/10 border border-primary/20 text-xs font-mono font-bold text-primary">
                    {simResult.ncm_sugerido || simResult.ncm_atual}
                  </span>
                </div>
                {simResult.ncm_sugerido_descricao && (
                  <p className="text-xs text-muted-foreground mb-4 italic">{simResult.ncm_sugerido_descricao}</p>
                )}
                <div className="space-y-3">
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">IPI</span>
                    <span className={`text-lg font-mono font-bold ${simResult.ipi_sugerido_percent < simResult.ipi_atual_percent ? "text-chart-up" : "text-foreground"}`}>{simResult.ipi_sugerido_percent}%</span>
                  </div>
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">II (Importação)</span>
                    <span className={`text-lg font-mono font-bold ${simResult.ii_sugerido_percent < simResult.ii_atual_percent ? "text-chart-up" : "text-foreground"}`}>{simResult.ii_sugerido_percent}%</span>
                  </div>
                  <div className="flex items-center justify-between py-3 border-b border-border/50">
                    <span className="text-xs font-mono text-muted-foreground uppercase">IPI Embutido</span>
                    <span className="text-lg font-mono font-bold text-chart-up">{fmt(simResult.valor_ipi_sugerido)}</span>
                  </div>
                  <div className="flex items-center justify-between py-3">
                    <span className="text-xs font-mono text-muted-foreground uppercase">Economia IPI/unid.</span>
                    <span className="text-lg font-mono font-bold text-chart-up">{fmt(simResult.economia_ipi_unidade)}</span>
                  </div>
                </div>
              </AnimatedCard>
            </div>

            {simResult.economia_total_unidade > 0 ? (
              <div className="rounded-lg bg-chart-up p-4 sm:p-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3 sm:gap-4">
                  <div className="p-2 sm:p-3 rounded-full bg-white/20 flex-shrink-0">
                    <TrendingDown className="w-5 sm:w-7 h-5 sm:h-7 text-white" />
                  </div>
                  <div>
                    <h3 className="text-base sm:text-xl font-bold text-white font-mono">ECONOMIA IDENTIFICADA</h3>
                    <p className="text-xs sm:text-sm text-white/80">GANHO POR UNIDADE COM RECLASSIFICAÇÃO</p>
                  </div>
                </div>
                <div className="text-left sm:text-right w-full sm:w-auto">
                  <p className="text-2xl sm:text-3xl font-mono font-bold text-white">{fmt(simResult.economia_total_unidade)}</p>
                  <div className="flex gap-2 mt-1 sm:justify-end flex-wrap">
                    {simResult.economia_ipi_unidade > 0 && <span className="px-2 py-0.5 rounded-md bg-white/20 text-white text-[10px] font-mono">IPI: {fmt(simResult.economia_ipi_unidade)}</span>}
                    {simResult.economia_ii_unidade > 0 && <span className="px-2 py-0.5 rounded-md bg-white/20 text-white text-[10px] font-mono">II: {fmt(simResult.economia_ii_unidade)}</span>}
                  </div>
                </div>
              </div>
            ) : (
              <div className="rounded-lg bg-secondary border border-border p-6 flex items-center gap-4">
                <CheckCircle className="w-6 h-6 text-chart-up flex-shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-foreground font-mono">NCM ATUAL É A MELHOR OPÇÃO</h3>
                  <p className="text-xs text-muted-foreground">Não foi identificada alternativa com menor carga tributária.</p>
                </div>
              </div>
            )}

            <AnimatedCard delay={0.2} hover={false} className="rounded-lg border border-border bg-card p-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    <Info className="w-4 h-4 text-primary" />
                    <span className="text-xs font-mono font-bold text-foreground uppercase">Justificativa Técnica</span>
                  </div>
                  <div className="border-l-2 border-primary pl-4">
                    <p className="text-sm text-foreground leading-relaxed">{simResult.justificativa}</p>
                  </div>
                </div>
                <div>
                  <div className="flex items-center gap-2 mb-3">
                    {simResult.risco === "BAIXO" ? <CheckCircle className="w-4 h-4 text-chart-up" /> : simResult.risco === "MEDIO" ? <AlertTriangle className="w-4 h-4 text-yellow-500" /> : <XCircle className="w-4 h-4 text-chart-down" />}
                    <span className="text-xs font-mono font-bold text-foreground uppercase">Risco da Mudança</span>
                  </div>
                  <div className="mb-3">
                    <span className={`px-3 py-1 rounded text-xs font-mono font-bold border ${riscoColor(simResult.risco)}`}>RISCO {simResult.risco}</span>
                  </div>
                  <p className="text-sm text-muted-foreground leading-relaxed">{simResult.risco_detalhe}</p>
                </div>
              </div>
            </AnimatedCard>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Product Preview Dialog - styled like real product page */}
      <Dialog open={showProductPreview} onOpenChange={setShowProductPreview}>
        <DialogContent className="max-w-3xl w-[95vw] p-0 max-h-[90vh] flex flex-col">
          <DialogHeader className="p-4 pb-2 border-b border-border flex-shrink-0">
            <DialogTitle className="text-xs font-mono text-muted-foreground flex items-center gap-1 pr-8">
              <span>Início / Produtos / </span>
              <span className="text-primary">{selected?.sku}</span>
            </DialogTitle>
          </DialogHeader>
          <div className="p-4 sm:p-6 grid grid-cols-1 md:grid-cols-2 gap-6 overflow-y-auto flex-1">
            {/* Left - Product Image */}
            <div className="flex items-center justify-center bg-secondary/30 rounded-lg border border-border p-4 min-h-[280px]">
              {feedMatch?.image_link ? (
                <img src={feedMatch.image_link} alt={selected?.descricao || "Produto"}
                  className="max-h-[320px] max-w-full object-contain" />
              ) : (
                <div className="flex flex-col items-center gap-2 text-muted-foreground">
                  <Tag className="w-10 h-10" />
                  <p className="text-sm font-mono">Sem imagem</p>
                </div>
              )}
            </div>
            {/* Right - Product Details */}
            <div className="flex flex-col gap-3">
              {hasFeedSale && (
                <span className="self-start px-3 py-1 rounded-md bg-chart-up/10 border border-chart-up/20 text-chart-up text-xs font-bold font-mono">Oferta</span>
              )}
              <h2 className="text-lg font-bold text-foreground leading-snug">{feedMatch?.title || selected?.descricao}</h2>
              
              {/* Prices */}
              <div className="space-y-1 mt-1">
                {hasFeedMatch && hasFeedSale && (
                  <p className="text-sm text-muted-foreground">
                    De: <span className="line-through">{fmt(feedMatch!.price!)}</span>
                  </p>
                )}
                <p className="text-sm text-muted-foreground">
                  {hasFeedSale ? "Por:" : "Preço:"}{" "}
                  <span className="text-2xl font-bold text-chart-up font-mono">
                    {fmt(hasFeedSale ? feedMatch!.sale_price! : (hasFeedMatch ? feedMatch!.price! : precoAtual))}
                  </span>
                </p>
                {hasFeedSale && (
                  <p className="text-xs text-muted-foreground">
                    já com 10% de desconto à vista no boleto, transferência ou pix
                  </p>
                )}
                {hasFeedMatch && (
                  <p className="text-xs text-muted-foreground">
                    ou em até <span className="font-bold text-foreground">10X</span> de{" "}
                    <span className="font-bold text-foreground">
                      {fmt((hasFeedMatch ? feedMatch!.price! : precoAtual) / 10)}
                    </span>{" "}
                    s/ juros
                  </p>
                )}
              </div>

              {/* Separator */}
              <div className="border-t border-border my-2" />

              {/* SKU & IPI info */}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3 rounded-lg bg-secondary border border-border">
                  <p className="text-[10px] font-mono text-muted-foreground mb-0.5">SKU</p>
                  <p className="text-sm font-mono font-bold text-foreground">{selected?.sku}</p>
                </div>
                <div className="p-3 rounded-lg bg-secondary border border-border">
                  <p className="text-[10px] font-mono text-muted-foreground mb-0.5">IPI</p>
                  <p className="text-sm font-mono font-bold text-foreground">{ipiEfetivo}%</p>
                </div>
              </div>

              {/* Reverse calc */}
              {selected && (
                <div className="p-3 rounded-lg bg-primary/5 border border-primary/20 space-y-1">
                  <p className="text-[10px] font-mono text-primary font-bold uppercase">Engenharia Reversa</p>
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">Valor Base (sem IPI)</span>
                    <span className="text-foreground font-bold">{fmt(precoEfetivo / (1 + ipiEfetivo / 100))}</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-muted-foreground">IPI ({ipiEfetivo}%)</span>
                    <span className="text-foreground font-bold">{fmt(precoEfetivo - precoEfetivo / (1 + ipiEfetivo / 100))}</span>
                  </div>
                  <div className="flex justify-between text-xs font-mono border-t border-primary/20 pt-1">
                    <span className="text-muted-foreground">Valor Final</span>
                    <span className="text-primary font-bold">{fmt(precoEfetivo)}</span>
                  </div>
                </div>
              )}

              {/* CTA Button */}
              {feedMatch?.link && (
                <a href={feedMatch.link} target="_blank" rel="noopener noreferrer"
                  onClick={() => setShowProductPreview(false)}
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

export default SimuladorIpi;
