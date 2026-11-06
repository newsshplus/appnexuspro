import { useState, useRef, useCallback, useEffect } from "react";
import { AnimatedCard } from "./AnimatedComponents";
import { Shield, Sparkles, Loader2, Upload, X, Image as ImageIcon, TrendingDown, AlertTriangle, Info, CheckCircle, Search } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

async function identifyViaClient(ean: string, sku: string): Promise<any> {
  const { data: rows } = await supabase.from("system_settings").select("key, value");
  const s: Record<string, string> = {};
  (rows || []).forEach((r: any) => { s[r.key] = String(r.value ?? "").trim(); });

  let skuInfo = "";
  if (sku) {
    const { data: p } = await (supabase as any).from("magento_product_reports").select("name").eq("sku", sku).limit(1).maybeSingle();
    if (p?.name) skuInfo = `Nome no Magento: ${p.name}`;
  }
  let feed: any = null;
  if (ean) {
    const { data: f } = await (supabase as any).from("google_feed_products").select("*").eq("gtin", ean).maybeSingle();
    feed = f;
  }
  const prompt = `Você é um especialista em catálogo de produtos e análise tributária.
${ean ? `EAN/GTIN: ${ean}` : ""}
${sku ? `SKU: ${sku}` : ""}
${feed ? `Google Feed: ${feed.title} / ${feed.brand} / ${feed.description}` : ""}
${skuInfo}
Identifique o produto e responda APENAS um JSON válido:
{"name":"","brand":"","category":"","description":"descrição focada em materiais e função","main_materials":[""],"ncm":"8 dígitos","technical_specs":{}}`;

  const routeModels = (prov: string) =>
    ["docs", "complex", "copy", "images"]
      .filter((t) => (s[`route_${t}_provider`] || "").toLowerCase().includes(prov))
      .map((t) => s[`route_${t}_model`]).filter(Boolean);

  const attempts: { name: string; url: string; key: string; model: string }[] = [];
  if (s.ninerouter_key && s.ninerouter_url) {
    let base = s.ninerouter_url.replace(/\/+$/, "");
    if (!/\/v1$/.test(base)) base += "/v1";
    const models = [...routeModels("9router"), ...(s.ninerouter_models || "").split(",")].map((m) => m.trim().replace(/^9router\//, "")).filter(Boolean);
    [...new Set(models)].forEach((model) => attempts.push({ name: `9Router ${model}`, url: `${base}/chat/completions`, key: s.ninerouter_key, model }));
  }
  const groqKeys = [...new Set([s.groq_api_key_1, s.groq_api_key_2, s.groq_api_key_3, s.groq_api_key].filter(Boolean))];
  const groqModels = [...new Set([...routeModels("groq").map((m) => m.replace(/^groq\//, "")), "llama-3.3-70b-versatile"])];
  groqKeys.forEach((key) => groqModels.forEach((model) => attempts.push({ name: `Groq ${model}`, url: "https://api.groq.com/openai/v1/chat/completions", key, model })));
  if (!attempts.length) throw new Error("Nenhum provedor de IA cadastrado (9Router ou Groq) no painel Admin.");

  const errors: string[] = [];
  for (const a of attempts) {
    try {
      const r = await fetch(a.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${a.key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: a.model, messages: [{ role: "user", content: prompt }], temperature: 0.2 }),
      });
      if (!r.ok) { errors.push(`${a.name}: ${r.status}`); continue; }
      const j = await r.json();
      const content: string = j.choices?.[0]?.message?.content || "";
      const match = content.replace(/```json|```/g, "").match(/\{[\s\S]*\}/);
      if (!match) { errors.push(`${a.name}: resposta inválida`); continue; }
      const info = JSON.parse(match[0]);
      return { ean: ean || null, ...info, image_url: feed?.image_link || null };
    } catch (e: any) {
      errors.push(`${a.name}: ${e.message?.includes("fetch") ? "bloqueado pelo navegador" : e.message}`);
    }
  }
  throw new Error(`Falha na IA — ${errors.join(" | ")}`);
}

interface Cenario {
  tipo: string;
  risco: "BAIXO" | "MEDIO" | "ALTO";
  ncm: string;
  confianca: number;
  ii_percent: number;
  ipi_percent: number;
  pis_cof: string | null;
  icms_est: string | null;
  embasamento_nesh: string;
  fundamento_menor_taxa: string;
  exposicao_multa: string;
}

const AiProcessing = () => {
  const [ean, setEan] = useState("");
  const [sku, setSku] = useState("");
  const [description, setDescription] = useState("");
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [imageBase64, setImageBase64] = useState<string | null>(null);
  const [processing, setProcessing] = useState(false);
  const [identifying, setIdentifying] = useState(false);
  const [cenarios, setCenarios] = useState<Cenario[]>([]);
  const [productDetails, setProductDetails] = useState<any>(null);
  const [selectedEngine, setSelectedEngine] = useState("google/gemini-2.5-flash");
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dropZoneRef = useRef<HTMLDivElement>(null);
  const [dragOver, setDragOver] = useState(false);

  const handleImageFile = useCallback((file: File) => {
    if (!file.type.startsWith("image/")) { toast.error("Apenas imagens são aceitas."); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error("Imagem muito grande (max 10MB)."); return; }
    const reader = new FileReader();
    reader.onload = (e) => {
      const base64 = e.target?.result as string;
      setImagePreview(base64);
      setImageBase64(base64);
    };
    reader.readAsDataURL(file);
  }, []);

  // Ctrl+V paste support
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          e.preventDefault();
          const file = item.getAsFile();
          if (file) handleImageFile(file);
          return;
        }
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [handleImageFile]);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const file = e.dataTransfer.files[0];
    if (file) handleImageFile(file);
  };

  const removeImage = () => { setImagePreview(null); setImageBase64(null); };

  const handleIdentifyProduct = async () => {
    if (!ean.trim() && !sku.trim()) { 
      toast.error("Insira um EAN ou SKU para identificar."); 
      return; 
    }
    setIdentifying(true);
    try {
      let data: any = null;
      try {
        const r = await supabase.functions.invoke("identify-product", {
          body: { ean: ean.trim() || undefined, sku: sku.trim() || undefined },
        });
        if (!r.error && !r.data?.error && r.data?.name) data = r.data;
      } catch { /* usa alternativa abaixo */ }
      if (!data) {
        // Servidor falhou: usa 9Router e Groq cadastrados direto pela tela
        data = await identifyViaClient(ean.trim(), sku.trim());
      }
      setProductDetails(data);
      setDescription(`${data.name} - ${data.brand}\nCategoria: ${data.category}\nDescrição: ${data.description}\nMateriais: ${data.main_materials?.join(", ")}`);
      if (data.image_url) setImagePreview(data.image_url);
      toast.success("Produto identificado!");
    } catch (e: any) {
      toast.error(e.message || "Erro ao identificar produto");
    } finally {
      setIdentifying(false);
    }
  };

  const handleAudit = async () => {
    if (!description.trim() && !imageBase64) { toast.error("Forneça uma descrição ou imagem."); return; }
    setProcessing(true);
    setCenarios([]);
    try {
      const { data, error } = await supabase.functions.invoke("classify-ncm", {
        body: { 
          description: description.trim(), 
          imageBase64,
          engine: selectedEngine
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      setCenarios(data.cenarios || []);
    } catch (e: any) {
      toast.error(e.message || "Erro na classificação");
    } finally {
      setProcessing(false);
    }
  };

  const riscoColor = (r: string) => {
    if (r === "BAIXO") return { bg: "bg-chart-up/10", text: "text-chart-up", border: "border-chart-up/20" };
    if (r === "MEDIO") return { bg: "bg-yellow-400/10", text: "text-yellow-400", border: "border-yellow-400/20" };
    return { bg: "bg-chart-down/10", text: "text-chart-down", border: "border-chart-down/20" };
  };

  return (
    <div className="space-y-6">
      {/* Engine badge */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <label className="text-xs font-mono font-bold text-muted-foreground uppercase">IA Engine:</label>
          <select 
            value={selectedEngine}
            onChange={(e) => setSelectedEngine(e.target.value)}
            className="bg-secondary border border-border rounded px-2 py-1 text-[10px] font-mono font-bold text-primary focus:outline-none focus:ring-1 focus:ring-primary"
          >
            <option value="google/gemini-2.5-flash">GEMINI 2.5 FLASH (Next)</option>
            <option value="groq/openai/gpt-oss-120b">GPT-OSS 120B (Groq - Free Tier)</option>
            <option value="grok/grok-2">GROK 2 (X.AI)</option>
            <option value="openai/gpt-4o">GPT-4o (OpenAI)</option>
          </select>
        </div>
        <div className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary/10 border border-primary/20">
          <Sparkles className="w-4 h-4 text-primary" />
          <span className="text-xs font-mono font-bold text-primary uppercase">
            ENGINE: {selectedEngine.split("/")[1]?.toUpperCase() || selectedEngine.toUpperCase()}
          </span>
        </div>
      </div>

      {/* identification Inputs */}
      <AnimatedCard delay={0.05} hover={false} className="rounded-lg border border-border bg-card p-6">
        <div className="flex flex-col sm:flex-row gap-4 items-end">
          <div className="flex-1 space-y-2">
            <label className="text-xs font-mono font-bold text-muted-foreground uppercase">EAN/GTIN</label>
            <input 
              value={ean}
              onChange={(e) => setEan(e.target.value)}
              placeholder="Ex: 789..."
              className="w-full px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono focus:ring-2 focus:ring-primary outline-none"
            />
          </div>
          <div className="flex-1 space-y-2">
            <label className="text-xs font-mono font-bold text-muted-foreground uppercase">SKU Próprio (Opcional)</label>
            <input 
              value={sku}
              onChange={(e) => setSku(e.target.value)}
              placeholder="Ex: SKU-123..."
              className="w-full px-4 py-2.5 bg-secondary border border-border rounded-lg text-sm font-mono focus:ring-2 focus:ring-primary outline-none"
            />
          </div>
          <button 
            onClick={handleIdentifyProduct}
            disabled={identifying || (!ean.trim() && !sku.trim())}
            className="px-6 py-2.5 rounded-lg bg-secondary border border-border text-xs font-mono font-bold hover:bg-secondary/80 transition-colors disabled:opacity-50 flex items-center gap-2"
          >
            {identifying ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            IDENTIFICAR PRODUTO
          </button>
        </div>
      </AnimatedCard>

      {/* Input area */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Image upload */}
        <AnimatedCard delay={0.1} hover={false} className="rounded-lg border border-border bg-card p-6">
          <div
            ref={dropZoneRef}
            onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
            className={`relative flex flex-col items-center justify-center min-h-[280px] rounded-lg border-2 border-dashed transition-colors ${
              dragOver ? "border-primary bg-primary/5" : imagePreview ? "border-border bg-secondary/30" : "border-border/50 bg-secondary/20"
            }`}
          >
            <AnimatePresence mode="wait">
              {imagePreview ? (
                <motion.div key="preview" initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
                  className="relative w-full h-full flex items-center justify-center p-4">
                  <img src={imagePreview} alt="Upload" className="max-h-[250px] max-w-full object-contain rounded-lg" />
                  <button onClick={removeImage}
                    className="absolute top-2 right-2 w-8 h-8 rounded-full bg-card border border-border flex items-center justify-center hover:bg-destructive/10 transition-colors">
                    <X className="w-4 h-4 text-muted-foreground hover:text-destructive" />
                  </button>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1 rounded-md bg-card/80 border border-border">
                    <span className="text-[10px] font-mono text-muted-foreground uppercase">Imagem Pronta</span>
                  </div>
                </motion.div>
              ) : (
                <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                  className="flex flex-col items-center gap-3 py-8">
                  <div className="w-16 h-16 rounded-lg bg-secondary border border-border flex items-center justify-center">
                    <ImageIcon className="w-8 h-8 text-muted-foreground/50" />
                  </div>
                  <div className="text-center">
                    <p className="text-sm font-mono font-bold text-foreground">UPLOAD DE EVIDÊNCIA</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Copie a imagem e aperte <span className="text-primary font-mono">Ctrl+V</span> ou <span className="text-primary font-mono">Arraste</span> para cá.
                    </p>
                  </div>
                  <button
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 rounded-md border border-border text-xs font-mono text-foreground hover:bg-secondary transition-colors"
                  >
                    SELECIONAR ARQUIVO
                  </button>
                  <input ref={fileInputRef} type="file" accept="image/*" className="hidden"
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageFile(f); e.target.value = ""; }} />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </AnimatedCard>

        {/* Description + button */}
        <AnimatedCard delay={0.15} hover={false} className="rounded-lg border border-border bg-card p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-primary" />
              <span className="text-sm font-mono font-bold text-foreground">AUDITORIA FISCAL COMPLETA</span>
            </div>
            <span className="px-2 py-0.5 rounded border border-chart-up/20 bg-chart-up/5 text-chart-up text-[10px] font-mono">FOCO NESH 2024</span>
          </div>

          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Descreva o produto com detalhes técnicos: material (plástico, metal, tecido), função, componentes e aplicação final..."
            className="flex-1 min-h-[160px] px-4 py-3 bg-secondary border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none mb-4"
          />

          <button
            onClick={handleAudit}
            disabled={processing || (!description.trim() && !imageBase64)}
            className="w-full px-5 py-3.5 rounded-lg bg-primary text-primary-foreground font-mono text-sm font-bold hover:bg-primary/90 transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {processing ? <Loader2 className="w-5 h-5 animate-spin" /> : <Sparkles className="w-5 h-5" />}
            AUDITAR E CLASSIFICAR PRODUTO
          </button>
        </AnimatedCard>
      </div>

      {/* Processing animation */}
      <AnimatePresence>
        {processing && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
            className="flex flex-col items-center py-12 gap-4">
            <div className="relative">
              <div className="w-20 h-20 rounded-full border-2 border-primary/20 flex items-center justify-center">
                <Sparkles className="w-10 h-10 text-primary animate-pulse" />
              </div>
              <div className="absolute inset-0 rounded-full border-2 border-primary/10 animate-ping" />
            </div>
            <p className="font-mono text-sm text-foreground">Analisando com IA Gemini...</p>
            <p className="text-xs text-muted-foreground">Consultando TIPI, NESH e base NCM</p>
            <div className="flex gap-1">
              {[0, 1, 2, 3, 4].map((i) => (
                <motion.div key={i} animate={{ opacity: [0.3, 1, 0.3] }}
                  transition={{ duration: 1.2, repeat: Infinity, delay: i * 0.2 }}
                  className="w-2 h-2 rounded-full bg-primary" />
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Results: Cenários */}
      <AnimatePresence>
        {cenarios.length > 0 && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-mono uppercase tracking-widest text-muted-foreground">Cenários Auditados</h3>
              <div className="px-3 py-1 rounded-md bg-primary/10 border border-primary/20">
                <span className="text-xs font-mono text-primary">MELHOR ALÍQUOTA / IPI</span>
              </div>
            </div>

            {cenarios.map((c, idx) => {
              const rc = riscoColor(c.risco);
              return (
                <motion.div key={idx} initial={{ opacity: 0, y: 15 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.15 }}
                  className="rounded-lg border border-border bg-card overflow-hidden">
                  {/* Header row */}
                  <div className="p-5 border-b border-border">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex-1 min-w-[200px]">
                        <div className="flex items-center gap-3 mb-2">
                          <p className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground">{c.tipo}</p>
                          <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold border ${rc.bg} ${rc.text} ${rc.border}`}>
                            RISCO {c.risco}
                          </span>
                        </div>
                        <p className="text-3xl font-mono font-bold text-foreground tracking-tight">{c.ncm}</p>
                        {/* Confidence bar */}
                        <div className="mt-2 flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-secondary overflow-hidden">
                            <motion.div initial={{ width: 0 }} animate={{ width: `${c.confianca}%` }}
                              transition={{ duration: 1, delay: 0.3 }}
                              className="h-full rounded-full bg-primary" />
                          </div>
                          <span className="text-xs font-mono text-muted-foreground">{c.confianca}%</span>
                        </div>
                      </div>

                      {/* Tax badges */}
                      <div className="flex gap-3">
                        <div className="p-3 rounded-lg bg-secondary border border-border text-center min-w-[80px]">
                          <p className="text-[10px] font-mono text-muted-foreground mb-0.5">II</p>
                          <p className="text-sm font-mono font-bold text-foreground">{c.ii_percent}%</p>
                        </div>
                        <div className={`p-3 rounded-lg text-center min-w-[80px] ${
                          c.ipi_percent === 0 ? "bg-primary text-primary-foreground" : "bg-secondary border border-border"
                        }`}>
                          <p className={`text-[10px] font-mono mb-0.5 ${c.ipi_percent === 0 ? "text-primary-foreground/70" : "text-muted-foreground"}`}>
                            IPI (AUDITORIA)
                          </p>
                          <p className={`text-sm font-mono font-bold ${c.ipi_percent === 0 ? "" : "text-foreground"}`}>{c.ipi_percent}%</p>
                        </div>
                        <div className="p-3 rounded-lg bg-secondary border border-border text-center min-w-[80px]">
                          <p className="text-[10px] font-mono text-muted-foreground mb-0.5">PIS/COF</p>
                          <p className="text-sm font-mono font-bold text-foreground">{c.pis_cof || "—"}</p>
                        </div>
                        <div className="p-3 rounded-lg bg-secondary border border-border text-center min-w-[80px]">
                          <p className="text-[10px] font-mono text-muted-foreground mb-0.5">ICMS (EST)</p>
                          <p className="text-sm font-mono font-bold text-foreground">{c.icms_est || "—"}</p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Details row */}
                  <div className="p-5 grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* NESH */}
                    <div className="p-4 rounded-lg bg-secondary/50 border border-border">
                      <div className="flex items-center gap-2 mb-2">
                        <Info className="w-4 h-4 text-muted-foreground" />
                        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Embasamento NESH</p>
                      </div>
                      <p className="text-xs text-foreground italic leading-relaxed">"{c.embasamento_nesh}"</p>
                    </div>

                    {/* Fundamento */}
                    <div className="p-4 rounded-lg bg-secondary/50 border border-border">
                      <div className="flex items-center gap-2 mb-2">
                        <TrendingDown className="w-4 h-4 text-chart-up" />
                        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Fundamento da Menor Taxa</p>
                      </div>
                      <p className="text-xs text-foreground leading-relaxed">{c.fundamento_menor_taxa}</p>
                    </div>

                    {/* Exposição */}
                    <div className="p-4 rounded-lg bg-secondary/50 border border-border">
                      <div className="flex items-center gap-2 mb-2">
                        <AlertTriangle className="w-4 h-4 text-chart-down" />
                        <p className="text-[10px] font-mono uppercase tracking-wider text-muted-foreground">Exposição a Multa</p>
                      </div>
                      <p className="text-xs text-foreground leading-relaxed">{c.exposicao_multa}</p>
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default AiProcessing;
