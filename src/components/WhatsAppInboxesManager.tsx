import { useState, useEffect } from "react";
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
  evolution_api_key: string;
  instance_name: string;
  webhook_secret: string;
  status: string;
  phone_number: string | null;
}

export default function WhatsAppInboxesManager() {
  const [inboxes, setInboxes] = useState<Inbox[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);

  const [users, setUsers] = useState<any[]>([]);
  const [permissions, setPermissions] = useState<any[]>([]);

  // New inbox form
  const [newName, setNewName] = useState("");
  const [newUrl, setNewUrl] = useState("");
  const [newKey, setNewKey] = useState("");
  const [newInstance, setNewInstance] = useState("");

  useEffect(() => {
    loadAll();
  }, []);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [inboxRes, userRes, permRes] = await Promise.all([
        (supabase as any).from("whatsapp_inboxes").select("*").order("created_at"),
        (supabase as any).from("users").select("id, email, full_name"),
        (supabase as any).from("whatsapp_inbox_permissions").select("*"),
      ]);

      setInboxes(inboxRes.data || []);
      setUsers(userRes.data || []);
      setPermissions(permRes.data || []);
    } catch (e: any) {
      toast.error("Erro ao carregar dados: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleCreate = async () => {
    if (!newName || !newUrl || !newKey || !newInstance) {
      toast.error("Preencha todos os campos");
      return;
    }

    setCreating(true);
    try {
      const secret = Math.random().toString(36).substring(2, 15);
      const { error } = await (supabase as any).from("whatsapp_inboxes").insert({
        organization_id: "00000000-0000-0000-0000-000000000000",
        name: newName,
        evolution_api_url: newUrl.replace(/\/+$/, ""),
        evolution_api_key: newKey,
        instance_name: newInstance,
        webhook_secret: secret,
        status: "disconnected",
      });

      if (error) throw error;

      toast.success("Caixa de entrada criada!");
      setNewName(""); setNewUrl(""); setNewKey(""); setNewInstance("");
      loadAll();
    } catch (e: any) {
      toast.error("Erro ao criar: " + e.message);
    } finally {
      setCreating(false);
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
              <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">Instância (Evolution)</label>
              <Input placeholder="Ex: nexus_suporte" value={newInstance} onChange={(e) => setNewInstance(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">URL da API</label>
              <Input placeholder="https://api.seuservidor.com" value={newUrl} onChange={(e) => setNewUrl(e.target.value)} />
            </div>
            <div className="space-y-2">
              <label className="text-xs font-bold uppercase tracking-widest text-muted-foreground">API Key</label>
              <div className="relative">
                <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                <Input type="password" placeholder="Sua API Key" className="pl-10" value={newKey} onChange={(e) => setNewKey(e.target.value)} />
              </div>
            </div>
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
                    <span>Instância: <strong className="text-foreground">{inbox.instance_name}</strong></span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Globe className="w-3 h-3" />
                    <span className="truncate">URL: {inbox.evolution_api_url}</span>
                  </div>
                  <div className="bg-secondary/50 p-2 rounded mt-2">
                    <p className="font-semibold text-foreground mb-1">Webhook URL:</p>
                    <code className="text-[9px] block bg-background p-1 rounded border select-all">
                      {`${SUPABASE_URL}/functions/v1/whatsapp-webhook?inbox=${inbox.id}&secret=${inbox.webhook_secret}`}
                    </code>
                    <p className="text-[9px] text-muted-foreground mt-1">Na Evolution API ative os eventos: MESSAGES_UPSERT, MESSAGES_UPDATE, CONNECTION_UPDATE e QRCODE_UPDATED.</p>
                  </div>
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
              <Button variant="outline" size="sm" className="flex-1 text-[10px]" onClick={() => window.open(`${inbox.evolution_api_url}/manager/${inbox.instance_name}`, "_blank")}>
                <ExternalLink className="w-3 h-3 mr-1" /> Manager
              </Button>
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
