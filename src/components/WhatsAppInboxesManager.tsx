import { useState, useEffect } from "react";
import { edgeErrorMessage } from "@/lib/edgeError";
import { SUPABASE_URL } from "@/integrations/supabase/config";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import {
  Plus, Trash2, RefreshCw, MessageSquare,
  ExternalLink, Key, Globe, Layout, X
} from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface Inbox {
  id: string;
  name: string;
  evolution_api_url: string;
  instance_name: string;
  webhook_secret: string;
  status: string;
  phone_number: string | null;
  qr_code?: string | null;
  provider: string;
  bot_enabled: boolean;
}

export default function WhatsAppInboxesManager() {
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [users, setUsers] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);

  // New inbox form
  const [newName, setNewName] = useState("");
  const [newProvider, setNewProvider] = useState("evolution_api");
  const [newUrl, setNewUrl] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newInstance, setNewInstance] = useState("");
  const [newMetaPhoneNumberId, setNewMetaPhoneNumberId] = useState("");
  const [newMetaAccessToken, setNewMetaAccessToken] = useState("");
  const [newMetaApiVersion, setNewMetaApiVersion] = useState("");
  const [metaAppSecrets, setMetaAppSecrets] = useState<Record<string, string>>({});
  const [metaWabaIds, setMetaWabaIds] = useState<Record<string, string>>({});
  const [chcallConfigs, setChcallConfigs] = useState<Record<string, { account_id: string; inbox_id: string; access_token: string; inbox_identifier: string; enabled: boolean; webhook_url: string | null }>>({});
  const [chcallWebhooks, setChcallWebhooks] = useState<Record<string, string>>({});
  const [providerConfigs, setProviderConfigs] = useState<Record<string, { server_url: string; instance_name: string; api_key: string }>>({});
  const [goPairingCodes, setGoPairingCodes] = useState<Record<string, string>>({});


  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [inboxRes, userRes, permRes, hookRes, wabaRes] = await Promise.all([
        (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name, evolution_api_url, status, phone_number, qr_code, provider, bot_enabled, created_at").order("created_at"),
        (supabase as any).from("users").select("id, email, full_name"),
        (supabase as any).from("whatsapp_inbox_permissions").select("*"),
        // Segredos e identificadores privados são devolvidos apenas por RPCs administrativas.
        (supabase as any).rpc("list_whatsapp_inbox_webhooks"),
        (supabase as any).rpc("list_whatsapp_meta_waba_ids"),
      ]);

      const secrets = new Map<string, string>((hookRes?.data || []).map((h: any) => [h.inbox_id, h.webhook_secret]));
      setInboxes((inboxRes.data || []).map((i: any) => ({ ...i, webhook_secret: secrets.get(i.id) || "" })));
      setMetaWabaIds(Object.fromEntries((wabaRes?.data || []).map((w: any) => [w.inbox_id, w.meta_waba_id || ""])));
      setUsers(userRes.data || []);
      setPermissions(permRes.data || []);
    } catch (e: any) {
      toast.error("Erro ao carregar dados: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    const isMeta = newProvider === "meta_cloud_api";
    if (!newName || (isMeta
      ? (!newMetaPhoneNumberId || !newMetaAccessToken || !newMetaApiVersion)
      : (!newUrl || !newKey || !newInstance))) {
      toast.error("Preencha todos os campos obrigatórios do provider escolhido.");
      return;
    }

    setCreating(true);
    try {
      const { error } = await (supabase as any).rpc("create_whatsapp_inbox_with_provider", {
        _name: newName,
        _provider: newProvider,
        _api_url: isMeta ? null : newUrl,
        _api_key: isMeta ? null : newKey,
        _instance: isMeta ? null : newInstance,
        _meta_phone_number_id: isMeta ? newMetaPhoneNumberId : null,
        _meta_access_token: isMeta ? newMetaAccessToken : null,
        _meta_api_version: isMeta ? newMetaApiVersion : null,
      });
      if (error) throw error;

      toast.success("Caixa de entrada criada!");
      setNewName("");
      setNewUrl("");
      setNewKey("");
      setNewInstance("");
      setNewMetaPhoneNumberId("");
      setNewMetaAccessToken("");
      setNewMetaApiVersion("");
      loadAll();
    } catch (e: any) {
      toast.error("Erro ao criar: " + e.message);
    } finally {
      setCreating(false);
    }
  };

  const [hooking, setHooking] = useState<string | null>(null);
  const reconfigureWebhook = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: id, action: "configure" } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.ok === false) throw new Error(data.error || "Falha ao configurar o webhook");
      if (data?.verified) toast.success("Webhook reconfigurado e confirmado na Evolution API.");
      else toast.warning(data?.aviso || "Webhook enviado, sem confirmação da Evolution.");
      await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: id, action: "status" } });
      loadAll();
    } catch (e: any) {
      toast.error("Webhook: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const saveMetaAppSecret = async (id: string) => {
    const appSecret = metaAppSecrets[id]?.trim();
    if (!appSecret) {
      toast.error("Informe o App Secret da aplicação Meta.");
      return;
    }
    setHooking(id);
    try {
      const { error } = await (supabase as any).rpc("set_whatsapp_meta_app_secret", {
        _inbox_id: id,
        _app_secret: appSecret,
      });
      if (error) throw error;
      setMetaAppSecrets((current) => ({ ...current, [id]: "" }));
      toast.success("App Secret guardado com segurança. O webhook Meta já pode validar assinaturas.");
    } catch (e: any) {
      toast.error("Não foi possível guardar o App Secret: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const saveMetaWabaId = async (id: string) => {
    const wabaId = metaWabaIds[id]?.trim();
    if (!wabaId || !/^\d+$/.test(wabaId)) {
      toast.error("Informe um WABA ID numérico válido.");
      return;
    }
    setHooking(id);
    try {
      const { error } = await (supabase as any).rpc("set_whatsapp_meta_waba_id", {
        _inbox_id: id,
        _waba_id: wabaId,
      });
      if (error) throw error;
      toast.success("WABA ID guardado no cofre seguro.");
    } catch (e: any) {
      toast.error("Não foi possível guardar o WABA ID: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const subscribeMetaWaba = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", {
        body: { inbox_id: id, action: "subscribe" },
      });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (!data?.ok || !data?.subscribed) throw new Error(data?.error || "A Meta não confirmou a subscrição da WABA.");
      toast.success("Conta WhatsApp Business subscrita. Confirme também o callback e o campo messages no Meta Developers.");
    } catch (e: any) {
      toast.error("Subscrição Meta: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const loadChcallConfig = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_whatsapp_chcall_config", { _inbox_id: id });
      if (error) throw error;
      setChcallConfigs((current) => ({ ...current, [id]: data }));
      setChcallWebhooks((current) => ({ ...current, [id]: data.webhook_url || "" }));
      toast.success("Credenciais CHCall geradas e guardadas. Copie os dados para o CHCall.");
    } catch (e: any) { toast.error("Não foi possível gerar a configuração CHCall: " + e.message); }
    finally { setHooking(null); }
  };

  const saveChcallWebhook = async (id: string, enabled: boolean) => {
    setHooking(id);
    try {
      const webhook = chcallWebhooks[id] || "";
      const { error } = await (supabase as any).rpc("set_whatsapp_chcall_webhook", { _inbox_id: id, _webhook_url: webhook, _enabled: enabled });
      if (error) throw error;
      setChcallConfigs((current) => current[id] ? { ...current, [id]: { ...current[id], enabled, webhook_url: webhook || null } } : current);
      toast.success(enabled ? "Integração CHCall activada." : "Integração CHCall desactivada.");
    } catch (e: any) { toast.error("Não foi possível guardar o webhook CHCall: " + e.message); }
    finally { setHooking(null); }
  };

  const runAstraAction = async (id: string, action: "status" | "configure" | "pair") => {
    setHooking(id);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: id, action } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (!data?.ok) throw new Error(data?.error || "O AstraCall não confirmou a operação.");
      if (action === "status") toast.success(data.connected ? "AstraCall conectado: sessão " + data.session_name : "Sessão encontrada, mas ainda não está pareada.");
      if (action === "configure") toast.success("Webhook AstraCall registado na sessão existente.");
      if (action === "pair") toast.success("Pedido de QR enviado. Aguarde a actualização do QR pelo webhook.");
      await loadAll();
    } catch (e: any) {
      toast.error("AstraCall: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const runGoEvolutionAction = async (id: string, action: "status" | "configure" | "pair") => {
    setHooking(id);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: id, action } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (!data?.ok) throw new Error(data?.error || "A GoEvolution não confirmou a operação.");
      if (action === "status") toast.success(data.logged_in ? "GoEvolution ligada e WhatsApp pareado." : data.connected ? "Servidor ligado, a aguardar pareamento." : "Instância desligada.");
      if (action === "configure") toast.success("Webhook GoEvolution configurado na instância existente.");
      if (action === "pair") {
        if (data.pairing_code) setGoPairingCodes((current) => ({ ...current, [id]: data.pairing_code }));
        if (data.qr_code) toast.success("QR de pareamento recebido.");
        else toast.success(data.pairing_code ? "Código de pareamento recebido." : "Pedido de pareamento enviado.");
      }
      await loadAll();
    } catch (e: any) {
      toast.error("GoEvolution: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const saveProviderCredentials = async (id: string) => {
    const config = providerConfigs[id];
    if (!config?.server_url?.trim() || !config?.instance_name?.trim()) {
      toast.error("Informe o endereço do servidor e o identificador da sessão já instalada.");
      return;
    }
    setHooking(id);
    try {
      const { error } = await (supabase as any).rpc("set_whatsapp_provider_credentials", {
        _inbox_id: id,
        _api_url: config.server_url.trim(),
        _instance: config.instance_name.trim(),
        _api_key: config.api_key.trim() || null,
      });
      if (error) throw error;
      setProviderConfigs((current) => ({ ...current, [id]: { ...current[id], api_key: "" } }));
      toast.success("Credenciais guardadas. O NexusPro vai utilizar o servidor e a sessão existentes.");
      await loadAll();
    } catch (e: any) {
      toast.error("Não foi possível guardar as credenciais: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const toggleChatbot = async (id: string, enabled: boolean) => {
    setHooking(id);
    try {
      const { error } = await (supabase as any).from("whatsapp_inboxes").update({ bot_enabled: enabled }).eq("id", id);
      if (error) throw error;
      toast.success(enabled ? "Atendimento automático activado nesta caixa." : "Atendimento automático desactivado.");
      await loadAll();
    } catch (e: any) {
      toast.error("Não foi possível alterar o atendimento automático: " + e.message);
    } finally {
      setHooking(null);
    }
  };

  const verifyMetaConnection = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await supabase.functions.invoke("whatsapp-configure-webhook", { body: { inbox_id: id, action: "status" } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (!data?.connected) throw new Error(data?.error || "A Meta Cloud API não confirmou a conexão.");
      toast.success(data.phone_number ? "Meta Cloud API conectada: " + data.phone_number : "Meta Cloud API conectada.");
      loadAll();
    } catch (e: any) {
      toast.error("Meta Cloud API: " + e.message);
      loadAll();
    } finally {
      setHooking(null);
    }
  };
  const handleDelete = async (id: string) => {
    if (!confirm("Tem certeza que deseja remover esta caixa de entrada?")) return;

    try {
      const { error } = await (supabase as any).from("whatsapp_inboxes").delete().eq("id", id);
      if (error) throw error;
      toast.success("Removida com sucesso");
      loadAll();
    } catch (e: any) {
      toast.error("Erro ao remover: " + e.message);
    }
  };

  const grantPermission = async (inboxId: string, userId: string) => {
    try {
      const { error } = await (supabase as any)
        .from("whatsapp_inbox_permissions")
        .insert({ inbox_id: inboxId, user_id: userId });
      if (error) throw error;
      toast.success("Usuário vinculado com sucesso");
      loadAll();
    } catch (e: any) {
      toast.error("Erro ao vincular usuário: " + e.message);
    }
  };

  const revokePermission = async (permId: string) => {
    try {
      const { error } = await (supabase as any)
        .from("whatsapp_inbox_permissions")
        .delete()
        .eq("id", permId);
      if (error) throw error;
      toast.success("Permissão revogada");
      loadAll();
    } catch (e: any) {
      toast.error("Erro ao revogar: " + e.message);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Plus className="w-5 h-5 text-primary" /> Nova Caixa de Entrada WhatsApp
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Nome Identificador</label>
              <Input placeholder="Ex: Suporte Geral" value={newName} onChange={(e) => setNewName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Provider WhatsApp</label>
              <Select value={newProvider} onValueChange={setNewProvider}>
                <SelectTrigger><SelectValue placeholder="Escolher provider" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="evolution_api">Evolution API</SelectItem>
                  <SelectItem value="go_evolution_api">GoEvolution</SelectItem>
                  <SelectItem value="astracall_api">AstraCall</SelectItem>
                  <SelectItem value="chcall_api">CHCall</SelectItem>
                  <SelectItem value="meta_cloud_api">Meta WhatsApp Cloud API (oficial)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {newProvider !== "meta_cloud_api" ? (
              <>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Instância</label>
                  <Input placeholder="Ex: nexus_suporte" value={newInstance} onChange={(e) => setNewInstance(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">URL da API</label>
                  <Input placeholder="https://api.seuservidor.com" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">API Key</label>
                  <div className="relative">
                    <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <Input type="password" placeholder="Sua API Key" className="pl-10" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Phone Number ID</label>
                  <Input placeholder="ID do número no WhatsApp Manager" value={newMetaPhoneNumberId} onChange={(e) => setNewMetaPhoneNumberId(e.target.value)} />
                </div>
                <div className="space-y-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Versão Graph API</label>
                  <Input placeholder="Ex: vXX.X" value={newMetaApiVersion} onChange={(e) => setNewMetaApiVersion(e.target.value)} />
                </div>
                <div className="space-y-2 md:col-span-2">
                  <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Access Token permanente</label>
                  <Input type="password" placeholder="Token da Meta Cloud API" value={newMetaAccessToken} onChange={(e) => setNewMetaAccessToken(e.target.value)} />
                </div>
                <p className="md:col-span-2 text-xs text-muted-foreground">A Meta Cloud API envia texto e recebe mensagens pelo webhook verificado. Configure também o App Secret no cartão da caixa para validar as assinaturas.</p>
              </>
            )}
          </div>
          <Button className="mt-6 w-full md:w-auto" onClick={handleCreate} disabled={creating}>
            {creating ? <RefreshCw className="animate-spin mr-2" /> : <Plus className="mr-2" />}
            Vincular WhatsApp
          </Button>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {loading ? (
          <div className="col-span-full py-12 text-center text-muted-foreground">
            <RefreshCw className="animate-spin w-8 h-8 mx-auto mb-2 opacity-50" />
            Carregando configurações...
          </div>
        ) : inboxes.length === 0 ? (
          <div className="col-span-full py-12 text-center text-muted-foreground border-2 border-dashed rounded-xl">
            Nenhuma caixa de entrada configurada.
          </div>
        ) : inboxes.map((inbox) => (
          <Card key={inbox.id} className="overflow-hidden flex flex-col justify-between">
            <div>
              <div className={`h-1 w-full ${inbox.status === "connected" ? "bg-green-500" : "bg-red-500"}`} />
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-md truncate">{inbox.name}</CardTitle>
                  <Badge variant={inbox.status === "connected" ? "default" : "destructive"}>
                    {inbox.status === "connected" ? "Online" : "Offline"}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="text-[10px] space-y-1">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Layout className="w-3 h-3" />
                    <span>Provider: <strong className="text-foreground">{({ evolution_api: "Evolution API", go_evolution_api: "GoEvolution", astracall_api: "AstraCall", chcall_api: "CHCall", meta_cloud_api: "Meta Cloud API" } as Record<string, string>)[inbox.provider] || inbox.provider}</strong></span>
                  </div>
                  {inbox.provider !== "meta_cloud_api" && <div className="flex items-center gap-2 text-muted-foreground"><Globe className="w-3 h-3" /><span className="truncate">URL: {inbox.evolution_api_url}</span></div>}
                  <div className="rounded border bg-secondary/50 p-2 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-foreground">Atendimento automático com IA</span>
                      <Badge variant={inbox.bot_enabled ? "default" : "secondary"}>{inbox.bot_enabled ? "Activo" : "Desactivado"}</Badge>
                    </div>
                    <Button type="button" variant={inbox.bot_enabled ? "destructive" : "outline"} size="sm" className="w-full h-7 text-[10px]" disabled={hooking === inbox.id} onClick={() => toggleChatbot(inbox.id, !inbox.bot_enabled)}>
                      {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : null}
                      {inbox.bot_enabled ? "Desactivar atendimento automático" : "Activar atendimento automático"}
                    </Button>
                    <p className="text-[9px] text-muted-foreground">Responde apenas a mensagens novas. Pedidos de atendente e assuntos sensíveis pausam a IA por 24 horas. A caixa começa desligada.</p>
                  </div>
                  {inbox.provider === "evolution_api" ? (
                  <div className="bg-secondary/50 p-2 rounded mt-2">
                    <p className="font-semibold text-foreground mb-1">Webhook URL:</p>
                    <code className="text-[9px] block bg-background p-1 rounded border select-all break-all">
                      {`${SUPABASE_URL}/functions/v1/whatsapp-webhook?inbox=${inbox.id}&secret=${inbox.webhook_secret}`}
                    </code>
                    <Button
                      type="button" variant="outline" size="sm" className="h-6 text-[10px] mt-1"
                      onClick={async () => {
                        if (!confirm("Gerar um novo segredo? A URL do webhook mudará e precisa ser atualizada na Evolution API.")) return;
                        const { error } = await (supabase as any).rpc("rotate_whatsapp_webhook_secret", { _inbox: inbox.id });
                        if (error) toast.error(error.message); else { toast.success("Novo segredo gerado. Atualize a URL na Evolution API."); loadAll(); }
                      }}
                    >
                      Regenerar segredo
                    </Button>
                    <p className="text-[9px] text-muted-foreground mt-1">Na Evolution API ative os eventos: MESSAGES_UPSERT, MESSAGES_UPDATE, CONNECTION_UPDATE e QRCODE_UPDATED.</p>
                  </div>
                  ) : inbox.provider === "meta_cloud_api" ? (
                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
                      <p className="font-semibold text-foreground">Webhook Meta</p>
                      <p className="text-[9px] text-muted-foreground">Use este endereço como Callback URL no painel Meta. O token de verificação é o mesmo segredo exibido no endereço.</p>
                      <code className="text-[9px] block bg-background p-1 rounded border select-all break-all">
                        {`${SUPABASE_URL}/functions/v1/whatsapp-webhook?inbox=${inbox.id}&secret=${inbox.webhook_secret}`}
                      </code>
                      <p className="text-[9px] text-muted-foreground">No produto Webhooks da Meta, seleccione WhatsApp Business Account e subscreva o campo messages.</p>
                      <Input
                        type="password"
                        placeholder="App Secret da aplicação Meta"
                        value={metaAppSecrets[inbox.id] || ""}
                        onChange={(e) => setMetaAppSecrets((current) => ({ ...current, [inbox.id]: e.target.value }))}
                      />
                      <Button type="button" variant="outline" size="sm" className="h-7 text-[10px] w-full" disabled={hooking === inbox.id} onClick={() => saveMetaAppSecret(inbox.id)}>
                        {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : <Key className="w-3 h-3 mr-1" />}
                        Guardar App Secret
                      </Button>
                      <Input
                        inputMode="numeric"
                        placeholder="WABA ID da conta WhatsApp Business"
                        value={metaWabaIds[inbox.id] || ""}
                        onChange={(e) => setMetaWabaIds((current) => ({ ...current, [inbox.id]: e.target.value.replace(/\D/g, "") }))}
                      />
                      <Button type="button" variant="outline" size="sm" className="h-7 text-[10px] w-full" disabled={hooking === inbox.id} onClick={() => saveMetaWabaId(inbox.id)}>
                        Guardar WABA ID
                      </Button>
                      <Button type="button" variant="default" size="sm" className="h-7 text-[10px] w-full" disabled={hooking === inbox.id} onClick={() => subscribeMetaWaba(inbox.id)}>
                        {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : <ExternalLink className="w-3 h-3 mr-1" />}
                        Subscrever conta WhatsApp Business
                      </Button>
                      <p className="text-[9px] text-muted-foreground">As mensagens só são aceites com assinatura X-Hub-Signature-256 válida. O App Secret fica no servidor. Depois de guardar o WABA ID, subscreva a conta e confirme no Meta Developers que o callback está verificado e o campo messages activo.</p>
                    </div>
                  ) : inbox.provider === "chcall_api" ? (                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
                      <p className="font-semibold text-foreground">Integração CHCall / Chatwoot</p>
                      <p className="text-[9px] text-muted-foreground">O NexusPro gera os IDs e o token, tal como a integração de referência BeBrave. A configuração começa desligada.</p>
                      <Button type="button" variant="outline" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => loadChcallConfig(inbox.id)}>
                        {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : <Key className="w-3 h-3 mr-1" />}
                        Gerar / consultar credenciais CHCall
                      </Button>
                      {chcallConfigs[inbox.id] && (
                        <div className="space-y-1 rounded border bg-background p-2">
                          <p className="text-[9px] font-semibold">Copie estes dados para a aba Integração CriaHubApi do CHCall:</p>
                          <p className="text-[9px] break-all">Account ID: <code>{chcallConfigs[inbox.id].account_id}</code></p>
                          <p className="text-[9px] break-all">Inbox ID: <code>{chcallConfigs[inbox.id].inbox_id}</code></p>
                          <p className="text-[9px] break-all">Access Token: <code>{chcallConfigs[inbox.id].access_token}</code></p>
                          <p className="text-[9px] break-all">Inbox Identifier: <code>{chcallConfigs[inbox.id].inbox_identifier}</code></p>
                          <p className="text-[9px] break-all">API URL: <code>{SUPABASE_URL}/functions/v1/chcall-chatwoot/api/chatwoot</code></p>
                        </div>
                      )}
                      <Input placeholder="Cole aqui o webhook da sessão fornecido pelo CHCall" value={chcallWebhooks[inbox.id] || ""} onChange={(e) => setChcallWebhooks((current) => ({ ...current, [inbox.id]: e.target.value }))} />
                      <Button type="button" variant="outline" size="sm" className="w-full" disabled={hooking === inbox.id || !chcallConfigs[inbox.id]} onClick={() => saveChcallWebhook(inbox.id, false)}>Guardar webhook, manter desligado</Button>
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id || !chcallConfigs[inbox.id] || !(chcallWebhooks[inbox.id] || "").trim()} onClick={() => saveChcallWebhook(inbox.id, true)}>Activar integração CHCall</Button>
                      <p className="text-[9px] text-muted-foreground">A URL pública usa /public/api/v1/inboxes/{"{Inbox Identifier}"}. A API de aplicação usa /api/v1/accounts/{"{Account ID}"} e o Access Token. Teste com um número de homologação antes de activar utilizadores.</p>
                    </div>
                  ) : inbox.provider === "astracall_api" ? (
                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
                      <p className="font-semibold text-foreground">Credenciais e ligação AstraCall</p>
                      <p className="text-[9px] text-muted-foreground">Utiliza a instalação e a sessão que já existem no servidor. Não cria nem reinstala sessões.</p>
                      <Input placeholder="URL do servidor existente" value={providerConfigs[inbox.id]?.server_url ?? inbox.evolution_api_url ?? ""} onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: e.target.value, instance_name: current[inbox.id]?.instance_name ?? inbox.instance_name ?? "", api_key: current[inbox.id]?.api_key ?? "" } }))} />
                      <Input placeholder="Nome / ID da sessão existente" value={providerConfigs[inbox.id]?.instance_name ?? inbox.instance_name ?? ""} onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: current[inbox.id]?.server_url ?? inbox.evolution_api_url ?? "", instance_name: e.target.value, api_key: current[inbox.id]?.api_key ?? "" } }))} />
                      <Input type="password" placeholder="API Key (vazio mantém a actual)" value={providerConfigs[inbox.id]?.api_key ?? ""} onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: current[inbox.id]?.server_url ?? inbox.evolution_api_url ?? "", instance_name: current[inbox.id]?.instance_name ?? inbox.instance_name ?? "", api_key: e.target.value } }))} />
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => saveProviderCredentials(inbox.id)}>Guardar credenciais do servidor</Button>
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => runAstraAction(inbox.id, "status")}>Testar ligação</Button>
                        <Button type="button" variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => runAstraAction(inbox.id, "configure")}>Registar webhook</Button>
                      </div>
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => runAstraAction(inbox.id, "pair")}>Solicitar QR de pareamento</Button>
                      {inbox.qr_code && <div className="rounded border bg-background p-2 text-center"><p className="text-[10px] font-semibold mb-2">QR recebido do AstraCall</p><img src={inbox.qr_code.startsWith("data:image/") ? inbox.qr_code : `data:image/png;base64,${inbox.qr_code}`} alt="QR de pareamento WhatsApp" className="mx-auto max-h-48 w-auto" /><p className="text-[9px] text-muted-foreground mt-1">Leia com o WhatsApp para concluir o pareamento.</p></div>}
                      <p className="text-[9px] text-muted-foreground">O teste consulta a sessão existente. O QR só aparece depois de o AstraCall enviar o evento de código QR para o webhook.</p>
                    </div>
                  ) : inbox.provider === "go_evolution_api" ? (
                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
                      <p className="font-semibold text-foreground">{inbox.provider === "astracall_api" ? "Credenciais AstraCall" : "Credenciais GoEvolution"}</p>
                      <p className="text-[9px] text-muted-foreground">O servidor já está instalado. Informe os dados da instalação existente. O NexusPro não cria nem reinstala sessões.</p>
                      <Input
                        placeholder="URL do servidor existente"
                        value={providerConfigs[inbox.id]?.server_url ?? inbox.evolution_api_url ?? ""}
                        onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: e.target.value, instance_name: current[inbox.id]?.instance_name ?? inbox.instance_name ?? "", api_key: current[inbox.id]?.api_key ?? "" } }))}
                      />
                      <Input
                        placeholder="Nome / ID da sessão existente"
                        value={providerConfigs[inbox.id]?.instance_name ?? inbox.instance_name ?? ""}
                        onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: current[inbox.id]?.server_url ?? inbox.evolution_api_url ?? "", instance_name: e.target.value, api_key: current[inbox.id]?.api_key ?? "" } }))}
                      />
                      <Input
                        type="password"
                        placeholder="API Key / token (deixe vazio para manter a actual)"
                        value={providerConfigs[inbox.id]?.api_key ?? ""}
                        onChange={(e) => setProviderConfigs((current) => ({ ...current, [inbox.id]: { server_url: current[inbox.id]?.server_url ?? inbox.evolution_api_url ?? "", instance_name: current[inbox.id]?.instance_name ?? inbox.instance_name ?? "", api_key: e.target.value } }))}
                      />
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => saveProviderCredentials(inbox.id)}>
                        {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : <Key className="w-3 h-3 mr-1" />}
                        Guardar credenciais do servidor
                      </Button>
                      <p className="text-[9px] text-muted-foreground">A chave fica em whatsapp_inbox_secrets e nunca é devolvida ao navegador. Se não alterar a chave, deixe o campo vazio.</p>
                      <div className="grid grid-cols-2 gap-2">
                        <Button type="button" variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => runGoEvolutionAction(inbox.id, "status")}>Testar ligação</Button>
                        <Button type="button" variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => runGoEvolutionAction(inbox.id, "configure")}>Registar webhook</Button>
                      </div>
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => runGoEvolutionAction(inbox.id, "pair")}>Solicitar QR de pareamento</Button>
                      {inbox.qr_code && <div className="rounded border bg-background p-2 text-center"><p className="text-[10px] font-semibold mb-2">QR recebido do GoEvolution</p><img src={inbox.qr_code.startsWith("data:image/") ? inbox.qr_code : `data:image/png;base64,${inbox.qr_code}`} alt="QR de pareamento WhatsApp" className="mx-auto max-h-48 w-auto" /><p className="text-[9px] text-muted-foreground mt-1">Leia com o WhatsApp para concluir o pareamento.</p></div>}
                      {goPairingCodes[inbox.id] && <p className="rounded border bg-background p-2 text-center text-xs">Código de pareamento: <strong className="font-mono">{goPairingCodes[inbox.id]}</strong></p>}
                    </div>
                  ) : (
                    <div className="bg-secondary/50 p-2 rounded mt-2">
                      <p className="font-semibold text-foreground">Integração {inbox.provider === "chcall_api" ? "CHCall" : "AstraCall / GoEvolution"}</p>
                      <p className="text-[9px] text-muted-foreground">A ligação e os webhooks deste fornecedor ainda estão a ser concluídos. A caixa não será marcada como conectada sem confirmação do fornecedor.</p>
                    </div>
                  )}
                </div>

                {/* Gestão de Permissões de Usuários */}
                <div className="pt-3 border-t">
                  <p className="text-[10px] font-bold text-muted-foreground uppercase mb-2">Usuários com Acesso</p>
                  <div className="flex flex-wrap gap-1 mb-2">
                    {permissions
                      .filter((p) => p.inbox_id === inbox.id)
                      .map((p) => {
                        const u = users.find((usr) => usr.id === p.user_id);
                        return (
                          <Badge key={p.id} variant="secondary" className="flex items-center gap-1 text-[10px]">
                            {u?.email || "Usuário"}
                            <X className="w-3 h-3 cursor-pointer hover:text-destructive" onClick={() => revokePermission(p.id)} />
                          </Badge>
                        );
                      })}
                  </div>
                  <Select onValueChange={(uid) => grantPermission(inbox.id, uid)}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Adicionar acesso para usuário..." />
                    </SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>{u.email}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </CardContent>
            </div>

            <div className="p-4 pt-0 flex gap-2">
              {inbox.provider === "evolution_api" && (
                <Button variant="outline" size="sm" className="flex-1 text-[10px]" onClick={() => window.open(`${inbox.evolution_api_url}/manager/${inbox.instance_name}`, "_blank")}>
                  <ExternalLink className="w-3 h-3 mr-1" /> Manager
                </Button>
              )}
              {inbox.provider === "evolution_api" ? (
                <Button variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => reconfigureWebhook(inbox.id)}>
                  <RefreshCw className={`w-4 h-4 mr-1 ${hooking === inbox.id ? "animate-spin" : ""}`} /> Reconfigurar webhook
                </Button>
              ) : inbox.provider === "meta_cloud_api" ? (
                <Button variant="outline" size="sm" disabled={hooking === inbox.id} onClick={() => verifyMetaConnection(inbox.id)}>
                  <RefreshCw className={`w-4 h-4 mr-1 ${hooking === inbox.id ? "animate-spin" : ""}`} /> Verificar Meta
                </Button>
              ) : null}
              <Button variant="outline" size="sm" className="bg-red-50 text-red-600 hover:bg-red-100 hover:text-red-700 border-red-200" onClick={() => handleDelete(inbox.id)}>
                <Trash2 className="w-3 h-3" />
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
