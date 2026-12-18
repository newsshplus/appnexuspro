import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { DashboardHeader } from "@/components/DashboardHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Bot, Send, RotateCcw, ShieldCheck, UserRound, Loader2, FlaskConical, ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { HF_CHATBOT_PROMPT } from "@/lib/chatbot-prompt-hf";

type ChatMessage = { role: "user" | "assistant"; content: string; meta?: string; image?: string };

async function getFunctionErrorMessage(error: unknown): Promise<string> {
  const fallback = error instanceof Error ? error.message : "Não foi possível testar o chatbot.";
  const context = (error as { context?: unknown } | null)?.context;
  if (context instanceof Response) {
    const response = context.clone();
    const text = await response.text().catch(() => "");
    let detail = "";
    try {
      const payload = JSON.parse(text);
      detail = typeof payload?.error === "string" ? payload.error : payload?.error?.message || payload?.message || "";
    } catch {
      detail = text.trim().slice(0, 240);
    }
    if (detail) return `${detail} (HTTP ${response.status})`;
    if (response.status >= 500) {
      return `O servidor de funções falhou antes de executar o simulador (HTTP ${response.status}, sem mensagem). Publique de novo a função whatsapp-chatbot-test junto com a pasta _shared e veja os logs dela no servidor.`;
    }
    if (response.status === 404) return "A função whatsapp-chatbot-test não está publicada no servidor (HTTP 404).";
    return `${fallback} (HTTP ${response.status})`;
  }
  return fallback;
}

const DEFAULT_PROMPT = HF_CHATBOT_PROMPT;

export default function WhatsAppChatbotTestPage() {
  const { isAdmin } = useAuth();
  const [systemPrompt, setSystemPrompt] = useState(DEFAULT_PROMPT);
  const [draft, setDraft] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const [cart, setCart] = useState<any[]>([]);
  const [image, setImage] = useState<string>("");
  const [simId] = useState(() => crypto.randomUUID());
  const pickImage = (file?: File | null) => {
    if (!file || !file.type.startsWith("image/")) return;
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const scale = Math.min(1, 1024 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      setImage(canvas.toDataURL("image/jpeg", 0.82));
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const send = async () => {
    const message = draft.trim();
    if ((!message && !image) || loading) return;
    const sentImage = image;
    const history = messages.map(({ role, content }) => ({ role, content }));
    setMessages((current) => [...current, { role: "user", content: message || "📷 Foto enviada", image: sentImage || undefined }]);
    setDraft(""); setImage("");
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-chatbot-test", {
        body: { message, history, system_prompt: systemPrompt, cart, sim_id: simId, image: sentImage || undefined },
      });
      if (error) throw new Error(await getFunctionErrorMessage(error));
      if (!data?.ok) throw new Error(data?.error || "Resposta inválida do simulador.");
      if (Array.isArray(data.cart)) setCart(data.cart);
      setMessages((current) => [...current, {
        role: "assistant",
        content: data.reply,
        meta: `Simulação · ${data.model} · confiança ${Math.round(Number(data.confidence || 0) * 100)}% · ${data.handoff ? "encaminharia para atendimento humano" : "resposta automática"}${data.customer ? ` · ${data.customer}` : ""}${data.cart_note ? ` · ${data.cart_note}` : ""}${data.cart?.length ? ` · carrinho: ${data.cart.map((i: any) => `${i.quantity}x ${i.sku}`).join(", ")}` : ""}`,
      }]);
    } catch (error: any) {
      const message = await getFunctionErrorMessage(error);
      toast.error(message);
      setMessages((current) => [...current, { role: "assistant", content: `Não foi possível executar o teste: ${message}` }]);
    } finally {
      setLoading(false);
    }
  };

  if (!isAdmin) {
    return <div className="p-8"><Card><CardContent className="p-6">Apenas administradores podem aceder ao simulador.</CardContent></Card></div>;
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8 space-y-5">
      <DashboardHeader title="Simulador do Chatbot" subtitle="Teste respostas e instruções sem falar com clientes nem alterar a produção." />
      <Card className="border-primary/30 bg-primary/5">
        <CardContent className="flex items-start gap-3 p-4">
          <ShieldCheck className="h-5 w-5 text-primary mt-0.5 shrink-0" />
          <div className="space-y-1">
            <div className="font-semibold text-sm">Simulador igual ao atendimento real</div>
            <p className="text-sm text-muted-foreground">As mensagens ficam apenas nesta página. O simulador consulta a rota de IA configurada, mas consulta o Magento e o feed XML só para leitura (igual ao atendimento real), e se comporta como o atendimento real: ao finalizar, cria de verdade o carrinho na conta Magento do e-mail informado e a proposta no PDV (marcada como cliente de teste). Não grava conversas nem envia WhatsApp.</p>
            <div className="flex flex-wrap gap-2 pt-1">
              <Badge variant="outline">Aceita fotos</Badge>
              <Badge variant="outline">Checkout real</Badge>
              <Badge variant="outline">Sem envio externo</Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.8fr)]">
        <Card className="min-w-0">
          <CardHeader className="flex flex-row items-center justify-between space-y-0">
            <CardTitle className="flex items-center gap-2"><FlaskConical className="h-5 w-5" /> Conversa de teste</CardTitle>
            <Button size="sm" variant="outline" onClick={() => { setMessages([]); setCart([]); }} disabled={loading}><RotateCcw className="h-4 w-4 mr-2" /> Limpar teste</Button>
          </CardHeader>
          <CardContent className="space-y-4">
            <ScrollArea className="h-[420px] rounded-lg border bg-muted/20 p-3">
              <div className="space-y-3">
                {messages.length === 0 && <div className="h-[380px] flex flex-col items-center justify-center text-center text-muted-foreground gap-2"><Bot className="h-10 w-10" /><p className="text-sm">Escreva como se fosse um cliente e veja como o chatbot responde.</p><div className="flex flex-wrap justify-center gap-2"><Button size="sm" variant="outline" onClick={() => setDraft("Olá, gostaria de saber mais sobre os produtos.")}>Dúvida sobre produtos</Button><Button size="sm" variant="outline" onClick={() => setDraft("Quero falar com um atendente.")}>Pedir atendente</Button></div></div>}
                {messages.map((item, index) => <div key={index} className={`flex gap-2 ${item.role === "user" ? "justify-end" : "justify-start"}`}>
                  {item.role === "assistant" && <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0"><Bot className="h-4 w-4 text-primary" /></div>}
                  <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm whitespace-pre-wrap ${item.role === "user" ? "bg-primary text-primary-foreground" : "bg-muted"}`}>
                    {item.image && <img src={item.image} alt="Foto enviada" className="mb-2 max-h-48 rounded-lg" />}
                    {item.content}
                    {item.meta && <div className="mt-2 text-[10px] opacity-70">{item.meta}</div>}
                  </div>
                  {item.role === "user" && <div className="h-8 w-8 rounded-full bg-muted flex items-center justify-center shrink-0"><UserRound className="h-4 w-4" /></div>}
                </div>)}
                {loading && <div className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> O chatbot está a pensar...</div>}
              </div>
            </ScrollArea>
            <div className="flex gap-2 items-end">
              <label className="h-10 w-10 shrink-0 inline-flex items-center justify-center rounded-md border cursor-pointer hover:bg-muted" title="Enviar foto de produto" aria-label="Anexar foto">
                <ImagePlus className="h-4 w-4" />
                <input type="file" accept="image/*" className="hidden" onChange={(e) => { pickImage(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              <Textarea value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void send(); } }} placeholder="Escreva uma mensagem de teste..." rows={2} className="resize-none" />
              <Button onClick={() => void send()} disabled={(!draft.trim() && !image) || loading} size="icon" className="h-10 w-10 shrink-0" aria-label="Enviar mensagem de teste"><Send className="h-4 w-4" /></Button>
            </div>
            {image && <div className="flex items-center gap-2"><img src={image} alt="Pré-visualização" className="h-14 rounded-md border" /><Button size="sm" variant="ghost" onClick={() => setImage("")}>Remover foto</Button></div>}
            <p className="text-xs text-muted-foreground">Enter envia · Shift + Enter quebra linha</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Instruções do chatbot</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">Edite as instruções para testar diferentes comportamentos. Esta alteração vale apenas para esta sessão de teste e não altera a configuração das caixas WhatsApp.</p>
            <Textarea value={systemPrompt} onChange={(event) => setSystemPrompt(event.target.value)} rows={13} className="min-h-[260px]" />
            <Button variant="outline" className="w-full" onClick={() => setSystemPrompt(DEFAULT_PROMPT)}>Restaurar instruções de exemplo</Button>
            <div className="rounded-lg border p-3 text-xs text-muted-foreground space-y-1">
              <div className="font-semibold text-foreground">O que este teste valida</div>
              <p>Tom de voz, clareza, interpretação da mensagem, confiança da resposta e identificação de pedidos de atendimento humano.</p>
              <p>Catálogo, estoque, cadastro, carrinho e checkout funcionam como no atendimento real (o checkout cria um carrinho e uma proposta de teste de verdade). Só o envio ao WhatsApp fica desligado.</p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
