import { useEffect, useMemo, useState } from "react";
import { HelpCircle, Loader2, MessageCircle, ShieldQuestion, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";
import { topicStats, type TopicMsg } from "@/lib/intelligence/conversationTopics";
import { Empty, Kpi, Loading, fetchAll, pct } from "./shared";

const MAX = 15000;
interface Advice { topic: string; answer: string; improve: string }

/** O que os clientes mais perguntam e onde travam, a partir das mensagens recebidas no WhatsApp. */
export default function ObjectionsTab() {
  const { isAdmin } = useAuth();
  const [days, setDays] = useState(30);
  const [msgs, setMsgs] = useState<TopicMsg[]>([]);
  const [loading, setLoading] = useState(true);
  const [advice, setAdvice] = useState<Advice[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    setLoading(true); setAdvice([]);
    const since = new Date(Date.now() - days * 86400000).toISOString();
    fetchAll<TopicMsg>((a, b) => (supabase as any).from("whatsapp_messages").select("conversation_id, content").eq("direction", "in").gte("created_at", since)
      .not("content", "is", null).order("created_at", { ascending: false }).order("id").range(a, b), MAX)
      .then((r) => { if (alive) setMsgs(r); })
      .catch((e) => { if (alive) { setMsgs([]); toast.error("Erro ao ler conversas: " + (e?.message || e)); } })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [days]);

  const { stats, conversations } = useMemo(() => topicStats(msgs), [msgs]);
  const askAi = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("objection-coach", { body: { topics: stats.slice(0, 6).map((s) => ({ label: s.label, conversations: s.conversations, examples: s.examples })) } });
    setBusy(false);
    if (error || (data as any)?.error) return void toast.error((data as any)?.error || "A IA não respondeu. Tente de novo.");
    setAdvice((data as any)?.items || []);
  };
  const topObjection = stats.find((s) => s.kind === "objecao");

  return (
    <div className="p-3 sm:p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-black flex items-center gap-2"><HelpCircle className="h-5 w-5 text-primary" /> Perguntas e objeções dos clientes</h2>
          <p className="text-xs text-muted-foreground">Cada conversa conta uma vez por tema. Telefones, e-mails e documentos são ocultados nos exemplos.</p>
        </div>
        <div className="flex gap-2">{[7, 30, 90].map((d) => <button key={d} onClick={() => setDays(d)} className={`h-8 px-3 text-xs rounded border ${days === d ? "bg-primary text-primary-foreground" : "bg-card"}`}>{d} dias</button>)}</div>
      </div>
      {loading ? <Loading /> : stats.length === 0 ? <Empty>Nenhuma pergunta ou objeção reconhecida no período.</Empty> : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Kpi icon={MessageCircle} label="Conversas lidas" value={conversations} sub={msgs.length >= MAX ? "limite de leitura: só as mais recentes" : `${msgs.length} mensagens recebidas`} />
            <Kpi icon={HelpCircle} label="Tema mais comum" value={<span className="text-base">{stats[0].label}</span>} sub={`${stats[0].conversations} conversas`} />
            <Kpi icon={ShieldQuestion} label="Principal objeção" value={<span className="text-base">{topObjection?.label || "—"}</span>} sub={topObjection ? `${topObjection.conversations} conversas` : ""} />
          </div>
          {isAdmin && <Button size="sm" onClick={() => void askAi()} disabled={busy}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}Sugerir respostas com IA</Button>}
          <div className="space-y-2">
            {stats.map((s) => {
              const a = advice.find((x) => x.topic === s.label);
              return (
                <Card key={s.id} className="p-3 text-xs space-y-2">
                  <div className="flex justify-between gap-2"><span className="font-bold text-sm">{s.label} <span className="font-normal text-muted-foreground">· {s.kind === "objecao" ? "objeção" : "pergunta"}</span></span><span className="font-mono">{s.conversations} · {pct((s.conversations / conversations) * 100)}</span></div>
                  <div className="h-2 rounded bg-muted overflow-hidden"><div className={`h-full ${s.kind === "objecao" ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${(s.conversations / stats[0].conversations) * 100}%` }} /></div>
                  {s.examples.length > 0 && <ul className="text-muted-foreground">{s.examples.map((e) => <li key={e}>“{e}”</li>)}</ul>}
                  {a && <div className="rounded-md border bg-muted/40 p-2 space-y-1"><p><b>Resposta sugerida:</b> {a.answer}</p><p><b>Onde melhorar:</b> {a.improve}</p></div>}
                </Card>);
            })}
          </div>
        </>
      )}
    </div>
  );
}
