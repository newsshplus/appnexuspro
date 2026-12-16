import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props { inboxId: string; open: boolean; onOpenChange: (open: boolean) => void }
interface Form { url: string; account_id: string; inbox_id: string; account_token: string; inbox_identifier: string; mirror_api: boolean; import_history: boolean; import_history_days: string }
const EMPTY: Form = { url: "", account_id: "", inbox_id: "", account_token: "", inbox_identifier: "", mirror_api: false, import_history: false, import_history_days: "30" };

/** Integração nativa AstraCalls ⇄ Chatwoot (inbox do tipo API). AstraCalls e CHCall são a mesma API. */
export default function ChatwootIntegrationDialog({ inboxId, open, onOpenChange }: Props) {
  const [form, setForm] = useState<Form>(EMPTY);
  const [webhookUrl, setWebhookUrl] = useState("");
  const [hasToken, setHasToken] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const call = useCallback(async (action: string, chatwoot?: unknown) => {
    const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: inboxId, action, chatwoot } });
    if (error) throw new Error(await edgeErrorMessage(error));
    if (!data?.ok) throw new Error(data?.error || "O AstraCalls não confirmou a operação.");
    return data;
  }, [inboxId]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await call("chatwoot_get");
      const c = data.chatwoot || {};
      setWebhookUrl(data.webhook_url || "");
      setEnabled(Boolean(data.enabled));
      setHasToken(Boolean(c.has_token));
      setForm({
        url: c.url || "", account_id: String(c.account_id ?? ""), inbox_id: String(c.inbox_id ?? ""), account_token: "",
        inbox_identifier: c.inbox_identifier || "", mirror_api: Boolean(c.mirror_api), import_history: Boolean(c.import_history),
        import_history_days: String(c.import_history_days || 30),
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível consultar a integração.");
    } finally { setLoading(false); }
  }, [call]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => setForm(f => ({ ...f, [key]: value }));

  const save = async () => {
    setBusy(true);
    try {
      await call("chatwoot_save", { ...form, import_history_days: Number(form.import_history_days) || 30 });
      toast.success("Integração com o Chatwoot guardada. Cole o webhook na inbox do Chatwoot, se ainda não colou.");
      await load();
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível guardar."); }
    finally { setBusy(false); }
  };

  const disconnect = async () => {
    if (!window.confirm("Desconectar esta sessão do Chatwoot? As mensagens deixam de ser espelhadas.")) return;
    setBusy(true);
    try {
      await call("chatwoot_disconnect");
      toast.success("Chatwoot desconectado.");
      setForm(EMPTY); setHasToken(false); setEnabled(false);
    } catch (e) { toast.error(e instanceof Error ? e.message : "Não foi possível desconectar."); }
    finally { setBusy(false); }
  };

  const copy = async () => {
    try { await navigator.clipboard.writeText(webhookUrl); toast.success("Webhook copiado."); }
    catch { toast.error("Não foi possível copiar. Selecione o texto e copie manualmente."); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Integração com Chatwoot</DialogTitle>
          <DialogDescription>Conecte esta sessão a uma caixa de entrada (inbox do tipo <strong>API</strong>) do Chatwoot.{enabled ? " Integração ativa." : ""}</DialogDescription>
        </DialogHeader>
        {loading ? <div className="flex items-center justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div> : (
          <div className="space-y-4">
            <div className="space-y-1.5"><Label>URL do Chatwoot</Label><Input value={form.url} onChange={e => set("url", e.target.value)} placeholder="https://chat.seudominio.com" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5"><Label>Account ID</Label><Input inputMode="numeric" value={form.account_id} onChange={e => set("account_id", e.target.value)} /></div>
              <div className="space-y-1.5"><Label>Inbox ID</Label><Input inputMode="numeric" value={form.inbox_id} onChange={e => set("inbox_id", e.target.value)} /></div>
            </div>
            <div className="space-y-1.5"><Label>Access Token</Label><Input type="password" autoComplete="off" value={form.account_token} onChange={e => set("account_token", e.target.value)} placeholder={hasToken ? "deixe vazio p/ manter o atual" : "token de acesso do agente/administrador"} /></div>
            <div className="space-y-1.5"><Label>Inbox Identifier</Label><Input value={form.inbox_identifier} onChange={e => set("inbox_identifier", e.target.value)} /></div>
            <div className="space-y-1.5">
              <Label>Webhook (cole na inbox do Chatwoot)</Label>
              <div className="flex gap-2"><Input readOnly value={webhookUrl} className="font-mono text-xs" /><Button type="button" variant="outline" size="icon" onClick={copy} disabled={!webhookUrl} aria-label="Copiar webhook"><Copy className="h-4 w-4" /></Button></div>
            </div>
            <div className="flex items-start justify-between gap-3 rounded-lg border p-3">
              <div><p className="text-sm font-medium">Refletir mensagens enviadas pela API</p><p className="text-xs text-muted-foreground">O que for disparado pela API (ex.: n8n) aparece na conversa como nota privada, igual ao que é enviado pelo aparelho. Não reenvia nada ao contato.</p></div>
              <Switch checked={form.mirror_api} onCheckedChange={v => set("mirror_api", v)} />
            </div>
            <div className="space-y-3 rounded-lg border p-3">
              <div className="flex items-start justify-between gap-3">
                <div><p className="text-sm font-medium">Importar histórico ao conectar</p><p className="text-xs text-muted-foreground">Traz as conversas antigas que o WhatsApp envia ao parear. Ative <strong>antes de conectar a conta</strong>: o histórico só chega no pareamento.</p></div>
                <Switch checked={form.import_history} onCheckedChange={v => set("import_history", v)} />
              </div>
              {form.import_history && <div className="flex items-center gap-2 text-sm"><Label className="whitespace-nowrap">Importar últimos</Label><Input className="w-20" inputMode="numeric" value={form.import_history_days} onChange={e => set("import_history_days", e.target.value.replace(/\D/g, ""))} /><span>dias</span></div>}
            </div>
            <div className="flex justify-between gap-2 pt-1">
              <Button type="button" variant="destructive" onClick={disconnect} disabled={busy || !enabled}>Desconectar</Button>
              <Button type="button" onClick={save} disabled={busy}>{busy ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}Salvar</Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
