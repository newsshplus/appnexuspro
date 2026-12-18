import { useCallback, useEffect, useState } from "react";
import { ExternalLink, Loader2, RefreshCw, ShoppingBag, ShieldCheck, AlertCircle, CheckCircle2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";
import { edgeErrorMessage } from "@/lib/edgeError";

type SellerAccount = {
  id: string;
  marketplace_user_id: string;
  nickname: string | null;
  country_id: string | null;
  scopes: string[];
  status: "connected" | "reauthorization_required" | "disconnected";
  token_expires_at: string;
  last_validated_at: string | null;
  created_at: string;
};

type StatusResponse = {
  configured: boolean;
  redirect_uri: string | null;
  app_id?: string | null;
  has_secret?: boolean;
  source?: string;
  accounts: SellerAccount[];
};

export default function MercadoLivreIntegration() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [appId, setAppId] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [redirectUri, setRedirectUri] = useState("");
  const [savingCfg, setSavingCfg] = useState(false);
  const suggestedRedirect = (import.meta.env.VITE_SUPABASE_URL || "") + "/functions/v1/mercadolivre-oauth";

  const saveConfig = async () => {
    setSavingCfg(true);
    try {
      const { data, error } = await supabase.functions.invoke("mercadolivre-oauth", {
        body: { action: "save_config", app_id: appId, app_secret: appSecret, redirect_uri: redirectUri || suggestedRedirect },
      });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      toast.success("Credenciais guardadas no Supabase.");
      setAppSecret("");
      await loadStatus();
    } catch (error: any) {
      toast.error("Não foi possível guardar: " + (error?.message || String(error)));
    } finally {
      setSavingCfg(false);
    }
  };

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("mercadolivre-oauth", {
        body: { action: "status" },
      });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      setStatus(data as StatusResponse);
    } catch (error: any) {
      toast.error("Não foi possível consultar a integração Mercado Livre: " + (error?.message || String(error)));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadStatus(); }, [loadStatus]);
  useEffect(() => {
    if (status) { setAppId((v) => v || status.app_id || ""); setRedirectUri((v) => v || status.redirect_uri || ""); }
  }, [status]);

  const connect = async () => {
    setConnecting(true);
    try {
      const { data, error } = await supabase.functions.invoke("mercadolivre-oauth", {
        body: { action: "start" },
      });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (!data?.authorization_url || typeof data.authorization_url !== "string") {
        throw new Error(data?.error || "O servidor não devolveu o endereço de autorização.");
      }
      const target = new URL(data.authorization_url);
      if (target.protocol !== "https:" || target.hostname !== "auth.mercadolivre.com.br") {
        throw new Error("O endereço de autorização devolvido pelo servidor não é válido.");
      }
      window.location.assign(target.toString());
    } catch (error: any) {
      toast.error("Não foi possível iniciar a ligação: " + (error?.message || String(error)));
      setConnecting(false);
    }
  };

  const connected = status?.accounts?.filter((account) => account.status === "connected").length || 0;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <CardTitle className="flex items-center gap-2"><ShoppingBag className="h-5 w-5" /> Mercado Livre Developers</CardTitle>
              <CardDescription>Autorize a conta oficial do Mercado Livre para ligar o NexusPro à API da plataforma.</CardDescription>
            </div>
            <Badge variant={connected > 0 ? "default" : "secondary"}>{connected > 0 ? connected + " conta(s) ligada(s)" : "Sem conta ligada"}</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> A consultar configuração...</div>
          ) : (
            <>
              <div className="rounded-lg border border-border p-4 space-y-2">
                <div className="flex items-center gap-2 font-medium">
                  {status?.configured ? <CheckCircle2 className="h-4 w-4 text-emerald-500" /> : <AlertCircle className="h-4 w-4 text-amber-500" />}
                  {status?.configured ? "Aplicação configurada no servidor" : "Faltam credenciais no servidor"}
                </div>
                <p className="text-sm text-muted-foreground">
                  {status?.configured
                    ? "O OAuth está preparado. Pode iniciar a autorização segura da conta."
                    : "Preencha e guarde as credenciais abaixo."}
                </p>
                {status?.redirect_uri && <p className="break-all text-xs text-muted-foreground">Redirect URI: {status.redirect_uri}</p>}
              </div>
              <div className="rounded-lg border border-border p-4 space-y-3">
                <p className="font-medium text-sm">Credenciais da aplicação (Mercado Livre Developers)</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1"><Label htmlFor="meli-app-id">App ID</Label><Input id="meli-app-id" inputMode="numeric" value={appId} onChange={(e) => setAppId(e.target.value)} placeholder="Ex.: 1234567890123456" /></div>
                  <div className="space-y-1"><Label htmlFor="meli-secret">Secret Key</Label><Input id="meli-secret" type="password" autoComplete="new-password" value={appSecret} onChange={(e) => setAppSecret(e.target.value)} placeholder={status?.has_secret ? "•••••••• (deixe vazio para manter)" : "Secret Key"} /></div>
                </div>
                <div className="space-y-1"><Label htmlFor="meli-redirect">Redirect URI</Label><Input id="meli-redirect" value={redirectUri} onChange={(e) => setRedirectUri(e.target.value)} placeholder={suggestedRedirect} /><p className="text-xs text-muted-foreground">Cadastre exatamente este endereço no app do Mercado Livre. Sugestão: {suggestedRedirect}</p></div>
                <Button onClick={saveConfig} disabled={savingCfg || !appId.trim()}>{savingCfg && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar credenciais</Button>
                <p className="text-xs text-muted-foreground">Guardadas no Supabase numa tabela sem acesso pelo navegador. Para ligar as 2 contas: clique em "Ligar conta", autorize com a 1ª conta; depois saia do Mercado Livre (ou use outra janela anónima) e repita com a 2ª. O mesmo app serve para as duas.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button onClick={connect} disabled={!status?.configured || connecting}>
                  {connecting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <ExternalLink className="mr-2 h-4 w-4" />}
                  Ligar conta Mercado Livre
                </Button>
                <Button variant="outline" onClick={() => void loadStatus()} disabled={loading || connecting}>
                  <RefreshCw className="mr-2 h-4 w-4" /> Actualizar estado
                </Button>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5" /> Contas autorizadas</CardTitle>
          <CardDescription>Os tokens ficam cifrados no servidor. Esta área mostra apenas o estado e os dados públicos da conta.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="py-6 text-sm text-muted-foreground">A carregar contas...</div>
          ) : !status?.accounts?.length ? (
            <div className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Ainda não existe nenhuma conta Mercado Livre autorizada.</div>
          ) : (
            <div className="space-y-3">
              {status.accounts.map((account) => (
                <div key={account.id} className="flex flex-col gap-3 rounded-lg border border-border p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">{account.nickname || "Conta Mercado Livre"}</p>
                    <p className="text-xs text-muted-foreground">Utilizador {account.marketplace_user_id}{account.country_id ? " · " + account.country_id : ""}</p>
                    <p className="text-xs text-muted-foreground">Token válido até {new Date(account.token_expires_at).toLocaleString("pt-PT")}</p>
                  </div>
                  <Badge variant={account.status === "connected" ? "default" : "destructive"}>
                    {account.status === "connected" ? "Ligada" : account.status === "reauthorization_required" ? "Requer nova autorização" : "Desligada"}
                  </Badge>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <p className="text-xs text-muted-foreground">A autorização activa a ligação da conta e o armazenamento seguro dos tokens. A sincronização de pedidos, mensagens, envios e métricas será disponibilizada após a conclusão do processador de notificações e dos testes com uma conta real.</p>
    </div>
  );
}
