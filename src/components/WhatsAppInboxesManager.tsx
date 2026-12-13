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
  const [chcallConfigs, setChcallConfigs] = useState<Record<string, { account_id: string; inbox_id: string; access_token: string; inbox_identifier: string; enabled: boolean; webhook_url: string | null }>>({});
  const [chcallWebhooks, setChcallWebhooks] = useState<Record<string, string>>({});


  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [inboxRes, userRes, permRes, hookRes] = await Promise.all([
        (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name, evolution_api_url, status, phone_number, provider, bot_enabled, created_at").order("created_at"),
        (supabase as any).from("users").select("id, email, full_name"),
        (supabase as any).from("whatsapp_inbox_permissions").select("*"),
        // Segredos do webhook: RPC restrita a administradores (a tabela de segredos não é legível pelo navegador).
        (supabase as any).rpc("list_whatsapp_inbox_webhooks"),
      ]);

      const secrets = new Map<string, string>((hookRes?.data || []).map((h: any) => [h.inbox_id, h.webhook_secret]));
      setInboxes((inboxRes.data || []).map((i: any) => ({ ...i, webhook_secret: secrets.get(i.id) || "" })));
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

const loadChcallConfig = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_whatsapp_chcall_config", { _inbox_id: id });
      if (error) throw error;
      setChcallConfigs((current) => ({ ...current, [id]: data }));
      setChcallWebhooks((current) => ({ ...current, [id]: data.webhook_url || "" }));
      toast.success("Credenciais CHCall geradas e guardadas. Copie os dados para o CHCall.");
    } catch (e: any) {
      toast.error("Não foi possível gerar a configuração CHCall: " + e.message);
    } finally { setHooking(null); }
  };

  const saveChcallWebhook = async (id: string, enabled: boolean) => {
    setHooking(id);
    try {
      const webhook = chcallWebhooks[id] || "";
      const { error } = await (supabase as any).rpc("set_whatsapp_chcall_webhook", { _inbox_id: id, _webhook_url: webhook, _enabled: enabled });
      if (error) throw error;
      setChcallConfigs((current) => current[id] ? { ...current, [id]: { ...current[id], enabled, webhook_url: webhook || null } } : current);
      toast.success(enabled ? "Integração CHCall activada." : "Integração CHCall desactivada.");
    } catch (e: any) {
      toast.error("Não foi possível guardar o webhook CHCall: " + e.message);
    } finally { setHooking(null); }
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
                      <p className="text-[9px] text-muted-foreground">As mensagens só são aceites com assinatura X-Hub-Signature-256 válida. O App Secret fica no servidor e nunca é devolvido ao navegador.</p>
                    </div>
                  ) : inbox.provider === "chcall_api" ? (
                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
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
                          <p className="text-[9px] break-all">API URL: <code>{SUPABASE_URL}/functions/v1/chcall-chatwoot</code></p>
                        </div>
                      )}
                      <Input placeholder="Cole aqui o webhook da sessão fornecido pelo CHCall" value={chcallWebhooks[inbox.id] || ""} onChange={(e) => setChcallWebhooks((current) => ({ ...current, [inbox.id]: e.target.value }))} />
                      <Button type="button" variant="outline" size="sm" className="w-full" disabled={hooking === inbox.id || !chcallConfigs[inbox.id]} onClick={() => saveChcallWebhook(inbox.id, false)}>Guardar webhook, manter desligado</Button>
                      <Button type="button" size="sm" className="w-full" disabled={hooking === inbox.id || !chcallConfigs[inbox.id] || !(chcallWebhooks[inbox.id] || "").trim()} onClick={() => saveChcallWebhook(inbox.id, true)}>Activar integração CHCall</Button>
                      <p className="text-[9px] text-muted-foreground">A URL pública usa /public/api/v1/inboxes/{"{Inbox Identifier}"}. A API de aplicação usa /api/v1/accounts/{"{Account ID}"} e o Access Token. Teste com um número de homologação antes de activar utilizadores.</p>
                    </div>t } from "react";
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
  const [chcallConfigs, setChcallConfigs] = useState<Record<string, { account_id: string; inbox_id: string; access_token: string; inbox_identifier: string; enabled: boolean; webhook_url: string | null }>>({});
  const [chcallWebhooks, setChcallWebhooks] = useState<Record<string, string>>({});


  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [inboxRes, userRes, permRes, hookRes] = await Promise.all([
        (supabase as any).from("whatsapp_inboxes").select("id, name, instance_name, evolution_api_url, status, phone_number, provider, bot_enabled, created_at").order("created_at"),
        (supabase as any).from("users").select("id, email, full_name"),
        (supabase as any).from("whatsapp_inbox_permissions").select("*"),
        // Segredos do webhook: RPC restrita a administradores (a tabela de segredos não é legível pelo navegador).
        (supabase as any).rpc("list_whatsapp_inbox_webhooks"),
      ]);

      const secrets = new Map<string, string>((hookRes?.data || []).map((h: any) => [h.inbox_id, h.webhook_secret]));
      setInboxes((inboxRes.data || []).map((i: any) => ({ ...i, webhook_secret: secrets.get(i.id) || "" })));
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

const loadChcallConfig = async (id: string) => {
    setHooking(id);
    try {
      const { data, error } = await (supabase as any).rpc("get_or_create_whatsapp_chcall_config", { _inbox_id: id });
      if (error) throw error;
      setChcallConfigs((current) => ({ ...current, [id]: data }));
      setChcallWebhooks((current) => ({ ...current, [id]: data.webhook_url || "" }));
      toast.success("Credenciais CHCall geradas e guardadas. Copie os dados para o CHCall.");
    } catch (e: any) {
      toast.error("Não foi possível gerar a configuração CHCall: " + e.message);
    } finally { setHooking(null); }
  };

  const saveChcallWebhook = async (id: string, enabled: boolean) => {
    setHooking(id);
    try {
      const webhook = chcallWebhooks[id] || "";
      const { error } = await (supabase as any).rpc("set_whatsapp_chcall_webhook", { _inbox_id: id, _webhook_url: webhook, _enabled: enabled });
      if (error) throw error;
      setChcallConfigs((current) => current[id] ? { ...current, [id]: { ...current[id], enabled, webhook_url: webhook || null } } : current);
      toast.success(enabled ? "Integração CHCall activada." : "Integração CHCall desactivada.");
    } catch (e: any) {
      toast.error("Não foi possível guardar o webhook CHCall: " + e.message);
    } finally { setHooking(null); }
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
                      <p className="text-[9px] text-muted-foreground">As mensagens só são aceites com assinatura X-Hub-Signature-256 válida. O App Secret fica no servidor e nunca é devolvido ao navegador.</p>
                    </div>
                  ) : inbox.provider === "chcall_api" ? (
                    <div className="bg-secondary/50 p-2 rounded mt-2 space-y-2">
                      <p className="font-semibold text-foreground">Integração CHCall / Chatwoot</p>
                      <p className="text-[9px] text-muted-foreground">Configure os identificadores e o token fornecidos pelo CHCall. O token é guardado apenas no servidor e não volta a ser apresentado.</p>
                      <Input placeholder="Account ID" value={chcallForms[inbox.id]?.accountId || ""} onChange={(e) => setChcallForms((current) => ({ ...current, [inbox.id]: { accountId: e.target.value, inboxId: current[inbox.id]?.inboxId || "", accessToken: current[inbox.id]?.accessToken || "", inboxIdentifier: current[inbox.id]?.inboxIdentifier || "" } }))} />
                      <Input placeholder="Inbox ID" value={chcallForms[inbox.id]?.inboxId || ""} onChange={(e) => setChcallForms((current) => ({ ...current, [inbox.id]: { accountId: current[inbox.id]?.accountId || "", inboxId: e.target.value, accessToken: current[inbox.id]?.accessToken || "", inboxIdentifier: current[inbox.id]?.inboxIdentifier || "" } }))} />
                      <Input placeholder="Inbox Identifier" value={chcallForms[inbox.id]?.inboxIdentifier || ""} onChange={(e) => setChcallForms((current) => ({ ...current, [inbox.id]: { accountId: current[inbox.id]?.accountId || "", inboxId: current[inbox.id]?.inboxId || "", accessToken: current[inbox.id]?.accessToken || "", inboxIdentifier: e.target.value } }))} />
                      <Input type="password" placeholder="Access Token CHCall" value={chcallForms[inbox.id]?.accessToken || ""} onChange={(e) => setChcallForms((current) => ({ ...current, [inbox.id]: { accountId: current[inbox.id]?.accountId || "", inboxId: current[inbox.id]?.inboxId || "", accessToken: e.target.value, inboxIdentifier: current[inbox.id]?.inboxIdentifier || "" } }))} />
                      <Button type="button" variant="outline" size="sm" className="w-full" disabled={hooking === inbox.id} onClick={() => saveChcallConfig(inbox.id)}>
                        {hooking === inbox.id ? <RefreshCw className="w-3 h-3 mr-1 animate-spin" /> : <Key className="w-3 h-3 mr-1" />}
                        Guardar configuração CHCall
                      </Button>
                      <p className="text-[9px] text-muted-foreground">API compatível Chatwoot: {import.meta.env.VITE_SUPABASE_URL || "URL do Supabase"}/functions/v1/chcall-chatwoot. Use o Inbox Identifier no endpoint público e Account ID + Access Token na API de aplicação. A recepção de mensagens já está ligada ao CRM; valide com um número de teste antes de activar em produção.</p>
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
