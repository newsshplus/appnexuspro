import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeError";

export interface CnpjaStatus { configured: boolean; admin: boolean; credits: number | null }
export const runEdge = async <T,>(fn: string, body: object): Promise<T> => { const { data, error } = await supabase.functions.invoke(fn, { body }); if (error) throw new Error(await edgeErrorMessage(error)); if (data?.error) throw new Error(data.error); return data as T; };
export const useCnpjaStatus = () => useQuery({ queryKey: ["new-companies-status"], staleTime: 5 * 60_000, retry: false, queryFn: () => runEdge<CnpjaStatus>("new-companies", { action: "status" }) });

export function CnpjaKeyForm({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState(""), [busy, setBusy] = useState(false);
  const save = async () => { setBusy(true); try { const r = await runEdge<{ credits: number | null }>("new-companies", { action: "save-key", key }); setKey(""); toast.success(`Chave aceita.${r.credits !== null ? ` Saldo: ${r.credits} créditos.` : ""}`); onSaved(); } catch (e: any) { toast.error(e.message); } finally { setBusy(false); } };
  return <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); void save(); }}><p>Crie a conta em <a className="font-semibold text-primary underline" href="https://cnpja.com" target="_blank" rel="noreferrer">cnpja.com</a>, copie a chave de API e cole aqui. Ela é testada antes de salvar e não aparece mais na tela.</p>
    <div className="flex gap-2"><Input type="password" autoComplete="off" aria-label="Chave da CNPJá" className="h-9" placeholder="Chave de API" value={key} onChange={(e) => setKey(e.target.value)} /><Button size="sm" className="h-9" disabled={busy || key.trim().length < 20}>{busy ? "Testando..." : "Testar e salvar"}</Button></div></form>;
}

/** Mesma chave da aba Empresas recém-abertas, em Configurações, onde se procura uma credencial. */
export default function CnpjaSetup() {
  const s = useCnpjaStatus();
  return (
    <Card className="space-y-3 p-4 text-sm sm:p-5"><h2 className="font-bold">Chave da CNPJá</h2><p className="text-muted-foreground">Usada para achar empresas recém-abertas e, quando a consulta gratuita de CNPJ falha, para completar o cadastro no CRM.</p>
      {s.isLoading ? <p>Verificando...</p> : s.error ? <p className="text-rose-600">{(s.error as Error).message} <button type="button" className="underline" onClick={() => void s.refetch()}>Tentar de novo</button></p> : <>
        <p className="font-semibold">{s.data?.configured ? `Chave cadastrada.${s.data.credits !== null ? ` Saldo: ${s.data.credits.toLocaleString("pt-BR")} créditos.` : ""}` : "Nenhuma chave cadastrada."}</p>
        {s.data?.admin ? <CnpjaKeyForm onSaved={() => void s.refetch()} /> : <p>Só o administrador cadastra a chave.</p>}
        <a className="inline-block font-semibold text-primary underline" href="/vendas?tab=inteligencia&painel=empresas-novas">Abrir Empresas recém-abertas</a></>}
    </Card>);
}
