import React, { useState, useMemo, useEffect } from "react";
import AppSidebar from "@/components/AppSidebar";
import { AnimatedPage } from "@/components/AnimatedComponents";
import {
  Search,
  Image as ImageIcon,
  ExternalLink,
  X,
  Info,
  Package,
  ArrowLeft,
  Loader2,
  Sparkles,
  Send,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import ReactMarkdown from "react-markdown";
import { toast } from "sonner";

// Dados Simulados
// Os produtos reais são carregados do banco de dados (google_feed_products)

const IntranetBuscaPage = () => {
  const [termoBusca, setTermoBusca] = useState("");
  const [termoPesquisado, setTermoPesquisado] = useState("");
  const [imagemAmpliada, setImagemAmpliada] = useState<string | null>(null);
  const [visualizandoDetalhes, setVisualizandoDetalhes] = useState<string | null>(null);
  const [produtos, setProdutos] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const normalizeString = (str: string) => {
    return str.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  };

  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiContent, setAiContent] = useState<string>("");
  const [aiQuestion, setAiQuestion] = useState<string>("");
  const [aiProduct, setAiProduct] = useState<any>(null);

  const fetchProdutos = async (searchQuery?: string) => {
    setLoading(true);
    try {
      let query = supabase
        .from('google_feed_products')
        .select('product_id, title, description, image_link, link, brand, price');

      if (searchQuery) {
        const q = searchQuery.trim();
        // Search by SKU (product_id), title or description
        query = query.or(`product_id.ilike.%${q}%,title.ilike.%${q}%,description.ilike.%${q}%`);
      }

      const { data, error } = await query.limit(50);

      if (error) throw error;

      if (data) {
        const mapped = data.map(p => ({
          id: p.product_id,
          nome: p.title,
          descricao: p.description,
          imagemUrl: p.image_link,
          originalLink: p.link,
          marca: p.brand,
          preco: p.price,
          googleShopping: p.brand?.toLowerCase() !== 'strom'
        }));
        setProdutos(mapped);
      }
    } catch (error) {
      console.error("Error fetching products:", error);
    } finally {
      setLoading(false);
    }
  };

  const runAiBriefing = async (produto: any, question?: string) => {
    setAiProduct(produto);
    setAiOpen(true);
    setAiLoading(true);
    setAiContent("");
    try {
      // Tenta enriquecer com descrição longa do cache
      const { data: extra } = await supabase
        .from("product_info_cache")
        .select("description,technical_specs")
        .eq("ean", produto.id)
        .maybeSingle();
      const longDescription = (extra?.description || "") +
        (extra?.technical_specs ? `\n\nEspecificações técnicas: ${JSON.stringify(extra.technical_specs)}` : "");

      const { data, error } = await supabase.functions.invoke("ai-product-knowledge", {
        body: {
          sku: produto.id,
          title: produto.nome,
          description: produto.descricao,
          longDescription: longDescription || null,
          brand: produto.marca,
          price: produto.preco,
          question: question?.trim() || null,
        },
      });
      if (error) throw error;
      setAiContent(data?.content || "Sem resposta da IA.");
    } catch (e: any) {
      toast.error("Falha na IA: " + (e.message || ""));
      setAiContent("");
    } finally {
      setAiLoading(false);
    }
  };

  useEffect(() => {
    fetchProdutos();
  }, []);

  const resultados = useMemo(() => {
    if (!termoPesquisado) return [];
    const normalizedTerm = normalizeString(termoPesquisado);
    
    return produtos;
  }, [produtos]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setVisualizandoDetalhes(null);
    setTermoPesquisado(termoBusca);
    await fetchProdutos(termoBusca);
  };

  const currentProductDetails = useMemo(() => {
    return produtos.find(p => p.id === visualizandoDetalhes);
  }, [visualizandoDetalhes, produtos]);

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1">
        <AnimatedPage className="p-6 max-w-5xl mx-auto">
          
          {/* Cabeçalho / Barra de Busca */}
          <header className="mb-10 flex flex-col items-center">
            <h1 className="text-4xl font-bold mb-8 text-primary flex items-center gap-2">
              <Package className="w-10 h-10" />
              Intranet Busca
            </h1>
            
            <form onSubmit={handleSearch} className="w-full max-w-2xl flex gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground w-5 h-5" />
                <Input 
                  placeholder="Pesquisar por SKU, título ou descrição..." 
                  className="pl-10 h-12 text-lg shadow-sm rounded-full border-muted-foreground/20 focus-visible:ring-primary"
                  value={termoBusca}
                  onChange={(e) => setTermoBusca(e.target.value)}
                />
              </div>
              <Button type="submit" className="h-12 px-8 rounded-full font-bold shadow-md transition-transform active:scale-95">
                Pesquisar
              </Button>
            </form>
          </header>

          <div className="space-y-8">
            {loading && (
              <div className="flex flex-col items-center justify-center py-20 animate-pulse">
                <Loader2 className="w-10 h-10 text-primary animate-spin mb-4" />
                <p className="text-muted-foreground font-mono text-sm">Carregando catálogo de produtos...</p>
              </div>
            )}
            
            {!loading && (
              <>
            {/* Visualização de Detalhes (Simulação de Página Interna) */}
            {visualizandoDetalhes && currentProductDetails ? (
              <div className="animate-in fade-in slide-in-from-left-4 duration-300">
                <Button 
                  variant="ghost" 
                  onClick={() => setVisualizandoDetalhes(null)}
                  className="mb-6"
                >
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  Voltar para os resultados
                </Button>
                
                <Card className="overflow-hidden border-none shadow-xl bg-card/50 backdrop-blur-sm">
                  <div className="grid grid-cols-1 md:grid-cols-2">
                    <div className="bg-muted flex items-center justify-center min-h-[300px]">
                      {currentProductDetails.imagemUrl ? (
                        <img 
                          src={currentProductDetails.imagemUrl} 
                          alt={currentProductDetails.nome}
                          className="max-h-full w-full object-cover cursor-pointer hover:opacity-90 transition-opacity"
                          onClick={() => setImagemAmpliada(currentProductDetails.imagemUrl)}
                        />
                      ) : (
                        <div className="flex flex-col items-center text-muted-foreground">
                          <ImageIcon className="w-20 h-20 mb-2 opacity-20" />
                          <span>Sem imagem disponível</span>
                        </div>
                      )}
                    </div>
                    <CardContent className="p-8 space-y-6">
                      <div>
                        <span className="text-xs font-bold text-primary uppercase tracking-widest">Detalhes do Produto</span>
                        <h2 className="text-3xl font-bold mt-1">{currentProductDetails.nome}</h2>
                        <p className="text-sm text-muted-foreground mt-1">ID: {currentProductDetails.id}</p>
                      </div>
                      
                      <div className="space-y-4">
                        <h3 className="font-semibold text-lg flex items-center gap-2">
                          <Info className="w-5 h-5 text-primary" />
                          Descrição Técnica
                        </h3>
                        <p className="text-muted-foreground leading-relaxed">
                          {currentProductDetails.descricao}
                        </p>
                      </div>

                      {currentProductDetails.preco && (
                        <div>
                          <h3 className="font-semibold text-lg">Preço Estimado</h3>
                          <p className="text-2xl font-bold text-primary">{currentProductDetails.preco}</p>
                        </div>
                      )}

                      <div className="pt-6 flex gap-3 flex-wrap">
                        <Button
                          className="flex-1 md:flex-initial h-12 px-6 gap-2 bg-gradient-to-r from-violet-600 to-fuchsia-600 hover:opacity-90 text-white"
                          onClick={() => runAiBriefing(currentProductDetails)}
                        >
                          <Sparkles className="w-4 h-4" />
                          Briefing IA do Vendedor Sênior
                        </Button>
                        {currentProductDetails.originalLink && (
                          <Button variant="outline" className="flex-1 md:flex-initial h-12 px-6 gap-2" asChild>
                            <a href={currentProductDetails.originalLink} target="_blank" rel="noopener noreferrer">
                              Ver no Google
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </div>
                </Card>
              </div>
            ) : termoPesquisado ? (
              /* Lista de Resultados */
              <div className="space-y-6 animate-in fade-in duration-500">
                <p className="text-sm text-muted-foreground">
                  Cerca de {resultados.length} resultados encontrados para "{termoPesquisado}"
                </p>

                {resultados.length > 0 ? (
                  <div className="space-y-8">
                    {resultados.map((produto) => (
                      <div key={produto.id} className="flex gap-4 md:gap-6 items-start group">
                        {/* Miniatura clicável */}
                        <div 
                          className="w-24 h-24 md:w-32 md:h-32 flex-shrink-0 bg-muted rounded-lg overflow-hidden border cursor-pointer hover:ring-2 ring-primary transition-all"
                          onClick={() => produto.imagemUrl && setImagemAmpliada(produto.imagemUrl)}
                        >
                          {produto.imagemUrl ? (
                            <img 
                              src={produto.imagemUrl} 
                              alt={produto.nome} 
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-muted-foreground/30">
                              <ImageIcon className="w-10 h-10" />
                            </div>
                          )}
                        </div>

                        {/* Conteúdo do Resultado */}
                        <div className="flex-1 space-y-1">
                          <div className="flex items-center gap-2">
                            {produto.googleShopping && (
                              <span className="bg-[#4285F4] text-white text-[10px] px-1.5 py-0.5 rounded font-bold uppercase">Google Shopping</span>
                            )}
                            <button 
                              onClick={() => setVisualizandoDetalhes(produto.id)}
                              className="text-xl font-medium text-blue-600 dark:text-blue-400 hover:underline text-left"
                            >
                              {produto.nome}
                            </button>
                          </div>
                          <p className="text-sm text-muted-foreground line-clamp-2 max-w-2xl">
                            {produto.descricao}
                          </p>
                          <div className="pt-2 flex flex-wrap gap-3 items-center">
                            <Button
                              variant="link"
                              size="sm"
                              className="px-0 h-auto text-primary"
                              onClick={() => setVisualizandoDetalhes(produto.id)}
                            >
                              Ver detalhes completos
                              <ExternalLink className="ml-1 w-3 h-3" />
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 text-xs"
                              onClick={() => runAiBriefing(produto)}
                            >
                              <Sparkles className="w-3 h-3 text-violet-500" />
                              Briefing IA
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-20 text-center space-y-4">
                    <div className="bg-muted w-16 h-16 rounded-full flex items-center justify-center mx-auto opacity-20">
                      <Search className="w-8 h-8" />
                    </div>
                    <p className="text-xl font-medium text-muted-foreground">
                      Nenhum produto encontrado para "<span className="text-foreground">{termoPesquisado}</span>"
                    </p>
                    <p className="text-sm text-muted-foreground">Tente utilizar palavras-chave mais genéricas ou verifique a ortografia.</p>
                  </div>
                )}
              </div>
            ) : (
              /* Estado Inicial / Sugestões */
              <div className="py-20 text-center space-y-6 opacity-40">
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4 max-w-3xl mx-auto">
                  {["Notebook", "Mouse", "Monitor", "Cadeira", "Teclado", "Fones"].map(tag => (
                    <Button 
                      key={tag} 
                      variant="outline" 
                      size="sm" 
                      className="rounded-full"
                      onClick={() => {
                        setTermoBusca(tag);
                        setTermoPesquisado(tag);
                        fetchProdutos(tag);
                      }}
                    >
                      {tag}
                    </Button>
                  ))}
                </div>
                <p className="text-muted-foreground">Explore os ativos da empresa pesquisando acima.</p>
              </div>
            )}
              </>
            )}
          </div>
        </AnimatedPage>

        {/* Modal de Imagem Ampliada (Simulação Google Images) */}
        <Dialog open={!!imagemAmpliada} onOpenChange={(open) => !open && setImagemAmpliada(null)}>
          <DialogContent className="max-w-4xl p-0 overflow-hidden bg-black/95 border-none">
            <div className="relative w-full h-full flex flex-col md:flex-row">
              <div className="flex-1 flex items-center justify-center p-4 min-h-[300px] md:h-[600px]">
                <img 
                  src={imagemAmpliada || ""} 
                  className="max-h-full max-w-full object-contain animate-in zoom-in-95 duration-300" 
                  alt="Visualização" 
                />
              </div>
              
              {/* Painel Lateral da Modal (Inspirado no Google) */}
              <div className="w-full md:w-80 bg-background p-6 flex flex-col justify-between">
                <div>
                  <DialogHeader>
                    <DialogTitle className="text-xl font-bold">Visualização de Ativo</DialogTitle>
                  </DialogHeader>
                  <div className="mt-6 space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Esta é uma visualização em alta definição do produto selecionado no catálogo da intranet.
                    </p>
                    <div className="bg-muted p-3 rounded-md flex items-center gap-3">
                      <Info className="w-5 h-5 text-primary" />
                      <span className="text-xs font-medium">Link verificado e seguro</span>
                    </div>
                  </div>
                </div>

                <div className="mt-8 space-y-3">
                  <Button 
                    className="w-full" 
                    onClick={() => {
                      const prod = produtos.find(p => p.imagemUrl === imagemAmpliada);
                      if (prod) setVisualizandoDetalhes(prod.id);
                      setImagemAmpliada(null);
                    }}
                  >
                    Ver Detalhes do Produto
                  </Button>
                  <DialogClose asChild>
                    <Button variant="outline" className="w-full">Fechar</Button>
                  </DialogClose>
                </div>
              </div>

              <DialogClose className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white hover:bg-black/70 md:hidden">
                <X className="h-4 w-4" />
              </DialogClose>
            </div>
          </DialogContent>
        </Dialog>

        {/* Dialog do Briefing IA do Vendedor Sênior */}
        <Dialog open={aiOpen} onOpenChange={setAiOpen}>
          <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-violet-500" />
                Briefing de Vendas — {aiProduct?.nome || "Produto"}
              </DialogTitle>
              <DialogDescription>
                Análise feita por uma IA simulando um vendedor sênior top-performer, com base em título, descrição e descrição longa do produto.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3 sticky top-0 bg-background py-2 z-10">
              <div className="flex gap-2">
                <Input
                  placeholder="Pergunta opcional (ex: o cliente diz que é caro, e agora?)"
                  value={aiQuestion}
                  onChange={(e) => setAiQuestion(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && aiProduct) runAiBriefing(aiProduct, aiQuestion); }}
                />
                <Button
                  onClick={() => aiProduct && runAiBriefing(aiProduct, aiQuestion)}
                  disabled={aiLoading}
                  className="gap-1"
                >
                  {aiLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Perguntar
                </Button>
              </div>
            </div>

            {aiLoading && !aiContent ? (
              <div className="py-16 flex flex-col items-center gap-3 text-muted-foreground">
                <Loader2 className="w-8 h-8 animate-spin text-violet-500" />
                <p className="text-sm">Analisando produto…</p>
              </div>
            ) : (
              <div className="prose prose-sm dark:prose-invert max-w-none">
                <ReactMarkdown>{aiContent}</ReactMarkdown>
              </div>
            )}
          </DialogContent>
        </Dialog>

      </main>
    </div>
  );
};

export default IntranetBuscaPage;
