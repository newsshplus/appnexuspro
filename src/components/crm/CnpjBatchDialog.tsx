import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { extractCnpjs } from "../../../supabase/functions/_shared/cnpj";

const MAX = 50;
type Row = { cnpj: string; state: "ok" | "existe" | "erro"; name: string; score: number; note: string; phone: string | null };
const mask = (c: string) => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const STATUS: Record<string, string> = { ativa: "Ativa", irregular: "Irregular na Receita", outra: "Situação a conferir", nao_consultado: "Situação a conferir" };

/** Prospecção: cola uma lista (planilha, e-mail, site) e cada CNPJ vira um lead na carteira de quem importou. */
export default function CnpjBatchDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; onDone: () => void }) {
  const [text, setText] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [progress, setProgress] = useState<{ at: number; total: number } | null>(null);
  const stop = useRef(false);
  useEffect(() => () => { stop.current = true; }, []);
  const found = extractCnpjs(text), list = found.slice(0, MAX);

  const run = async () => {
    stop.current = false; setRows([]);
    let added = 0;
    for (const [i, cnpj] of list.entries()) {
      if (stop.current) break;
      setProgress({ at: i + 1, total: list.length });
      let row: Row = { cnpj, state: "erro", name: mask(cnpj), score: 0, note: "", phone: null };
      try {
        const { data, error } = await supabase.functions.invoke("crm-cnpj-import", { body: { cnpj, lifecycle_stage: "lead" } });
        if (error) throw new Error(await edgeErrorMessage(error));
        if (data?.error) throw new Error(data.error);
        if (data.already_exists) row = { ...row, state: "existe", name: data.contact?.full_name || row.name, note: data.message };
        else { added++; row = { ...row, state: "ok", name: data.contact?.full_name || row.name, score: Number(data.score) || 0, note: STATUS[data.status] || "", phone: data.contact?.phone || null }; }
      } catch (e: any) { row.note = e?.message || "Falha na consulta"; }
      setRows((r) => [...r, row]);
      if (i < list.length - 1) await new Promise((r) => setTimeout(r, 700)); // consulta gratuita: sem pressa, para não ser bloqueada
    }
    setProgress(null);
    if (added) onDone();
  };
  const sorted = [...rows].sort((a, b) => b.score - a.score);
  const failed = rows.filter((r) => r.state === "erro");

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) stop.current = true; onOpenChange(o); }}>
      <DialogContent className="max-h-[85vh] max-w-xl overflow-y-auto">
        <DialogHeader><DialogTitle>Importar lista de CNPJs</DialogTitle><DialogDescription>Cole qualquer texto com CNPJs. O sistema consulta a Receita, dá uma nota e cria cada empresa como lead na sua carteira.</DialogDescription></DialogHeader>
        <Textarea rows={5} value={text} onChange={(e) => setText(e.target.value)} disabled={!!progress} placeholder={"00.000.000/0000-00\nEmpresa Exemplo; 00000000000000"} aria-label="Lista de CNPJs" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span aria-live="polite">{progress ? `Consultando ${progress.at} de ${progress.total}…` : `${found.length} CNPJ(s) válido(s)${found.length > MAX ? `. Vão os primeiros ${MAX}` : ""}`}</span>
          {progress ? <Button size="sm" variant="outline" onClick={() => { stop.current = true; }}><Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />Parar</Button> : <Button size="sm" disabled={!list.length} onClick={() => void run()}>Importar {list.length || ""}</Button>}
        </div>
        {rows.length > 0 && <div className="space-y-2 text-sm">
          <p><b>{rows.filter((r) => r.state === "ok").length}</b> novos, {rows.filter((r) => r.state === "existe").length} já no CRM, {failed.length} com falha.
            {!progress && failed.length > 0 && <button type="button" className="ml-2 font-semibold text-primary" onClick={() => { setText(failed.map((r) => mask(r.cnpj)).join("\n")); setRows([]); }}>Tentar só os que falharam</button>}</p>
          <div className="divide-y rounded-md border">{sorted.map((r) => (
            <div key={r.cnpj} className="flex items-start justify-between gap-2 p-2"><span className="min-w-0"><b className="break-words">{r.name}</b><span className="block text-xs text-muted-foreground">{[r.name !== mask(r.cnpj) && mask(r.cnpj), r.phone, r.note].filter(Boolean).join(" · ")}</span></span>
              <Badge className="shrink-0" variant={r.state === "erro" ? "destructive" : r.state === "ok" ? "default" : "outline"}>{r.state === "ok" ? `nota ${r.score}` : r.state === "existe" ? "já existe" : "falhou"}</Badge></div>))}</div>
        </div>}
      </DialogContent>
    </Dialog>
  );
}
