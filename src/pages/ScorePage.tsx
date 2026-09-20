import { AnimatedPage } from "@/components/AnimatedComponents";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { Search, Brain, Upload, FileText, CheckCircle2, AlertCircle, MapPin, Phone, Mail, MessageCircle, Info } from "lucide-react";
import ScoreGauge from "@/components/ScoreGauge";
import DashboardHeader from "@/components/DashboardHeader";

export default function ScorePage() {
  const [docNumber, setDocNumber] = useState("");
  const [venda, setVenda] = useState("");
  const [entrada, setEntrada] = useState("");
  const [parcelas, setParcelas] = useState("1");
  const [reclameAqui, setReclameAqui] = useState("");
  const [loading, setLoading] = useState(false);
  const [scoreData, setScoreData] = useState<any>(null);
  const [attachments, setAttachments] = useState<File[]>([]);

  const handleSearch = async () => {
    if (!docNumber || !venda || !entrada || !parcelas) {
      toast.error("Preencha todos os campos comerciais e o CNPJ/CPF.");
      return;
    }
    setLoading(true);
    try {
      // Simulação da recomendação de IA e Score final para o frontend
      setTimeout(() => {
        const baseScore = Math.floor(Math.random() * 400) + 400;
        let rec = "Análise Manual";
        if (baseScore > 750) rec = "Aprovado";
        if (baseScore < 500) rec = "Recusado";

        setScoreData({
          score: baseScore,
          recomendacao: rec,
          justificativas: [
            `Entrada de R$ ${entrada} sobre o valor de R$ ${venda} diminui o risco de inadimplência inicial.`,
            `Parcelamento em ${parcelas}x exige estabilidade prolongada.`,
            reclameAqui ? `Reputação registrada: nota ${reclameAqui} impactou a análise cognitiva.` : "Sem dados de reclamação registrados.",
            "Validação de documentos em andamento (anexos PDF fornecidos)."
          ]
        });
        setLoading(false);
        toast.success("Análise de Risco concluída com IA.");
      }, 2000);
    } catch (e: any) {
      toast.error("Erro na análise: " + e.message);
      setLoading(false);
    }
  };

  return (
    <div className="p-3 sm:p-6 lg:p-8 overflow-auto">
      <AnimatedPage>
        <DashboardHeader title="Score Crédito" subtitle="Painel de Análise de Risco com IA" />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
          <Card className="border-border/40 shadow-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Search className="w-5 h-5 text-primary" /> Consultar Dados & Condições
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-xs font-bold text-muted-foreground uppercase mb-1 block">Documento (CNPJ/CPF)</label>
                <Input value={docNumber} onChange={e => setDocNumber(e.target.value)} placeholder="00.000.000/0000-00" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-muted-foreground uppercase mb-1 block">Valor da Venda (R$)</label>
                  <Input type="number" value={venda} onChange={e => setVenda(e.target.value)} placeholder="Ex: 15000" />
                </div>
                <div>
                  <label className="text-xs font-bold text-muted-foreground uppercase mb-1 block">Valor da Entrada (R$)</label>
                  <Input type="number" value={entrada} onChange={e => setEntrada(e.target.value)} placeholder="Ex: 5000" />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-muted-foreground uppercase mb-1 block">Qtd. Parcelas</label>
                  <Input type="number" value={parcelas} onChange={e => setParcelas(e.target.value)} placeholder="Ex: 12" />
                </div>
                <div>
                  <label className="text-xs font-bold text-muted-foreground uppercase mb-1 block">Nota Reclame Aqui (0-10)</label>
                  <Input type="number" value={reclameAqui} onChange={e => setReclameAqui(e.target.value)} placeholder="Opcional" />
                </div>
              </div>

              <div className="pt-4 border-t">
                <label className="text-xs font-bold text-muted-foreground uppercase mb-2 flex items-center gap-2">
                  <Upload className="w-4 h-4" /> Upload de Arquivos (PDF/Anexos)
                </label>
                <div className="flex items-center gap-2">
                  <Input type="file" multiple accept=".pdf,.jpg,.jpeg,.png" onChange={(e) => {
                    if (e.target.files) {
                      setAttachments(Array.from(e.target.files));
                    }
                  }} />
                </div>
                {attachments.length > 0 && (
                  <p className="text-xs text-primary mt-2">{attachments.length} arquivo(s) selecionado(s).</p>
                )}
              </div>

              <Button onClick={handleSearch} disabled={loading} className="w-full mt-4">
                {loading ? "Analisando via IA..." : "Gerar Análise de Crédito"}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-border/40 shadow-xl">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-lg">
                <Brain className="w-5 h-5 text-primary" /> Painel de Análise por IA
              </CardTitle>
            </CardHeader>
            <CardContent>
              {scoreData ? (
                <div className="space-y-6">
                  <div className="flex flex-col items-center">
                    <ScoreGauge score={scoreData.score} size={200} />
                    <div className="mt-4">
                      <Badge className={
                        scoreData.recomendacao === 'Aprovado' ? 'bg-emerald-500 text-white' : 
                        scoreData.recomendacao === 'Recusado' ? 'bg-red-500 text-white' : 'bg-yellow-500 text-black'
                      }>
                        Recomendação: {scoreData.recomendacao}
                      </Badge>
                    </div>
                  </div>

                  <div className="bg-muted/30 p-4 rounded-xl border">
                    <h4 className="text-xs font-bold uppercase text-muted-foreground mb-3 flex items-center gap-2">
                      <Info className="w-4 h-4" /> Resumo das Justificativas (IA)
                    </h4>
                    <ul className="space-y-2">
                      {scoreData.justificativas.map((j: string, i: number) => (
                        <li key={i} className="flex items-start gap-2 text-sm">
                          <CheckCircle2 className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                          <span>{j}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-16 text-muted-foreground text-center">
                  <FileText className="w-12 h-12 mb-4 opacity-20" />
                  <p className="text-sm">Preencha os dados e execute a análise para visualizar a recomendação da IA e o Score Final.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </AnimatedPage>
    </div>
  );
}
