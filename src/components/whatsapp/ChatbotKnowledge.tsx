import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Faq = { id: string; q: string; a: string };
type Teach = { q: string; a: string; reason: string };
type Data = { faq: Faq[]; teach: Teach[] };
const EMPTY: Faq = { id: "", q: "", a: "" };

/** Respostas que o robô pode dar sozinho e as perguntas que ele ainda não soube responder. */
export default function ChatbotKnowledge() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState<Faq | null>(null);
  const [busy, setBusy] = useState(false);

  const call = async (body: Record<string, unknown>): Promise<Data> => {
    const { data: d, error: e } = await supabase.functions.invoke("chatbot-insights", { body });
    if (e) throw new Error(await edgeErrorMessage(e));
    return d as Data;
  };
  // Só na abertura: as demais mudanças já devolvem a lista atualizada.
  useEffect(() => { let on = true; call({ action: "faq" }).then((d) => on && setData(d), (e: Error) => on && setError(e.message)); return () => { on = false; }; }, []);

  const run = async (body: Record<string, unknown>, done: string) => {
    setBusy(true);
    try { setData(await call(body)); setEdit(null); toast.success(done); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao salvar."); } finally { setBusy(false); }
  };

  return (
    <Card className="mb-6">
      <CardHeader>
        <CardTitle className="text-sm">O que o robô sabe responder</CardTitle>
        <p className="text-sm text-muted-foreground">Garantia, troca, retirada, endereço, formas de pagamento. O robô usa estas respostas em todas as caixas, sem passar para uma pessoa.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {error ? <p className="text-sm text-destructive">{error}</p> : !data ? <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /> : <>
          {edit ? (
            <form className="space-y-3 rounded border p-3" onSubmit={(e) => { e.preventDefault(); void run({ action: "faq_save", ...edit }, "Resposta salva. O robô já pode usar."); }}>
              <div><Label htmlFor="faq-q">Pergunta do cliente</Label><Input id="faq-q" maxLength={200} value={edit.q} onChange={(e) => setEdit({ ...edit, q: e.target.value })} /></div>
              <div><Label htmlFor="faq-a">Resposta da loja</Label><Textarea id="faq-a" maxLength={600} rows={4} value={edit.a} onChange={(e) => setEdit({ ...edit, a: e.target.value })} /></div>
              <div className="flex gap-2"><Button size="sm" disabled={busy || edit.q.trim().length < 4 || edit.a.trim().length < 2}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar resposta</Button><Button size="sm" type="button" variant="outline" onClick={() => setEdit(null)}>Cancelar</Button></div>
            </form>
          ) : <Button size="sm" onClick={() => setEdit(EMPTY)}>Adicionar resposta</Button>}
          {data.teach.length > 0 && <div className="rounded border p-3">
            <p className="text-xs font-semibold">O robô não soube responder</p>
            <p className="mb-2 text-xs text-muted-foreground">Confira a resposta antes de salvar: ela vai valer para todos os clientes.</p>
            <ul className="divide-y">{data.teach.map((t) => <li key={t.q} className="flex items-start justify-between gap-3 py-2 text-sm"><div className="min-w-0"><p className="break-words">{t.q}</p>{t.a && <p className="mt-1 line-clamp-2 break-words text-xs text-muted-foreground">Equipe respondeu: {t.a}</p>}</div><Button size="sm" variant="outline" onClick={() => setEdit({ id: "", q: t.q, a: t.a })}>Ensinar</Button></li>)}</ul>
          </div>}
          {data.faq.length ? <ul className="divide-y rounded border px-3">{data.faq.map((f) => <li key={f.id} className="py-3 text-sm">
            <p className="break-words font-medium">{f.q}</p><p className="mt-1 whitespace-pre-line break-words text-muted-foreground">{f.a}</p>
            <div className="mt-2 flex gap-2"><Button size="sm" variant="outline" onClick={() => setEdit(f)}>Editar</Button><Button size="sm" variant="ghost" disabled={busy} onClick={() => { if (window.confirm("Apagar esta resposta?")) void run({ action: "faq_delete", id: f.id }, "Resposta apagada."); }}>Apagar</Button></div>
          </li>)}</ul> : <p className="text-sm text-muted-foreground">Nenhuma resposta cadastrada ainda.</p>}
        </>}
      </CardContent>
    </Card>
  );
}
