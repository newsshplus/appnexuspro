import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Carrier = { nome: string; modo: string; link: string; consulta: string; notas: number; salva: boolean; note?: string };
const MODES = [["ssw", "Consultar pela SSW (nota + CNPJ da loja)"], ["pagina", "Consultar em um endereço próprio"], ["link", "Só enviar o link ao cliente"], ["desligado", "Não usar"]];
const EMPTY = { nf: "", doc: "", cte: "", chave: "", codigo: "", empresa: "" };

async function call(body: Record<string, unknown>): Promise<any> {
  const { data, error } = await supabase.functions.invoke("carrier-tracking", { body });
  if (error) throw new Error(await edgeErrorMessage(error));
  return data;
}

/** Rastreio por transportadora: link enviado ao cliente, forma de consulta e teste com uma nota real. */
export default function CarrierTrackingSettings() {
  const [list, setList] = useState<Carrier[] | null>(null);
  const [companies, setCompanies] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [open, setOpen] = useState("");
  const [test, setTest] = useState(EMPTY);
  const [result, setResult] = useState<{ found: boolean; message: string; link: string } | null>(null);

  useEffect(() => { call({ action: "list" }).then((d) => { setList(d.transportadoras); setCompanies(d.empresas); }).catch((e) => setError(e.message)); }, []);

  const patch = (nome: string, p: Partial<Carrier>) => { setResult(null); setList((l) => l!.map((c) => (c.nome === nome ? { ...c, ...p } : c))); };
  const run = async (name: string, fn: () => Promise<void>) => { setBusy(name); try { await fn(); } catch (e) { toast.error(e instanceof Error ? e.message : "Falha."); } finally { setBusy(""); } };
  const persist = async (next: Carrier[]) => { await call({ action: "save", empresas: companies, transportadoras: next.filter((c) => c.salva) }); setList(next); toast.success("Rastreamento salvo."); };

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!list) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;

  return (
    <div className="space-y-4">
      <div className="rounded-lg border bg-card p-4">
        <h3 className="font-semibold">Rastreio por transportadora</h3>
        <p className="mt-1 text-sm text-muted-foreground">O sistema já sabe a nota e a transportadora de cada pedido do site pelo registro de fretes. Aqui você define como rastrear em cada empresa. Com o aviso de pedido ligado, o cliente recebe o link e as mudanças do trajeto no WhatsApp. Só as transportadoras salvas são usadas.</p>
        {Object.keys(companies).length > 0 && <>
          <p className="mt-4 text-sm font-medium">CNPJ de cada empresa que emite nota</p>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">{Object.keys(companies).map((n) => <div key={n}><Label className="text-xs">{n}</Label><Input inputMode="numeric" placeholder="CNPJ (14 dígitos)" value={companies[n]} onChange={(e) => setCompanies({ ...companies, [n]: e.target.value })} /></div>)}</div>
          <Button size="sm" className="mt-3" disabled={!!busy} onClick={() => void run("cnpj", () => persist(list))}>Salvar CNPJs</Button>
        </>}
      </div>

      {list.map((c) => (
        <div key={c.nome} className="rounded-lg border bg-card">
          <button type="button" aria-expanded={open === c.nome} className="flex w-full items-center justify-between gap-3 p-4 text-left" onClick={() => { setOpen(open === c.nome ? "" : c.nome); setResult(null); setTest(EMPTY); }}>
            <span className="min-w-0"><span className="block truncate font-medium">{c.nome}</span><span className="text-xs text-muted-foreground">{c.notas} notas no último ano</span></span>
            <span className={`shrink-0 text-xs ${c.salva && c.modo !== "desligado" ? "text-primary" : "text-muted-foreground"}`}>{!c.salva ? "Não configurada" : c.modo === "desligado" ? "Desligada" : c.modo === "link" ? "Envia o link" : "Consulta automática"}</span>
          </button>
          {open === c.nome && <div className="space-y-3 border-t p-4">
            {!c.salva && c.note && <p className="text-sm text-muted-foreground">Sugestão a conferir: {c.note}</p>}
            <div><Label>Como rastrear</Label><select className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm" value={c.modo} onChange={(e) => patch(c.nome, { modo: e.target.value })}>{MODES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></div>
            {c.modo !== "desligado" && <div><Label>Link enviado ao cliente{c.modo === "ssw" ? " (vazio = página da SSW)" : ""}</Label><Input placeholder="https://…" value={c.link} onChange={(e) => patch(c.nome, { link: e.target.value })} /></div>}
            {c.modo === "pagina" && <div><Label>Endereço que o robô consulta</Label><Input placeholder="https://…?nota={nf}&documento={doc}" value={c.consulta} onChange={(e) => patch(c.nome, { consulta: e.target.value })} />
              <p className="mt-1 text-xs text-muted-foreground">Se o site usa formulário: <code className="break-all">POST https://… | cnpj={"{doc}"}&nf={"{nf}"}</code></p></div>}
            <p className="text-xs text-muted-foreground">Campos que o sistema preenche: {"{nf}"} nota, {"{doc}"} CPF/CNPJ do cliente, {"{cte}"} conhecimento, {"{chave}"} chave da NF-e, {"{codigo}"} código de rastreio, {"{cnpj_loja}"} CNPJ da loja.</p>

            {c.modo !== "desligado" && <div className="rounded-md border p-3">
              <p className="text-sm font-medium">Testar com uma nota real</p>
              <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {([["nf", "Número da nota"], ["doc", "CPF ou CNPJ do cliente"], ["cte", "CT-e / conhecimento"], ["chave", "Chave da NF-e (44 dígitos)"], ["codigo", "Código de rastreio"]] as const).map(([k, t]) => <div key={k}><Label className="text-xs">{t}</Label><Input value={test[k]} onChange={(e) => setTest({ ...test, [k]: e.target.value })} /></div>)}
                {Object.keys(companies).length > 1 && <div><Label className="text-xs">Empresa que emitiu</Label><select className="h-10 w-full rounded-md border bg-background px-2 text-sm" value={test.empresa} onChange={(e) => setTest({ ...test, empresa: e.target.value })}><option value="">Escolher</option>{Object.keys(companies).map((n) => <option key={n}>{n}</option>)}</select></div>}
              </div>
              <Button size="sm" variant="outline" className="mt-3" disabled={!!busy} onClick={() => void run("test", async () => { setResult(null); setResult(await call({ action: "test", ...test, empresas: companies, transportadora: c })); })}>{busy === "test" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Testar</Button>
              {result && <div className="mt-3 text-sm"><p className={result.found ? "text-primary" : "text-muted-foreground"}>{result.message}</p>{result.link && <a className="break-all underline" href={result.link} target="_blank" rel="noreferrer">Abrir o link do cliente</a>}</div>}
            </div>}
            <Button disabled={!!busy} onClick={() => void run("save", () => persist(list.map((x) => (x.nome === c.nome ? { ...x, salva: true } : x))))}>{busy === "save" && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar {c.nome}</Button>
          </div>}
        </div>
      ))}
    </div>
  );
}
