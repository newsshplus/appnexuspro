import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { toast } from "sonner";
import { Loader2, LockKeyhole } from "lucide-react";

type Note = { id: string; author_id?: string | null; kind: string; content: string; source_conversation_id: string | null; created_at: string };
type Coaching = { score: number; checks: { label: string; points: number }[]; good: string[]; improve: string[]; next: string };
const db = supabase as any;
const KIND: Record<string, string> = { manual: "Nota", bridge_summary: "Origem e histórico", handoff_summary: "Passagem do robô", manual_summary: "Resumo" };

/** Notas privadas da conversa (só a equipe vê): resumos automáticos de origem/histórico e notas manuais. */
export default function ConversationNotesPanel({ conversationId }: { conversationId: string }) {
  const { user } = useAuth();
  const [notes, setNotes] = useState<Note[]>([]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<{ id: string; direction: string; content: string | null; created_at: string }[] | null>(null);

  const [coaching, setCoaching] = useState<Coaching | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await db.from("whatsapp_conversation_notes").select("id,kind,content,source_conversation_id,author_id,created_at").eq("conversation_id", conversationId).order("created_at", { ascending: false }).limit(20);
      setNotes(data || []);
      if ((data || []).some((n: Note) => n.kind === "bridge_summary" || n.kind === "handoff_summary")) setOpen(true);
    } catch { setNotes([]); }
  }, [conversationId]);
  useEffect(() => { setOpen(false); setNotes([]); void load(); }, [load]);

  const add = async () => {
    const content = text.trim(); if (!content || !user) return;
    setBusy(true);
    const { error } = await db.from("whatsapp_conversation_notes").insert({ conversation_id: conversationId, kind: "manual", content, author_id: user.id });
    setBusy(false);
    if (error) return toast.error("Não foi possível salvar a nota.");
    setText(""); void load();
  };
  const remove = async (id: string) => { await db.from("whatsapp_conversation_notes").delete().eq("id", id); void load(); };
  const summarize = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("whatsapp-conversation-summary", { body: { conversation_id: conversationId } });
    setBusy(false);
    if (error || (data as any)?.error) return toast.error((data as any)?.error || "Não foi possível gerar o resumo.");
    setOpen(true); void load();
  };
  const evaluate = async () => {
    setBusy(true);
    const { data, error } = await supabase.functions.invoke("whatsapp-conversation-summary", { body: { conversation_id: conversationId, mode: "coach" } });
    setBusy(false);
    const c = (data as any)?.coaching as Coaching | undefined;
    if (error || !c) return toast.error((data as any)?.error || "Não foi possível avaliar a conversa.");
    setCoaching(c);
  };
  const showHistory = async (id: string) => {
    const { data } = await db.from("whatsapp_messages").select("id,direction,content,created_at").eq("conversation_id", id).order("created_at", { ascending: true }).limit(200);
    setHistory(data || []);
  };

  return (
    <div className="border-b border-amber-500/30 bg-amber-500/5 text-xs">
      <button type="button" className="flex w-full items-center gap-1.5 px-4 py-1.5 text-left font-semibold text-amber-800 dark:text-amber-300" onClick={() => setOpen(!open)}>
        <LockKeyhole className="h-3.5 w-3.5" /> Notas privadas ({notes.length}){notes.some((n) => n.kind === "bridge_summary" && n.source_conversation_id) && <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px]">Veio da API oficial</span>} <span className="font-normal text-muted-foreground">· só a equipe vê, o cliente não</span>
      </button>
      {open && (
        <div className="space-y-2 px-4 pb-2">
          {notes.map((n) => (
            <div key={n.id} className="rounded-md border border-amber-500/30 bg-background p-2">
              <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground"><span className="font-semibold">{KIND[n.kind] || "Nota"}</span><span>{new Date(n.created_at).toLocaleString("pt-BR")}{n.kind === "manual" && n.author_id === user?.id && <button type="button" className="ml-2 text-destructive" onClick={() => void remove(n.id)}>apagar</button>}</span></div>
              <p className="whitespace-pre-wrap">{n.content}</p>
              {n.source_conversation_id && <button type="button" className="mt-1 font-semibold text-primary" onClick={() => void showHistory(n.source_conversation_id!)}>Ver a conversa anterior (API oficial)</button>}
            </div>))}
          <div className="flex flex-wrap gap-2">
            <Input value={text} onChange={(e) => setText(e.target.value)} placeholder="Escrever nota privada…" className="h-8 min-w-[180px] flex-1 text-xs" onKeyDown={(e) => e.key === "Enter" && void add()} />
            <Button size="sm" className="h-8" onClick={() => void add()} disabled={busy || !text.trim()}>Salvar</Button>
            <Button size="sm" variant="outline" className="h-8" onClick={() => void summarize()} disabled={busy}>{busy ? <Loader2 className="h-3 w-3 animate-spin" /> : "Gerar resumo"}</Button>
            <Button size="sm" variant="outline" className="h-8" onClick={() => void evaluate()} disabled={busy}>Avaliar atendimento</Button>
          </div>
        </div>)}
      <Dialog open={!!coaching} onOpenChange={(o) => !o && setCoaching(null)}>
        <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto"><DialogHeader><DialogTitle className="pr-8">Avaliação do atendimento: {coaching?.score.toLocaleString("pt-BR")} de 10</DialogTitle></DialogHeader>
          {coaching && <div className="space-y-3 text-sm">
            <ul className="space-y-1">{coaching.checks.map((c) => <li key={c.label} className="flex justify-between gap-2"><span>{c.label}</span><b className={c.points === 2 ? "text-emerald-600" : c.points === 1 ? "text-amber-600" : "text-rose-600"}>{["Não", "Em parte", "Sim"][c.points]}</b></li>)}</ul>
            {coaching.good.length > 0 && <div><b>O que foi bem</b><ul className="list-disc pl-5">{coaching.good.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            {coaching.improve.length > 0 && <div><b>O que melhorar</b><ul className="list-disc pl-5">{coaching.improve.map((x) => <li key={x}>{x}</li>)}</ul></div>}
            {coaching.next && <div className="space-y-2 rounded-md bg-muted p-3"><b>Sugestão de próxima mensagem</b><p className="whitespace-pre-wrap">{coaching.next}</p>
              <Button size="sm" variant="outline" onClick={() => void navigator.clipboard.writeText(coaching.next).then(() => toast.success("Mensagem copiada."), () => toast.error("O navegador não permitiu copiar."))}>Copiar mensagem</Button></div>}
            <p className="text-xs text-muted-foreground">Avaliação feita por IA nas últimas 60 mensagens. Só você vê, e ela não fica guardada. Confira preço e prazo antes de enviar.</p>
          </div>}
        </DialogContent>
      </Dialog>
      <Dialog open={!!history} onOpenChange={(o) => !o && setHistory(null)}>
        <DialogContent className="max-h-[80vh] max-w-xl overflow-y-auto"><DialogHeader><DialogTitle>Conversa anterior (somente leitura)</DialogTitle></DialogHeader>
          <div className="space-y-1.5 text-sm">{(history || []).map((m) => <div key={m.id} className={`rounded-md p-2 ${m.direction === "in" ? "bg-muted" : "bg-primary/10"}`}><p className="text-[10px] text-muted-foreground">{m.direction === "in" ? "Cliente" : "Empresa"} · {new Date(m.created_at).toLocaleString("pt-BR")}</p><p className="whitespace-pre-wrap">{m.content}</p></div>)}
            {history?.length === 0 && <p className="text-muted-foreground">Sem mensagens.</p>}</div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
