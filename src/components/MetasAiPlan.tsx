import { useState, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Brain, Loader2, Printer, Download, X, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import ReactMarkdown from "react-markdown";
import { toast } from "@/hooks/use-toast";

interface SellerData {
  vendedor: string;
  canal: string;
  meta_valor: number;
  realizado: number;
  cancelados?: number;
  pct: number;
  faixa: string;
  falta: number;
  meta_semanal: number;
  bonus_semanal?: number;
  weekReal: number;
  pct_start: number;
  pct_media: number;
  pct_top: number;
  pct_bonus: number;
  /** Formato das comissões: % sobre venda ou valor fixo em R$ */
  tier_mode?: "pct" | "valor";
  /** Formato dos níveis de atingimento: % da meta ou valor em R$ */
  thr_mode?: "pct" | "valor";
  thr_start?: number;
  thr_media?: number;
  thr_top?: number;
  thr_bonus?: number;
}


interface MetasAiPlanProps {
  sellersData: SellerData[];
  periodLabel: string;
}

const fmt = (val: number) =>
  `R$ ${val.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const DEFAULT_THR = { start: 60, media: 80, top: 100, bonus: 101 } as const;

/** Níveis de atingimento cadastrados (por vendedor/canal) — em % da meta ou R$ */
type TierKey = "start" | "media" | "top" | "bonus";

const tierInfo = (s: SellerData, key: TierKey) => {
  const raw = (s as any)[`thr_${key}`];
  const num = raw == null ? NaN : Number(raw);
  const level = Number.isFinite(num) && num > 0 ? num : DEFAULT_THR[key];
  const isValor = s.thr_mode === "valor";
  // Valor em R$ necessário para atingir o nível
  const target = isValor ? level : (s.meta_valor * level) / 100;
  const label = isValor
    ? `R$ ${level.toLocaleString("pt-BR")}`
    : `${level}%`;
  const comissao = (s as any)[`pct_${key}`] as number | undefined;
  const comissaoLabel = !comissao
    ? "—"
    : s.tier_mode === "valor"
      ? fmt(comissao)
      : `${comissao}%`;
  const reached = isValor ? s.realizado >= level : s.pct >= level;
  return { level, label, target, comissaoLabel, reached };
};

const TIER_STYLE: Record<TierKey, { name: string; box: string; text: string }> = {
  start: { name: "START", box: "bg-yellow-400/15 border-yellow-400/40", text: "text-yellow-600" },
  media: { name: "MÉDIA", box: "bg-primary/15 border-primary/40", text: "text-primary" },
  top: { name: "TOP", box: "bg-accent/15 border-accent/40", text: "text-accent" },
  bonus: { name: "BÔNUS", box: "bg-purple-500/15 border-purple-400/40", text: "text-purple-500" },
};


/**
 * Conta dias úteis (seg-sex) entre duas datas inclusivas.
 * Não considera feriados — é uma aproximação intencionalmente simples.
 */
const businessDaysBetween = (start: Date, end: Date): number => {
  if (end < start) return 0;
  let count = 0;
  const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  const stop = new Date(end.getFullYear(), end.getMonth(), end.getDate());
  while (cur <= stop) {
    const d = cur.getDay();
    if (d !== 0 && d !== 6) count++;
    cur.setDate(cur.getDate() + 1);
  }
  return count;
};

/** Calcula ritmo necessário vs ritmo real (últimos 7 dias corridos ≈ 5 dias úteis). */
const computePace = (falta: number, weekReal: number) => {
  const today = new Date();
  const lastDay = new Date(today.getFullYear(), today.getMonth() + 1, 0);
  const businessDaysRemaining = Math.max(1, businessDaysBetween(today, lastDay));
  const businessDaysLast7 = 5; // seg-sex em 7 dias corridos
  const needed = Math.max(0, falta) / businessDaysRemaining;
  const current = Math.max(0, weekReal) / businessDaysLast7;
  const onTrack = current >= needed;
  return { needed, current, onTrack, businessDaysRemaining };
};

const getTierEmoji = (faixa: string) => {
  if (faixa.includes("Bônus")) return "🚀";
  if (faixa.includes("Top")) return "🏆";
  if (faixa.includes("Média")) return "⚡";
  if (faixa.includes("Start")) return "🔥";
  return "🏃";
};

const getTierBg = (faixa: string) => {
  if (faixa.includes("Bônus")) return "bg-gradient-to-br from-purple-500/20 to-purple-600/10 border-purple-400/50 shadow-purple-500/10 shadow-lg";
  if (faixa.includes("Top")) return "bg-gradient-to-br from-accent/20 to-accent/5 border-accent/50 shadow-accent/10 shadow-lg";
  if (faixa.includes("Média")) return "bg-gradient-to-br from-primary/20 to-primary/5 border-primary/50 shadow-primary/10 shadow-lg";
  if (faixa.includes("Start")) return "bg-gradient-to-br from-yellow-400/20 to-yellow-500/5 border-yellow-400/50 shadow-yellow-500/10 shadow-lg";
  return "bg-gradient-to-br from-destructive/15 to-destructive/5 border-destructive/40 shadow-destructive/10 shadow-lg";
};

const getTierTextColor = (faixa: string) => {
  if (faixa.includes("Bônus")) return "text-purple-500";
  if (faixa.includes("Top")) return "text-accent";
  if (faixa.includes("Média")) return "text-primary";
  if (faixa.includes("Start")) return "text-yellow-600";
  return "text-destructive";
};

export const MetasAiPlan = ({ sellersData, periodLabel }: MetasAiPlanProps) => {
  const [generating, setGenerating] = useState(false);
  const [aiResponse, setAiResponse] = useState("");
  const [showPlan, setShowPlan] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [signature, setSignature] = useState("");
  const printRef = useRef<HTMLDivElement>(null);

  const generatePlan = useCallback(async () => {
    setGenerating(true);
    setAiResponse("");
    setShowPlan(true);
    try {
      const res = await supabase.functions.invoke("analyze-goals", {
        body: { goalsData: sellersData, periodLabel },
      });

      if (res.error) throw res.error;

      const reader = res.data?.getReader?.();
      if (!reader) {
        if (typeof res.data === "string") {
          setAiResponse(res.data);
        } else if (res.data?.choices?.[0]?.message?.content) {
          setAiResponse(res.data.choices[0].message.content);
        }
        setGenerating(false);
        return;
      }

      const decoder = new TextDecoder();
      let full = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = decoder.decode(value, { stream: true });
        const lines = chunk.split("\n").filter(l => l.startsWith("data: "));
        for (const line of lines) {
          const json = line.replace("data: ", "").trim();
          if (json === "[DONE]") continue;
          try {
            const parsed = JSON.parse(json);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              full += delta;
              setAiResponse(full);
            }
          } catch {}
        }
      }
    } catch (err: any) {
      toast({ title: "Erro ao gerar análise", description: err.message, variant: "destructive" });
    } finally {
      setGenerating(false);
    }
  }, [sellersData, periodLabel]);

  const buildPdf = async () => {
    if (!printRef.current) return null;
    const { default: html2canvas } = await import("html2canvas");
    const { default: jsPDF } = await import("jspdf");

    const A4_W = 210;
    const A4_H = 297;
    const MARGIN = 8;
    const CONTENT_W = A4_W - MARGIN * 2;
    const USABLE_H = A4_H - MARGIN * 2;
    const GAP = 3;

    const sections = Array.from(
      printRef.current.querySelectorAll<HTMLElement>("[data-pdf-section]")
    );
    const targets = sections.length ? sections : [printRef.current];

    // Pré-renderiza tudo para poder calcular alturas antes da paginação
    const items = await Promise.all(
      targets.map(async (el) => {
        const canvas = await html2canvas(el, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
        const ratio = CONTENT_W / (canvas.width / 2);
        return {
          canvas,
          hMM: (canvas.height / 2) * ratio,
          keepWith: el.hasAttribute("data-pdf-keep-with-previous"),
        };
      })
    );

    // Paginação em duas passadas para evitar seções órfãs (ex: assinatura sozinha)
    type Placed = { canvas: HTMLCanvasElement; hMM: number; page: number; y: number };
    const placed: Placed[] = [];
    let page = 0;
    let y = MARGIN;

    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      const remaining = A4_H - MARGIN - y;
      const needsNewPage = it.hMM > remaining && placed.length > 0;

      if (needsNewPage) {
        // Se a seção pede para ficar junto da anterior, empurra a anterior junto
        const prev = placed[placed.length - 1];
        if (it.keepWith && prev && prev.page === page && prev.hMM + GAP + it.hMM <= USABLE_H) {
          page++;
          prev.page = page;
          prev.y = MARGIN;
          y = MARGIN + prev.hMM + GAP;
        } else {
          page++;
          y = MARGIN;
        }
      }

      placed.push({ canvas: it.canvas, hMM: it.hMM, page, y });
      y += it.hMM + GAP;
    }

    const pdf = new jsPDF("p", "mm", "a4");
    let currentPage = 0;
    for (const p of placed) {
      while (currentPage < p.page) { pdf.addPage(); currentPage++; }
      // Fallback: seção maior que uma página → fatiar
      if (p.hMM > USABLE_H) {
        const pxPerMM = p.canvas.height / p.hMM;
        let sy = 0;
        let localY = p.y;
        while (sy < p.canvas.height) {
          const sliceH = Math.min((A4_H - MARGIN - localY) * pxPerMM, p.canvas.height - sy);
          const slice = document.createElement("canvas");
          slice.width = p.canvas.width;
          slice.height = sliceH;
          slice.getContext("2d")!.drawImage(p.canvas, 0, sy, p.canvas.width, sliceH, 0, 0, p.canvas.width, sliceH);
          pdf.addImage(slice.toDataURL("image/jpeg", 0.95), "JPEG", MARGIN, localY, CONTENT_W, sliceH / pxPerMM);
          sy += sliceH;
          if (sy < p.canvas.height) { pdf.addPage(); currentPage++; localY = MARGIN; }
        }
        continue;
      }
      pdf.addImage(p.canvas.toDataURL("image/jpeg", 0.95), "JPEG", MARGIN, p.y, CONTENT_W, p.hMM);
    }
    return pdf;
  };


  const handleExportPdf = async () => {
    try {
      const pdf = await buildPdf();
      if (!pdf) return;
      pdf.save(`plano-metas-${periodLabel.replace(/\s/g, "-")}.pdf`);
      toast({ title: "PDF exportado com sucesso!" });
    } catch (err: any) {
      toast({ title: "Erro ao gerar PDF", description: err.message, variant: "destructive" });
    }
  };

  const handlePrint = async () => {
    try {
      const pdf = await buildPdf();
      if (!pdf) return;
      pdf.autoPrint();
      const url = pdf.output("bloburl");
      // Usa iframe oculto para abrir apenas o diálogo de impressão (sem abrir outra aba)
      const existing = document.getElementById("metas-print-frame") as HTMLIFrameElement | null;
      if (existing) existing.remove();
      const iframe = document.createElement("iframe");
      iframe.id = "metas-print-frame";
      iframe.style.position = "fixed";
      iframe.style.right = "0";
      iframe.style.bottom = "0";
      iframe.style.width = "0";
      iframe.style.height = "0";
      iframe.style.border = "0";
      iframe.src = url as unknown as string;
      iframe.onload = () => {
        try { iframe.contentWindow?.focus(); iframe.contentWindow?.print(); } catch {}
      };
      document.body.appendChild(iframe);
    } catch (err: any) {
      toast({ title: "Erro ao imprimir", description: err.message, variant: "destructive" });
    }
  };


  // Group sellers by name for consolidated cards
  const consolidatedSellers = sellersData.reduce((acc, s) => {
    if (!acc[s.vendedor]) acc[s.vendedor] = [];
    acc[s.vendedor].push(s);
    return acc;
  }, {} as Record<string, SellerData[]>);

  return (
    <div className="space-y-4">
      {/* AI Button */}
      <Button
        onClick={generatePlan}
        disabled={generating || sellersData.length === 0}
        className="gap-2 font-mono bg-gradient-to-r from-purple-600 to-primary hover:from-purple-700 hover:to-primary/90"
        size="lg"
      >
        {generating ? <Loader2 className="w-5 h-5 animate-spin" /> : <Brain className="w-5 h-5" />}
        {generating ? "Gerando Plano de Ação..." : "🤖 IA — Plano de Ação & Metas"}
      </Button>

      {showPlan && (
        <div className="space-y-6 animate-in fade-in duration-500">
          {/* Toolbar */}
          <div className="flex items-center gap-3 flex-wrap">
            <Button variant="outline" size="sm" className="gap-2 font-mono" onClick={() => setPreviewOpen(true)} disabled={generating}>
              <FileText className="w-4 h-4" /> Visualizar
            </Button>
            <Button variant="outline" size="sm" className="gap-2 font-mono" onClick={handleExportPdf} disabled={generating}>
              <Download className="w-4 h-4" /> Baixar PDF
            </Button>
            <Button variant="outline" size="sm" className="gap-2 font-mono" onClick={handlePrint} disabled={generating}>
              <Printer className="w-4 h-4" /> Imprimir
            </Button>
            <Button variant="ghost" size="sm" className="gap-2 font-mono ml-auto" onClick={() => setShowPlan(false)}>
              <X className="w-4 h-4" /> Fechar
            </Button>
          </div>

          {/* Main Content */}
          <div ref={printRef} className="space-y-6 bg-card rounded-xl border border-border p-6">
            {/* Header */}
            <div className="text-center border-b border-border pb-4" data-pdf-section>
              <h1 className="text-xl font-bold font-mono text-foreground">📊 Plano de Ação & Metas</h1>
              <p className="text-sm font-mono text-muted-foreground mt-1">{periodLabel}</p>
              <p className="text-xs font-mono text-muted-foreground">Gerado por Inteligência Artificial em {new Date().toLocaleDateString("pt-BR")}</p>
            </div>

            {/* Coaching Intro */}
            <div className="bg-gradient-to-r from-primary/5 to-accent/5 rounded-xl p-6 border border-primary/20" data-pdf-section>
              <h2 className="text-lg font-mono font-bold text-foreground mb-2 flex items-center gap-2">
                🎯 Coaching de Vendas — Plano de Ação
              </h2>
              <p className="text-sm font-mono text-muted-foreground leading-relaxed">
                Este plano foi elaborado para <span className="font-bold text-foreground">potencializar o resultado de cada vendedor</span>. 
                Aqui você encontra metas claras, estratégias por setor e a motivação que o time precisa para 
                transformar números em conquistas. <span className="text-primary font-bold">Lembre-se: vendedor de verdade não espera — vai atrás!</span>
              </p>
            </div>

            {/* Visual Seller Cards — Consistently Grouped Layout */}
            <div>
              <h2 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-5 flex items-center gap-2">
                👤 Panorama por Vendedor — Performance Unificada
              </h2>
              <div className="grid grid-cols-1 gap-6">
                {(() => {
                  const allQuotes = [
                    "Sucesso em vendas não é sorte — é preparo encontrando oportunidade. Prepare-se e vá buscar!",
                    "O telefone não morde. Cada ligação é um passo mais perto do seu objetivo!",
                    "Você não é um tirador de pedidos — é um consultor que resolve problemas e gera valor!",
                    "Top performers fazem o que os outros não querem fazer. Esse é o diferencial!",
                    "Seu salário é proporcional ao seu esforço. Quanto você quer ganhar este mês?",
                    "Cliente não vem até você — VOCÊ vai até o cliente. Liga, visita, manda mensagem!",
                    "Cada NÃO te aproxima de um SIM. Continue prospectando com consistência!",
                    "O mercado recompensa quem age. Planejamento sem ação é só desejo!",
                    "Grandes vendedores constroem relacionamentos, não apenas fecham pedidos!",
                    "A diferença entre bater e não bater meta está nas primeiras horas do dia!",
                    "Quem prospecta mais, vende mais. Simples assim. Bora aumentar o pipeline!",
                    "Disciplina supera talento quando talento não tem disciplina!",
                    "Você tem tudo para ser destaque. Agora é hora de provar nos números!",
                    "Venda é atitude! Levante, ligue, visite, apresente. Repita todos os dias!",
                    "O cliente ideal está esperando por você — só falta você ir até ele!",
                    "Resultados extraordinários vêm de esforços consistentes. Não desista!",
                    "Foco no cliente, energia na prospecção, e o resultado vem naturalmente!",
                    "Campeões de vendas não reclamam do mercado — eles se adaptam e vencem!",
                    "Sua meta não é um teto — é um trampolim. Ultrapasse!",
                    "Acredite no seu potencial. Você já provou que consegue — agora supere!",
                  ];
                  const usedIndices = new Set<number>();

                  return Object.entries(consolidatedSellers).map(([nome, canais]) => {
                    const totalMeta = canais.reduce((s, c) => s + c.meta_valor, 0);
                    const totalReal = canais.reduce((s, c) => s + c.realizado, 0);
                    const totalCancelados = canais.reduce((s, c) => s + (c.cancelados || 0), 0);
                    const totalFaturadoBruto = totalReal + totalCancelados;
                    const totalPct = totalMeta > 0 ? Math.round((totalReal / totalMeta) * 100) : 0;
                    
                    // Encontra a melhor faixa entre todos os canais para definir a cor do card principal
                    const getTierPriority = (faixa: string) => {
                      if (faixa.includes("Bônus")) return 4;
                      if (faixa.includes("Top")) return 3;
                      if (faixa.includes("Média")) return 2;
                      if (faixa.includes("Start")) return 1;
                      return 0;
                    };
                    const bestChannel = canais.reduce((best, c) => 
                      getTierPriority(c.faixa) > getTierPriority(best.faixa) ? c : best, 
                      canais[0]
                    );

                    let qi = 0;
                    for (let i = 0; i < nome.length; i++) qi += nome.charCodeAt(i);
                    qi = qi % allQuotes.length;
                    while (usedIndices.has(qi) && usedIndices.size < allQuotes.length) {
                      qi = (qi + 1) % allQuotes.length;
                    }
                    usedIndices.add(qi);

                    // Vendedores com múltiplos canais ganham um card mais largo ou maior
                    const isMultichannel = canais.length > 1;

                    return (
                      <div key={nome} data-pdf-section className={`rounded-2xl border-2 p-6 transition-all ${getTierBg(bestChannel.faixa)} shadow-sm`}>
                        <div className="flex flex-col gap-6">
                          {/* Header: Seller Identity & Overall Status */}
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-border/20 pb-4">
                            <div className="flex items-center gap-4">
                              <div className="w-16 h-16 rounded-full bg-secondary/80 flex items-center justify-center text-4xl flex-shrink-0">
                                {getTierEmoji(bestChannel.faixa)}
                              </div>
                              <div className="min-w-0">
                                <h3 className="font-mono font-bold text-foreground text-3xl truncate">{nome}</h3>
                                <div className="flex items-center gap-2 mt-1">
                                  <span className={`text-base font-mono font-bold px-3 py-1 rounded ${getTierBg(bestChannel.faixa)} border border-current/20 ${getTierTextColor(bestChannel.faixa)}`}>
                                    {bestChannel.faixa}
                                  </span>
                                  {isMultichannel && (
                                    <span className="text-[10px] font-mono uppercase bg-primary/10 text-primary px-2 py-0.5 rounded border border-primary/20">
                                      Multi-Plataforma ({canais.length})
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex flex-row sm:flex-col items-end gap-1 sm:gap-0">
                              <p className="text-xs font-mono uppercase text-muted-foreground">Progresso Total</p>
                              <p className={`text-5xl font-mono font-black ${getTierTextColor(bestChannel.faixa)}`}>
                                {totalPct}%
                              </p>
                            </div>
                          </div>

                          {/* Consolidated Metrics */}
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="bg-secondary/40 rounded-xl p-4 border border-border/10">
                              <p className="text-xs font-mono uppercase text-muted-foreground mb-1">🎯 Meta Total</p>
                              <p className="text-2xl font-mono font-bold text-foreground">{fmt(totalMeta)}</p>
                            </div>
                            <div className="bg-secondary/40 rounded-xl p-4 border border-border/10">
                              <p className="text-xs font-mono uppercase text-muted-foreground mb-1">💰 Realizado Real</p>
                              <p className="text-2xl font-mono font-bold text-foreground">{fmt(totalReal)}</p>
                              {totalCancelados > 0 && (
                                <p className="text-[10px] font-mono text-muted-foreground mt-1">
                                  Bruto: {fmt(totalFaturadoBruto)} | <span className="text-destructive">Devolvido: {fmt(totalCancelados)}</span>
                                </p>
                              )}
                            </div>
                            <div className="bg-secondary/40 rounded-xl p-4 border border-border/10">
                              <p className="text-xs font-mono uppercase text-muted-foreground mb-1">📉 Falta</p>
                              <p className={`text-2xl font-mono font-bold ${totalMeta - totalReal > 0 ? 'text-destructive' : 'text-green-500'}`}>
                                {fmt(Math.max(0, totalMeta - totalReal))}
                              </p>
                            </div>
                          </div>

                          {/* Channel Breakdown */}
                          <div className="space-y-4">
                            <p className="text-xs font-mono uppercase tracking-widest text-muted-foreground font-bold">📌 Metas por Canal</p>
                            <div className="grid grid-cols-1 gap-4">
                              {canais.map((c, i) => {
                                const weeklyMeta = c.meta_semanal || 0;
                                const pace = computePace(c.falta, c.weekReal);

                                return (
                                  <div key={i} className="bg-card/50 rounded-xl p-4 border border-border/20 flex flex-col gap-3">
                                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/10 pb-2">
                                      <span className="text-2xl font-mono font-bold text-foreground">{c.canal || "Geral"}</span>
                                      <span className="text-base font-mono text-muted-foreground">
                                        🎯 Meta Mensal: <span className="text-xl font-bold text-foreground">{fmt(c.meta_valor)}</span>
                                      </span>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-x-8 gap-y-2 text-base font-mono">
                                      {weeklyMeta > 0 && (
                                        <span className="text-muted-foreground">
                                          🗓️ Meta Semanal: <span className="text-xl font-bold text-foreground">{fmt(weeklyMeta)}</span>
                                        </span>
                                      )}
                                      {!!c.bonus_semanal && (
                                        <span className="text-muted-foreground">
                                          🎁 Bônus Semanal: <span className="text-xl font-bold text-foreground">{fmt(c.bonus_semanal)}</span>
                                        </span>
                                      )}
                                      <span className="text-muted-foreground">
                                        💰 Realizado: <span className="text-xl font-bold text-foreground">{fmt(c.realizado)}</span>
                                        {c.cancelados && c.cancelados > 0 ? (
                                          <span className="text-xs text-destructive ml-1">(-{fmt(c.cancelados)})</span>
                                        ) : null}
                                      </span>
                                      <span className={`font-bold text-lg ${getTierTextColor(c.faixa)}`}>{c.pct}% — {c.faixa}</span>
                                    </div>

                                    {/* Progress Bar for the channel */}
                                    <div className="h-2 w-full bg-secondary rounded-full overflow-hidden">
                                      <div
                                        className={`h-full transition-all duration-500 ${getTierTextColor(c.faixa).replace('text-', 'bg-')}`}
                                        style={{ width: `${Math.min(100, c.pct)}%` }}
                                      />
                                    </div>

                                    {/* Ritmo diário */}
                                    <div className="bg-secondary/40 rounded-lg px-4 py-3 border border-border/10 flex flex-wrap items-center justify-between gap-3">
                                      <span className="text-xs font-mono uppercase text-muted-foreground font-bold">
                                        ⚡ Ritmo diário ({pace.businessDaysRemaining} dias úteis restantes)
                                      </span>
                                      <span className="text-sm font-mono text-muted-foreground">
                                        Atual: <span className="text-foreground font-bold">{fmt(pace.current)}/dia</span>
                                        {"  "}· Necessário: <span className="text-foreground font-bold">{fmt(pace.needed)}/dia</span>
                                      </span>
                                      <span className={`text-sm font-mono font-bold ${pace.onTrack ? "text-green-500" : "text-destructive"}`}>
                                        {pace.onTrack ? "🟢 no ritmo" : "🔴 abaixo do ritmo"}
                                      </span>
                                    </div>

                                    {/* Níveis de atingimento cadastrados no sistema */}
                                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                      {(["start", "media", "top", "bonus"] as TierKey[]).map(k => {
                                        const t = tierInfo(c, k);
                                        const st = TIER_STYLE[k];
                                        return (
                                          <div
                                            key={k}
                                            className={`rounded-xl border p-3 text-center ${st.box} ${t.reached ? "ring-2 ring-current" : "opacity-90"}`}
                                          >
                                            <p className={`text-xs font-mono font-bold uppercase ${st.text}`}>
                                              {st.name} {t.label}
                                            </p>
                                            <p className="text-xl font-mono font-bold text-foreground mt-1">{fmt(t.target)}</p>
                                            <p className={`text-xs font-mono mt-0.5 ${st.text}`}>Comissão: {t.comissaoLabel}</p>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  </div>

                                );
                              })}
                            </div>
                          </div>

                          {/* Coach Motivation Quote */}
                          <div className="bg-primary/5 rounded-xl px-4 py-3 border-l-4 border-primary/40 mt-2">
                            <p className="text-sm font-mono text-primary italic leading-relaxed">
                              💬 "{allQuotes[qi]}"
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  });
                })()}
              </div>
            </div>

            {/* Coaching Section - Team Message */}
            <div className="bg-gradient-to-r from-accent/5 to-primary/5 rounded-xl p-6 border border-accent/20" data-pdf-section>
              <h2 className="text-sm font-mono uppercase tracking-widest text-foreground mb-3 flex items-center gap-2">
                🏆 Mensagem do Coach para o Time
              </h2>
              <div className="space-y-3 text-sm font-mono text-muted-foreground leading-relaxed">
                <p>
                  <span className="text-foreground font-bold">Time,</span> os números do período mostram onde estamos — mas o mais importante é 
                  <span className="text-primary font-bold"> onde podemos chegar</span>. Cada meta é alcançável quando dividida em ações diárias.
                </p>
                <p>
                  📞 <span className="font-bold text-foreground">Prospecção ativa</span> é o combustível das vendas. Não espere o cliente ligar — 
                  ligue primeiro, visite, mande aquela mensagem no WhatsApp. O vendedor que mais prospecta é o que mais vende.
                </p>
                <p>
                  🤝 <span className="font-bold text-foreground">Follow-up</span> é onde mora o dinheiro. 80% das vendas acontecem após o 5º contato. 
                  Se você desistiu no 2º, deixou dinheiro na mesa.
                </p>
                <p>
                  🔥 <span className="font-bold text-foreground">Atitude vencedora:</span> vendedor bom não reclama do mercado — se adapta e vende. 
                  O mercado está difícil para quem fica parado. Para quem age, sempre há oportunidades.
                </p>
                <p className="text-primary font-bold text-base pt-2 text-center">
                  💪 "Metas existem para serem batidas. E quem bate meta uma vez, bate sempre!" 🚀
                </p>
              </div>
            </div>


            {/* AI Analysis */}
            {aiResponse && (
              <div className="border-t border-border pt-6" data-pdf-section>
                <h2 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4 flex items-center gap-2">
                  🧠 Análise da Inteligência Artificial
                </h2>
                <div className="prose prose-sm max-w-none dark:prose-invert font-mono text-foreground">
                  <ReactMarkdown>{aiResponse}</ReactMarkdown>
                </div>
              </div>
            )}

            {generating && (
              <div className="flex items-center gap-3 py-6 justify-center">
                <Loader2 className="w-5 h-5 animate-spin text-primary" />
                <span className="text-sm font-mono text-muted-foreground">Analisando dados com IA...</span>
              </div>
            )}

            {/* Director Signature Input (fora do PDF) */}
            <div className="border-t border-border pt-8 mt-8 print:hidden" data-html2canvas-ignore>
              <h2 className="text-sm font-mono uppercase tracking-widest text-muted-foreground mb-4">
                ✍️ Aprovação da Diretoria
              </h2>
              <div className="flex flex-col items-center gap-2 py-2">
                <div className="w-full max-w-md">
                  <label className="text-xs font-mono text-muted-foreground block mb-1.5">Nome do Diretor</label>
                  <input
                    type="text"
                    value={signature}
                    onChange={e => setSignature(e.target.value)}
                    placeholder="Nome completo do diretor responsável"
                    className="w-full px-4 py-3 bg-secondary border border-border rounded-lg text-sm font-mono text-foreground placeholder:text-muted-foreground"
                  />
                  <p className="text-xs font-mono text-muted-foreground mt-2">
                    ℹ️ O nome aparecerá na assinatura abaixo e no PDF exportado.
                  </p>
                </div>
              </div>
            </div>

            {/* Signature line (renderizada no PDF) */}
            <div className="border-t border-border pt-6 mt-4" data-pdf-section data-pdf-keep-with-previous>
              <div className="flex flex-col items-center gap-4 py-4">
                <div className="text-center pt-8">
                  <div className="border-t-2 border-foreground w-96 mx-auto pt-3">
                    <p className="text-xl font-mono font-bold text-foreground">{signature || "____________________________"}</p>
                    <p className="text-sm font-mono text-muted-foreground mt-1">Diretor(a) — Aprovação do Plano de Metas</p>
                    <p className="text-sm font-mono text-muted-foreground">{new Date().toLocaleDateString("pt-BR")}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 mt-4 print:hidden" data-html2canvas-ignore>
                  <div className="w-3 h-3 rounded-full bg-yellow-500 animate-pulse" />
                  <span className="text-xs font-mono text-muted-foreground">
                    Pendente de aprovação — preencha o nome e exporte como PDF para formalizar
                  </span>
                </div>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Preview Dialog */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-4xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="font-mono flex items-center gap-2">
              <FileText className="w-5 h-5" /> Pré-visualização — Plano de Metas
            </DialogTitle>
          </DialogHeader>
          <div className="flex gap-3 mb-4">
            <Button size="sm" className="gap-2 font-mono" onClick={handleExportPdf}>
              <Download className="w-4 h-4" /> Baixar PDF
            </Button>
            <Button variant="outline" size="sm" className="gap-2 font-mono" onClick={handlePrint}>
              <Printer className="w-4 h-4" /> Imprimir
            </Button>
          </div>
          {printRef.current && (
            <div className="border border-border rounded-lg p-4 bg-card" dangerouslySetInnerHTML={{ __html: printRef.current.innerHTML }} />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default MetasAiPlan;
