import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Config = { enabled: boolean; name: string; color: string; whatsapp: string; highlight: string; cart_hours: number };
type Campaign = { title: string; at: string; total: number; done: number; sent: number };
type Reach = { devices: number; promo: number; partial?: boolean };

async function call(body: Record<string, unknown>): Promise<{ config: Config; campaign: Campaign | null } & Reach> {
  const { data, error } = await supabase.functions.invoke("customer-app-admin", { body });
  if (error) throw new Error(await edgeErrorMessage(error));
  return data;
}

/** Oferta por notificação: só chega a quem autorizou no aplicativo. */
function Offer({ reach, start }: { reach: Reach; start: Campaign | null }) {
  const [last, setLast] = useState(start), [title, setTitle] = useState(""), [body, setBody] = useState(""), [kind, setKind] = useState("inicio"), [value, setValue] = useState(""), [busy, setBusy] = useState(false);
  const send = async () => {
    if (!window.confirm(`Enviar "${title.trim()}" para ${reach.promo} ${reach.promo === 1 ? "cliente" : "clientes"}? Depois de enviada, não dá para desfazer.`)) return;
    setBusy(true);
    try {
      let c = (await call({ action: "campaign", title, body, kind, value })).campaign; setLast(c); setTitle(""); setBody(""); setValue("");
      for (let i = 0; c && c.done < c.total && i < 30; i++) {
        const before = c.done; c = (await call({ action: "campaign_run" })).campaign; setLast(c);
        if (c && c.done === before) break; // fora do horário ou outra rotina em andamento
      }
      toast.success(c && c.done < c.total ? "Oferta na fila. O restante sai sozinho, das 9h às 20h." : `Oferta enviada para ${c?.sent ?? 0} clientes.`);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao enviar."); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-3 rounded-md border p-3 text-sm">
      <div><p className="font-medium">Enviar oferta por notificação</p><p className="text-muted-foreground">{reach.promo} {reach.promo === 1 ? "cliente autorizou" : "clientes autorizaram"} ofertas, de {reach.devices} com notificações ativas{reach.partial ? " (contagem parcial)" : ""}.</p></div>
      <div><Label>Título</Label><Input maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><Label>Mensagem</Label><Input maxLength={180} value={body} onChange={(e) => setBody(e.target.value)} /></div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><Label htmlFor="abrir">Ao tocar, abrir</Label><select id="abrir" className="h-10 w-full rounded-md border bg-background px-3" value={kind} onChange={(e) => setKind(e.target.value)}><option value="inicio">Tela inicial</option><option value="produto">Um produto</option><option value="busca">Uma busca</option></select></div>
        {kind !== "inicio" && <div><Label>{kind === "produto" ? "Código (SKU) do produto" : "Texto da busca"}</Label><Input maxLength={80} value={value} onChange={(e) => setValue(e.target.value)} /></div>}
      </div>
      <Button size="sm" disabled={busy || !reach.promo || !title.trim() || !body.trim() || (kind !== "inicio" && !value.trim())} onClick={() => void send()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Enviar oferta</Button>
      {last && <p className="text-muted-foreground">Última: "{last.title}", {new Date(last.at).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}. {last.done < last.total ? `Enviando: ${last.done} de ${last.total}.` : `Recebida por ${last.sent} de ${last.total}.`}</p>}
    </div>
  );
}

/** Liga e personaliza o aplicativo do cliente (/cliente). */
export default function CustomerAppSettings() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [info, setInfo] = useState<(Reach & { campaign: Campaign | null }) | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const link = `${window.location.origin}/cliente`;

  useEffect(() => { call({ action: "get" }).then((d) => { setCfg(d.config); setInfo(d); }).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!cfg || !info) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;

  const save = async () => {
    setBusy(true);
    try { const d = await call({ action: "save", config: cfg }); setCfg(d.config); toast.success("Aplicativo salvo. A mudança aparece em até 1 minuto."); }
    catch (e) { toast.error(e instanceof Error ? e.message : "Falha ao salvar."); } finally { setBusy(false); }
  };
  const copy = () => navigator.clipboard.writeText(link).then(() => toast.success("Link copiado."), () => toast.error("Não foi possível copiar."));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Aplicativo do cliente</CardTitle>
        <p className="text-sm text-muted-foreground">O cliente entra com o login do site, acompanha os pedidos e o trajeto, monta o carrinho e finaliza no site. Os avisos de pedido também chegam como notificação quando "Avisar o cliente sobre o pedido" está ligado em Resumo diário.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} /> Aplicativo ligado</label>
        <div className="grid gap-3 sm:grid-cols-2">
          <div><Label>Nome da loja no aplicativo</Label><Input maxLength={40} value={cfg.name} onChange={(e) => setCfg({ ...cfg, name: e.target.value })} /></div>
          <div><Label>WhatsApp de atendimento (com DDD)</Label><Input inputMode="tel" value={cfg.whatsapp} onChange={(e) => setCfg({ ...cfg, whatsapp: e.target.value })} /></div>
          <div className="sm:col-span-2"><Label>Frase de destaque na tela inicial (opcional)</Label><Input maxLength={140} value={cfg.highlight} onChange={(e) => setCfg({ ...cfg, highlight: e.target.value })} /></div>
          <div><Label>Lembrar do carrinho após quantas horas (0 = desligado)</Label><Input type="number" min={0} max={72} value={cfg.cart_hours} onChange={(e) => setCfg({ ...cfg, cart_hours: Number(e.target.value) })} /></div>
          <div><Label>Cor dos botões</Label><Input type="color" className="w-20 p-1" value={cfg.color} onChange={(e) => setCfg({ ...cfg, color: e.target.value })} /></div>
        </div>
        <Button disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar</Button>
        <div className="rounded-md border p-3 text-sm">
          <p className="font-medium">Link para enviar aos clientes</p>
          <p className="mt-1 break-all text-muted-foreground">{link}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void copy()}>Copiar link</Button><Button size="sm" variant="outline" asChild><a href={link} target="_blank" rel="noreferrer">Abrir aplicativo</a></Button></div>
          <p className="mt-3 text-muted-foreground">Android: abrir no Chrome e tocar em Instalar. iPhone: abrir no Safari, tocar em Compartilhar e em Adicionar à Tela de Início.</p>
        </div>
        <Offer reach={info} start={info.campaign} />
      </CardContent>
    </Card>
  );
}
