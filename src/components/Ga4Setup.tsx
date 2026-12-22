import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";

/** Credenciais do GA4: o servidor testa no Google antes de guardar e nunca devolve a chave. */
export default function Ga4Setup({ onSaved }: { onSaved: () => void }) {
  const [account, setAccount] = useState(""), [email, setEmail] = useState(""), [id, setId] = useState(""), [busy, setBusy] = useState(false);
  const read = async (f?: File) => {
    setAccount(""); setEmail(""); if (!f) return;
    try { const raw = await f.text(), j = JSON.parse(raw); if (!j.client_email || !j.private_key) throw new Error(); setAccount(raw); setEmail(String(j.client_email)); } catch { toast.error("Este não é o arquivo JSON da conta de serviço."); }
  };
  const save = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("ga4-analytics", { body: { action: "save-config", account, propertyId: id.trim() } });
      if (error || !data?.saved) toast.error(error ? await edgeErrorMessage(error) : data?.error || "Não foi possível salvar.");
      else { setAccount(""); toast.success("GA4 conectado."); onSaved(); }
    } finally { setBusy(false); }
  };
  return (
    <Card className="space-y-4 p-4 text-sm sm:p-5">
      <h2 className="font-bold">Conectar o Google Analytics 4</h2>
      <ol className="list-decimal space-y-1 pl-5 text-muted-foreground">
        <li>No Google Cloud, ative a "Google Analytics Data API".</li>
        <li>Em IAM e administrador, crie uma conta de serviço e baixe a chave em JSON.</li>
        <li>No GA4, em Administrador, Gerenciamento de acesso à propriedade, adicione o e-mail dessa conta como Leitor.</li>
        <li>Copie o ID da propriedade em Administrador, Detalhes da propriedade.</li>
      </ol>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="min-w-0">Arquivo JSON da conta de serviço<Input type="file" accept=".json,application/json" onChange={(e) => void read(e.target.files?.[0])} />{email && <span className="mt-1 block break-all text-xs text-muted-foreground">Dê acesso de Leitor a {email}</span>}</label>
        <label>ID da propriedade<Input inputMode="numeric" placeholder="Só números" value={id} onChange={(e) => setId(e.target.value)} /></label>
      </div>
      <Button disabled={busy || !account || !/^\d+$/.test(id.trim())} onClick={() => void save()}>{busy && <Loader2 className="mr-1 h-4 w-4 animate-spin" />}Testar e salvar</Button>
      <p className="text-xs text-muted-foreground">A chave fica guardada no servidor, visível só para administradores.</p>
    </Card>);
}
