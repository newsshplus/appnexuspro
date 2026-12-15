import { useState } from "react";
import { Loader2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";

/** Importa o CNPJ digitado como cliente do CRM (dados da Receita Federal), na carteira de quem clicou. */
export default function ImportCrmClientButton({ cnpj }: { cnpj: string }) {
  const [busy, setBusy] = useState(false);
  const digits = cnpj.replace(/\D/g, "");
  const run = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("crm-cnpj-import", { body: { cnpj: digits } });
      if (error) throw new Error(await edgeErrorMessage(error));
      if (data?.error) throw new Error(data.error);
      if (data?.already_exists) toast.info(data.message || "Este CNPJ já está no CRM.");
      else toast.success(`Cliente importado para o CRM: ${data?.contact?.full_name ?? ""}. Abra o CRM para ver a ficha.`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível importar o cliente.");
    } finally { setBusy(false); }
  };
  return (
    <Button type="button" variant="outline" onClick={run} disabled={busy || digits.length !== 14}
      title="Importa a empresa para o CRM com os dados da Receita Federal">
      {busy ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <UserPlus className="w-4 h-4 mr-1" />}
      Importar para o CRM
    </Button>
  );
}
