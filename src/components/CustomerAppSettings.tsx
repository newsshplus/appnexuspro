import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type Config = { enabled: boolean; name: string; color: string; whatsapp: string; highlight: string };

async function call(body: Record<string, unknown>): Promise<{ config: Config; customers: number }> {
  const { data, error } = await supabase.functions.invoke("customer-app-admin", { body });
  if (error) throw new Error(await edgeErrorMessage(error));
  return data;
}

/** Liga e personaliza o aplicativo do cliente (/cliente). */
export default function CustomerAppSettings() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [customers, setCustomers] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const link = `${window.location.origin}/cliente`;

  useEffect(() => { call({ action: "get" }).then((d) => { setCfg(d.config); setCustomers(d.customers); }).catch((e) => setError(e.message)); }, []);
  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!cfg) return <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />;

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
          <div><Label>Cor dos botões</Label><Input type="color" className="w-20 p-1" value={cfg.color} onChange={(e) => setCfg({ ...cfg, color: e.target.value })} /></div>
        </div>
        <Button disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Salvar</Button>
        <div className="rounded-md border p-3 text-sm">
          <p className="font-medium">Link para enviar aos clientes</p>
          <p className="mt-1 break-all text-muted-foreground">{link}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="outline" onClick={() => void copy()}>Copiar link</Button><Button size="sm" variant="outline" asChild><a href={link} target="_blank" rel="noreferrer">Abrir aplicativo</a></Button></div>
          <p className="mt-3 text-muted-foreground">Android: abrir no Chrome e tocar em Instalar. iPhone: abrir no Safari, tocar em Compartilhar e em Adicionar à Tela de Início.</p>
          <p className="mt-2 text-muted-foreground">{customers >= 1000 ? "Mais de 1.000" : customers} {customers === 1 ? "cliente já ativou" : "clientes já ativaram"} as notificações alguma vez.</p>
        </div>
      </CardContent>
    </Card>
  );
}
