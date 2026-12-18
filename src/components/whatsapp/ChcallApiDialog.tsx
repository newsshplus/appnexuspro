import { useCallback, useEffect, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface Props { inboxId: string; open: boolean; onOpenChange: (open: boolean) => void }
interface Cfg { account_id: string; inbox_id: string; access_token: string; inbox_identifier: string; enabled: boolean; webhook_url: string | null }

/** Dados da "Integração NexusPro API" a colar no CHCall (mesmo formato da CriaHubApi do BeBrave). */
export default function ChcallApiDialog({ inboxId, open, onOpenChange }: Props) {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [webhook, setWebhook] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const baseUrl = ((import.meta.env.VITE_SUPABASE_URL as string) || "").replace(/\/+$/, "") + "/functions/v1/chcall-chatwoot";

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_whatsapp_chcall_config", { _inbox_id: inboxId });
      if (error) throw error;
      setCfg(data as Cfg);
      setWebhook((data as Cfg).webhook_url || "");
      setEnabled(Boolean((data as Cfg).enabled));
    } catch (e: any) {
      toast.error("Não foi possível carregar os dados CHCall: " + (e?.message || String(e)));
    } finally { setLoading(false); }
  }, [inboxId]);

  useEffect(() => { if (open) void load(); }, [open, load]);

  const copy = async (value: string) => { try { await navigator.clipboard.writeText(value); toast.success("Copiado"); } catch { toast.error("Não foi possível copiar"); } };
  const save = async () => {
    setSaving(true);
    try {
      const { error } = await (supabase as any).rpc("set_whatsapp_chcall_webhook", { _inbox_id: inboxId, _webhook_url: webhook, _enabled: enabled });
      if (error) throw error;
      toast.success(enabled ? "Integração CHCall ativada." : "Dados guardados (integração desativada).");
      await load();
    } catch (e: any) { toast.error(e?.message || "Não foi possível guardar."); }
    finally { setSaving(false); }
  };

  const Row = ({ label, value, hint }: { label: string; value: string; hint?: string }) => (
    <div className="space-y-1">
      <Label>{label}</Label>
      <div className="flex gap-2"><Input readOnly value={value} className="font-mono text-xs" /><Button type="button" size="icon" variant="outline" onClick={() => copy(value)} aria-label={"Copiar " + label}><Copy className="h-4 w-4" /></Button></div>
      {hint && <p className="text-[10px] text-muted-foreground">{hint}</p>}
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Integração NexusPro API (CHCall)</DialogTitle>
          <DialogDescription>Copie estes dados para o CHCall, na aba de integração tipo Chatwoot/API. Depois cole aqui o Webhook que o CHCall mostrar e ative.</DialogDescription>
        </DialogHeader>
        {loading || !cfg ? <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin" /></div> : (
          <div className="space-y-3">
            <Row label="URL do servidor" value={baseUrl} hint="Cole no campo URL / Base URL do CHCall." />
            <div className="grid grid-cols-2 gap-3">
              <Row label="Account ID" value={cfg.account_id} />
              <Row label="Inbox ID" value={cfg.inbox_id} />
            </div>
            <Row label="Access Token" value={cfg.access_token} hint="Segredo: não partilhe." />
            <Row label="Inbox Identifier" value={cfg.inbox_identifier} />
            <div className="space-y-1">
              <Label htmlFor="chcall-webhook">Webhook do CHCall</Label>
              <Input id="chcall-webhook" value={webhook} onChange={(e) => setWebhook(e.target.value)} placeholder="https://servidor-chcall/api/sessions/…/chatwoot/webhook" />
              <p className="text-[10px] text-muted-foreground">Mensagens enviadas pelo NexusPro/atendentes são entregues ao CHCall por este endereço.</p>
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border p-3"><span className="text-sm font-medium">Integração ativa</span><Switch checked={enabled} onCheckedChange={setEnabled} /></div>
            <Button className="w-full" onClick={save} disabled={saving || (enabled && !webhook.trim())}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
