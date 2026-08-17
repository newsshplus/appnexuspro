import { useState } from "react";
import AppSidebar from "@/components/AppSidebar";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { 
  BookOpen, 
  MessageSquareHeart, 
  ArrowRight, 
  Download, 
  CheckCircle2, 
  Sparkles,
  MousePointerClick,
  Quote
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { useNavigate } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";

const BlogVendasPage = () => {
  const [showEbook, setShowEbook] = useState(false);
  const [selectedEbook, setSelectedEbook] = useState<any>(null);
  const navigate = useNavigate();

  const handleImportToStudio = (item: any) => {
    // Save to session storage to pass between pages
    const ideaData = {
      title: item.frase,
      context: `Por que funciona: ${item.pq}\n\nAplicação sugerida: ${item.app}`,
      source: "Ebook Frases Emocionais"
    };
    sessionStorage.setItem("imported_creative_idea", JSON.stringify(ideaData));
    navigate("/estudio-criativo");
  };

  const blogPostFrases = [
    {
      frase: "Imagine o alívio de finalmente resolver [problema específico].",
      explicacao: "Apela ao desejo de solucionar um problema e à emoção positiva de ver-se livre dele.",
      exemplo: "Imagine o alívio de finalmente resolver a complexidade da gestão de projetos com nossa nova ferramenta! Experimente agora."
    },
    {
      frase: "Não perca a chance de [benefício exclusivo] que só você merece.",
      explicacao: "Cria um senso de urgência e exclusividade, fazendo o cliente sentir que está perdendo algo valioso.",
      exemplo: "Não perca a chance de ter um treinamento personalizado com os maiores especialistas do mercado, um luxo que só você merece. Vagas limitadas!"
    },
    {
      frase: "Junte-se aos milhares que já transformaram [área da vida/negócio] com nosso [produto/serviço].",
      explicacao: "Utiliza a prova social e o desejo de pertencimento, mostrando que outros já obtiveram sucesso.",
      exemplo: "Junte-se aos milhares que já transformaram suas finanças com nosso guia prático. Seu sucesso começa aqui!"
    },
    {
      frase: "O que te impede de alcançar [objetivo desejado] hoje?",
      explicacao: "Desafia o cliente a refletir sobre seus obstáculos e posiciona o produto/serviço como a solução.",
      exemplo: "O que te impede de alcançar sua liberdade financeira hoje? Descubra o caminho com nosso curso online!"
    },
    {
      frase: "Sua jornada para [resultado ideal] começa com um simples clique.",
      explicacao: "Reduz a barreira de entrada, simplifica o processo e foca no resultado positivo final.",
      exemplo: "Sua jornada para uma pele radiante e saudável começa com um simples clique. Conheça nossa linha de produtos!"
    }
  ];

  const ebookFrases = [
    { frase: "Descubra o segredo que seus concorrentes não querem que você saiba.", pq: "Ativa a curiosidade e o desejo por vantagem competitiva.", app: "E-mail Marketing: Descubra o segredo que seus concorrentes não querem que você saiba para dobrar suas vendas!" },
    { frase: "Chega de [problema irritante]! Temos a solução definitiva.", pq: "Identifica uma dor comum e oferece alívio imediato.", app: "Chega de planilhas complicadas! Temos a solução definitiva para sua gestão financeira: nosso software intuitivo." },
    { frase: "Imagine a liberdade de [benefício incrível].", pq: "Projeta o cliente em um futuro desejável, associando a emoção à sua oferta.", app: "Imagine a liberdade de trabalhar de onde quiser com este guia completo para nômades digitais." },
    { frase: "Você está perdendo [benefício valioso] a cada dia que espera.", pq: "Cria um senso de urgência e um medo de perda.", app: "Você está perdendo clientes potenciais a cada dia que espera para otimizar seu SEO. Agende uma consultoria!" },
    { frase: "Garanta seu lugar entre os melhores em [área específica].", pq: "Apela ao desejo de reconhecimento, status e excelência.", app: "Com nosso programa de mentoria, garanta seu lugar entre os melhores em liderança de equipes." },
    { frase: "Sinta a confiança de estar no controle total de [processo].", pq: "Foca na segurança emocional e redução de ansiedade.", app: "Sinta a confiança de estar no controle total de sua logística com nosso painel em tempo real." },
    { frase: "Dê o primeiro passo para o [objetivo] que você sempre sonhou.", pq: "Valida sonhos e encoraja a ação imediata.", app: "Dê o primeiro passo para o corpo que você sempre sonhou com nosso plano nutricional." },
    { frase: "Você não precisa mais passar por [dor] sozinho(a).", pq: "Cria conexão, empatia e oferece suporte/comunidade.", app: "Você não precisa mais passar por crises de ansiedade sozinho. Conheça nossa rede de apoio profissional." },
    { frase: "Transforme seu [estado atual] em [estado desejado] em apenas [tempo].", pq: "Promessa de transformação rápida e tangível.", app: "Transforme seu Instagram em uma máquina de vendas em apenas 30 dias." },
    { frase: "O atalho que você procurava para [objetivo] está aqui.", pq: "Desejo humano por eficiência e menor esforço.", app: "O atalho que você procurava para aprender inglês fluente está em nossa metodologia imersiva." },
    { frase: "Pare de desperdiçar [recurso: tempo/dinheiro] com soluções que não funcionam.", pq: "Autoridade e proteção do patrimônio/tempo do cliente.", app: "Pare de desperdiçar dinheiro com anúncios que não convertem. Use nossa consultoria de tráfego pago." },
    { frase: "Sua vida nunca mais será a mesma após [experiência].", pq: "Antecipação e promessa de impacto duradouro.", app: "Sua vida nunca mais será a mesma após nossa mentoria de autoconhecimento." },
    { frase: "O que aconteceria se você pudesse dobrar seu [métrica] hoje?", pq: "Pergunta instigante que gera visualização de sucesso.", app: "O que aconteceria se você pudesse dobrar seu faturamento hoje? Descubra nosso método." },
    { frase: "Torne-se a referência que todos admiram em [nicho].", pq: "Desejo de status e autoridade social.", app: "Torne-se a referência que todos admiram em arquitetura sustentável com nosso curso avançado." },
    { frase: "A oportunidade de ouro para [benefício] acaba em poucas horas.", pq: "Escassez e urgência extrema.", app: "A oportunidade de ouro para adquirir seu lote com desconto acaba em poucas horas. Corra!" },
    { frase: "Reconquiste seu [tempo/saúde/energia] com uma decisão simples.", pq: "Foca na recuperação de algo perdido e valioso.", app: "Reconquiste seu tempo em família automatizando sua rotina administrativa com nosso app." },
    { frase: "Você está a um passo da maior revolução no seu [negócio/vida].", pq: "Proximidade do objetivo e grandiosidade do resultado.", app: "Você está a um passo da maior revolução no seu marketing digital. Clique e veja!" },
    { frase: "Experimente a sensação única de [benefício sensorial].", pq: "Conexão sensorial e emocional profunda.", app: "Experimente a sensação única de dirigir um carro de luxo sem o custo de manutenção com nosso plano de assinatura." },
    { frase: "Finalmente, uma solução que entende exatamente o que você sente.", pq: "Validação emocional e compreensão do problema.", app: "Finalmente, um seguro que entende exatamente o que o pequeno empreendedor sente." },
    { frase: "Seu futuro eu vai te agradecer por ter clicado aqui hoje.", pq: "Visão de longo prazo e gratidão futura.", app: "Seu futuro eu vai te agradecer por ter começado sua previdência privada hoje." }
  ];

  return (
    <div className="flex min-h-screen bg-background">
      <AppSidebar />
      <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-auto">
        <DashboardHeader
          title="Conteúdo de Vendas"
          subtitle="Blog posts e materiais ricos otimizados para conversão"
        />

        <div className="max-w-4xl mx-auto space-y-12 pb-20">
          {/* BLOG POST SECTION */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6"
          >
            <div className="text-center space-y-4">
              <Badge variant="outline" className="border-primary/30 text-primary px-4 py-1">Estratégia Digital</Badge>
              <h1 className="text-4xl font-extrabold tracking-tight lg:text-5xl text-foreground">
                Venda Mais no Digital: 5 Frases Emocionais que Conectam!
              </h1>
            </div>

            <Card className="border-none shadow-lg bg-card/50 backdrop-blur-sm">
              <CardContent className="p-6 md:p-8 space-y-8">
                <div className="prose prose-lg dark:prose-invert max-w-none">
                  <p className="text-xl leading-relaxed text-muted-foreground italic border-l-4 border-primary pl-6">
                    "No vasto universo digital, onde a atenção é um bem precioso, suas palavras são a ponte para o coração e o bolso do seu cliente. Descubra como 5 frases cuidadosamente elaboradas podem transformar a forma como você se conecta e, consequentemente, impulsiona suas vendas."
                  </p>
                </div>

                <div className="space-y-10">
                  {blogPostFrases.map((item, index) => (
                    <div key={index} className="space-y-4">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-primary text-primary-foreground flex items-center justify-center font-bold">
                          {index + 1}
                        </div>
                        <h3 className="text-2xl font-bold">{item.frase}</h3>
                      </div>
                      <div className="grid md:grid-cols-2 gap-6 pl-11">
                        <div className="space-y-2">
                          <span className="text-xs font-bold uppercase text-primary tracking-widest">Explicação</span>
                          <p className="text-muted-foreground">{item.explicacao}</p>
                        </div>
                        <div className="space-y-2">
                          <span className="text-xs font-bold uppercase text-primary tracking-widest">Exemplo de Uso</span>
                          <div className="p-3 rounded-lg bg-secondary/50 border border-border text-sm">
                            {item.exemplo}
                          </div>
                        </div>
                      </div>
                      {index < blogPostFrases.length - 1 && <Separator className="mt-8" />}
                    </div>
                  ))}
                </div>

                <Card className="bg-primary text-primary-foreground border-none mt-12 overflow-hidden relative">
                  <div className="absolute top-0 right-0 p-4 opacity-10">
                    <MousePointerClick size={80} />
                  </div>
                  <CardContent className="p-8 text-center space-y-4">
                    <h4 className="text-2xl font-bold italic">"Clique no link na bio para baixar o eBook com 20 frases emocionais otimizadas para vender mais no digital!"</h4>
                    <Button 
                      variant="secondary" 
                      size="lg" 
                      className="font-bold text-lg px-8"
                      onClick={() => setShowEbook(true)}
                    >
                      Ver Conteúdo do eBook <ArrowRight className="ml-2" />
                    </Button>
                  </CardContent>
                </Card>
              </CardContent>
            </Card>
          </motion.div>

          {/* EBOOK GENERATION SECTION */}
          {showEbook && (
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="space-y-8"
            >
              <div className="flex items-center gap-4 justify-center">
                <BookOpen className="w-10 h-10 text-primary" />
                <h2 className="text-3xl font-bold text-center">
                  Gerando Seu eBook Exclusivo: 20 Frases Emocionais para Vender Mais no Digital
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {ebookFrases.map((item, index) => (
                  <Card 
                    key={index} 
                    className="border-primary/10 hover:border-primary/30 transition-all cursor-pointer group relative overflow-hidden"
                    onClick={() => setSelectedEbook(item)}
                  >
                    <CardHeader className="pb-2">
                      <div className="flex justify-between items-start">
                        <Badge variant="secondary">Frase {index + 1}</Badge>
                        <Sparkles className="w-4 h-4 text-primary opacity-50 group-hover:animate-pulse" />
                      </div>
                      <CardTitle className="text-lg font-bold pt-2">"{item.frase}"</CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-3">
                      <p className="text-sm line-clamp-2 text-muted-foreground">{item.pq}</p>
                      <div className="flex justify-end pt-2">
                        <Button variant="ghost" size="sm" className="text-xs group-hover:text-primary transition-colors">
                          Ver Detalhes <ArrowRight size={12} className="ml-1" />
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>

              <Dialog open={!!selectedEbook} onOpenChange={() => setSelectedEbook(null)}>
                <DialogContent className="max-w-2xl">
                  <DialogHeader>
                    <DialogTitle className="text-2xl font-bold flex items-center gap-2">
                      <BookOpen className="text-primary" />
                      {selectedEbook?.frase}
                    </DialogTitle>
                    <DialogDescription>
                      Detalhes da estratégia emocional selecionada
                    </DialogDescription>
                  </DialogHeader>
                  
                  <div className="space-y-6 py-4">
                    <div className="space-y-2">
                      <h4 className="font-bold text-primary flex items-center gap-2 uppercase tracking-wider text-xs">
                        <CheckCircle2 size={14} className="text-green-500" /> 
                        Por que funciona
                      </h4>
                      <p className="text-lg leading-relaxed">{selectedEbook?.pq}</p>
                    </div>

                    <div className="space-y-2">
                      <h4 className="font-bold text-primary flex items-center gap-2 uppercase tracking-wider text-xs">
                        <Quote size={14} /> 
                        Exemplo de Aplicação
                      </h4>
                      <div className="p-4 rounded-xl bg-secondary/50 border-l-4 border-primary text-xl italic font-medium">
                        "{selectedEbook?.app}"
                      </div>
                    </div>

                    <div className="pt-4 flex gap-3">
                      <Button 
                        className="flex-1 h-12 bg-primary hover:bg-primary/90 text-white font-bold"
                        onClick={() => handleImportToStudio(selectedEbook)}
                      >
                        <Sparkles className="mr-2 w-5 h-5" />
                        Criar Plano de Ação no Estúdio
                      </Button>
                      <Button variant="outline" className="h-12" onClick={() => setSelectedEbook(null)}>
                        Fechar
                      </Button>
                    </div>
                  </div>
                </DialogContent>
              </Dialog>

              <div className="flex justify-center pt-8">
                <Button size="lg" className="h-16 px-12 text-xl font-bold bg-green-600 hover:bg-green-700 shadow-xl">
                  <Download className="mr-3" /> Baixar eBook Completo (PDF)
                </Button>
              </div>
            </motion.div>
          )}
        </div>
      </main>
    </div>
  );
};

export default BlogVendasPage;