import { useCallback, useEffect, useState } from "react";
import { ArrowRightLeft, LockKeyhole, Phone, RefreshCw, Server, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { isSipProviderReady } from "@/lib/telephony-provider-gate";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Provider = {
  provider_key: string;
  display_name: string;
  integration_status: string;
  supports_sip_wss: boolean;
  supports_ephemeral_credentials: boolean;
  is_enabled: boolean;
};

export default function TelephonyPage() {
  const { isAdmin } = useAuth();
  const [providers, setProviders] = useState<Provider[]>([]);
  const [accountCount, setAccountCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const db = supabase as any;
      const [providerResult, accountResult] = await Promise.all([
        db.from("nexuspro_telephony_providers")
          .select("provider_key, display_name, integration_status, supports_sip_wss, supports_ephemeral_credentials, is_enabled")
          .order("display_name"),
        db.from("nexuspro_telephony_sip_accounts")
          .select("id", { count: "exact", head: true }),
      ]);
      if (providerResult.error) throw providerResult.error;
      if (accountResult.error) throw accountResult.error;
      setProviders((providerResult.data ?? []) as Provider[]);
      setAccountCount(accountResult.count ?? 0);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Não foi possível carregar a configuração de telefonia.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => { void load(); }, [load]);

  if (!isAdmin) {
    return (
      <div className="p-6">
        <Card className="max-w-xl">
          <CardHeader>
            <CardTitle>Acesso reservado</CardTitle>
            <CardDescription>A configuração da telefonia está disponível apenas para administradores.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Phone className="h-5 w-5 text-primary" />
            <h1 className="text-2xl font-semibold">Telefonia SIP</h1>
            <Badge variant="secondary">Preparação</Badge>
          </div>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Base preparada para integrar o fornecedor escolhido, sem activar chamadas nem expor credenciais.
          </p>
        </div>
        <Button variant="outline" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`mr-2 h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Actualizar
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardContent className="flex items-center gap-3 p-5">
            <div className="rounded-lg bg-primary/10 p-2"><Server className="h-5 w-5 text-primary" /></div>
            <div><p className="text-sm text-muted-foreground">Fornecedores catalogados</p><p className="text-2xl font-semibold">{providers.length}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-5">
            <div className="rounded-lg bg-primary/10 p-2"><Phone className="h-5 w-5 text-primary" /></div>
            <div><p className="text-sm text-muted-foreground">Contas SIP criadas</p><p className="text-2xl font-semibold">{accountCount}</p></div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center gap-3 p-5">
            <div className="rounded-lg bg-primary/10 p-2"><ShieldCheck className="h-5 w-5 text-primary" /></div>
            <div><p className="text-sm text-muted-foreground">Fornecedores activos</p><p className="text-2xl font-semibold">{providers.filter(isSipProviderReady).length}</p></div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><LockKeyhole className="h-5 w-5" /> Segurança e regras</CardTitle>
          <CardDescription>As chamadas permanecem desligadas até existir um fornecedor tecnicamente validado.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="rounded-lg border p-3 text-sm">Até duas contas SIP por vendedor, com limite verificado na base de dados.</div>
          <div className="rounded-lg border p-3 text-sm">Credenciais cifradas no servidor. A tabela de segredos não permite leitura pelo browser.</div>
          <div className="rounded-lg border p-3 text-sm">Transferências apenas para ramais activos e autorizados.</div>
          <div className="rounded-lg border p-3 text-sm">Chamadas exclusivamente humanas. A IA não atende nem fala com clientes.</div>
          <div className="rounded-lg border p-3 text-sm">Gravações e resumos privados ficam reservados para a etapa 6.</div>
          <div className="rounded-lg border p-3 text-sm">O fornecedor só pode ser activado após validar SIP sobre WSS e credenciais temporárias.</div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Catálogo de fornecedores</CardTitle>
          <CardDescription>Nenhuma ligação está activa. A compatibilidade de cada fornecedor ainda precisa de validação técnica.</CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">A carregar fornecedores...</p>
          ) : providers.length === 0 ? (
            <p className="text-sm text-muted-foreground">O catálogo ainda não foi instalado.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {providers.map(provider => {
                const ready = isSipProviderReady(provider);
                return (
                  <div key={provider.provider_key} className="rounded-lg border p-4">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium">{provider.display_name}</p>
                      <Badge variant={ready ? "default" : "outline"}>{ready ? "Validado" : "Por validar"}</Badge>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">
                      {provider.integration_status === "catalogued" ? "Catalogado, sem configuração ou activação." : provider.integration_status}
                    </p>
                    <div className="mt-3 space-y-1 text-xs text-muted-foreground">
                      <p>SIP WSS: {provider.supports_sip_wss ? "Validado" : "Por validar"}</p>
                      <p>Credenciais temporárias: {provider.supports_ephemeral_credentials ? "Validado" : "Por validar"}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="flex items-start gap-2 rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
        <ArrowRightLeft className="mt-0.5 h-4 w-4 shrink-0" />
        <p>O módulo está preparado para receber o fornecedor e os dados SIP escolhidos. Até essa validação, não existe registo SIP, chamada, transferência ou publicação de credenciais.</p>
      </div>
    </div>
  );
}
