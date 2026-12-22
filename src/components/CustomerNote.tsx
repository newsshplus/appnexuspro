import { useEffect, useRef, useState } from "react";
import { Mic, NotebookPen, Square } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { spokenDate } from "@/lib/intelligence/fieldTools";
import { noteCustomer, type Person } from "@/lib/intelligence/passLead";

const local = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Anota o que foi conversado e, se houver data, agenda o retorno para o "Meu dia". Nada vai ao cliente. */
export default function CustomerNote({ person, disabled, onSaved }: { person: Person; disabled?: boolean; onSaved?: (date: string) => Promise<void> | void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [date, setDate] = useState("");
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false), [heard, setHeard] = useState(false), rec = useRef<any>(null);
  const Speech = typeof window === "undefined" ? null : (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  useEffect(() => { if (!open) rec.current?.abort?.(); }, [open]);
  useEffect(() => () => rec.current?.abort?.(), []);
  const speak = () => {
    if (listening) { rec.current?.stop(); return; }
    const r = new Speech(), before = text.trim(); rec.current = r; r.lang = "pt-BR"; r.continuous = !/android/i.test(navigator.userAgent); /* no Android o modo contínuo repete as frases */ r.interimResults = true;
    r.onresult = (e: any) => { let said = ""; for (let i = 0; i < e.results.length; i++) said += `${e.results[i][0].transcript.trim()} `; const full = [before, said.trim()].filter(Boolean).join(" "); setText(full); const d = spokenDate(said); if (d) { setDate(d); setHeard(true); } };
    r.onerror = (e: any) => { if (e.error === "not-allowed") toast.error("Libere o microfone no navegador para ditar."); else if (e.error !== "aborted" && e.error !== "no-speech") toast.error("Não consegui ouvir. Tente de novo ou escreva."); };
    r.onend = () => setListening(false);
    try { r.start(); setListening(true); } catch { toast.error("Não consegui ligar o microfone."); }
  };
  const save = async () => {
    if (!user) return;
    setBusy(true);
    try {
      await noteCustomer(person, user.id, text.trim(), date);
      toast.success(date ? `Retorno marcado para ${date.split("-").reverse().join("/")}. Aparece em Meu dia nessa data.` : "Anotação salva na ficha do cliente.");
      setOpen(false); setText(""); setDate(""); setHeard(false);
    } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "falha ao gravar"}`); setBusy(false); return; }
    // A anotação já está salva: uma falha aqui só mantém o cliente na lista.
    try { await onSaved?.(date); } catch { toast.warning("Anotado, mas o cliente continua na lista de recuperação."); }
    setBusy(false);
  };
  return (
    <>
      <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={disabled || busy} onClick={() => setOpen(true)}><NotebookPen className="h-3.5 w-3.5" /> Anotar ou agendar</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>{person.name || "Cliente"}</DialogTitle><DialogDescription>A anotação fica na ficha 360 do cliente. Com data, ele volta ao seu Meu dia.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-2"><div className="flex items-center justify-between gap-2"><Label htmlFor="note-text">O que foi conversado</Label>{Speech && <Button type="button" size="sm" variant={listening ? "default" : "outline"} className="h-9 gap-1 text-xs" disabled={busy} onClick={speak}>{listening ? <><Square className="h-3.5 w-3.5" /> Parar</> : <><Mic className="h-3.5 w-3.5" /> Ditar</>}</Button>}</div>{listening && <p className="text-xs text-primary">Ouvindo. Diga também quando voltar a falar, por exemplo "ligar terça" ou "retornar em 15 dias".</p>}<Textarea id="note-text" rows={4} value={text} onChange={(e) => setText(e.target.value)} /></div>
            <div className="space-y-2"><Label htmlFor="note-date">Falar de novo em (opcional)</Label><Input id="note-date" type="date" min={local(1)} value={date} onChange={(e) => { setDate(e.target.value); setHeard(false); }} />{heard && date && <p className="text-xs text-amber-600">Entendi {date.split("-").reverse().join("/")} pela sua fala. Confira a data.</p>}
              <div className="flex flex-wrap gap-2">{[[1, "Amanhã"], [7, "Em 7 dias"], [15, "Em 15 dias"], [30, "Em 30 dias"]].map(([n, label]) => <Button key={n} type="button" size="sm" variant={date === local(n as number) ? "default" : "outline"} className="h-8 text-xs" onClick={() => setDate(local(n as number))}>{label}</Button>)}</div></div>
            <Button disabled={busy || listening || (!text.trim() && !date)} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
