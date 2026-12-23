import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { toast } from "sonner";

const EXCEPTION_CODES = ["abaixo_do_piso", "sem_entrada", "prazo_acima_da_faixa", "acima_do_limite_bureau", "entrada_baixa", "sem_limite_disponivel"];

const brl = (n: number) => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const TONE: Record<string, string> = {
  "APROVADO": "border-emerald-500/30 bg-emerald-500/10 text-emerald-600",
  "APROVADO COM RESSALVAS": "border-yellow-500/30 bg-yellow-500/10 text-yellow-700",
  "EM ATENÇÃO": "border-orange-500/30 bg-orange-500/10 text-orange-700",
  "REPROVADO": "border-red-500/30 bg-red-500/10 text-red-600",
};

type Finding = { code: string; text: string };

/** Resumo do motor de regras (determinístico) exibido acima do parecer da IA. */
export default function CreditPolicyPanel({ policy, documentNumber, suggested }: { policy: any; documentNumber?: string; suggested?: number | null }) {
  const { isAdmin, user } = useAuth();
  const [reason, setReason] = useState("");
  const [done, setDone] = useState<string[]>([]);
  if (!policy) return null;
  const authorize = async (code: string) => {
    if (!user || !documentNumber || reason.trim().length < 5) { toast.error("Informe o motivo da exceção (mínimo 5 caracteres)."); return; }
    const { error } = await (supabase as any).from("credit_policy_exceptions").insert({ document_number: documentNumber.replace(/\D/g, ""), rule_code: code, reason: reason.trim(), authorized_by: user.id, authorized_by_email: user.email });
    if (error) { toast.error(`Não foi possível registrar: ${error.message}`); return; }
    setDone((d) => [...d, code]);
    toast.success("Exceção registrada por 30 dias. Rode a análise novamente para aplicá-la.");
  };
  const violations: Finding[] = policy.violations || [];
  const alerts: Finding[] = policy.alerts || [];
  const cells: [string, string][] = [
    ["Classe de risco", String(policy.riskClass || "—")],
    ["Score usado", policy.scoreUsed?.value != null ? `${policy.scoreUsed.value} (${policy.scoreUsed.source})` : "n/d"],
    ["Score Serasa (documento)", policy.bureauScore != null ? String(policy.bureauScore) : "não identificado"],
    ["Score do sistema", policy.systemScore != null ? String(policy.systemScore) : "—"],
    ["Limite do bureau", policy.bureauLimit ? brl(policy.bureauLimit) : "não identificado"],
    ...(suggested != null ? [["Limite sugerido", suggested > 0 ? brl(suggested) : "sem limite agora"] as [string, string]] : []),
    ["Valor solicitado", brl(policy.amount)],
    ["Entrada", brl(policy.entryValue)],
    ["Valor a prazo", `${brl(policy.financedValue)} em ${policy.installments}x de ${brl(policy.installmentValue)}`],
  ];
  return (
    <section className="mb-4 rounded-lg border border-border bg-muted/30 p-3 text-sm">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold">Motor de regras da política</h3>
        <span className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${TONE[policy.maxDecision] || ""}`}>
          Teto da decisão: {policy.maxDecision}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
        {cells.map(([k, v]) => (
          <div key={k}><dt className="text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>
        ))}
      </dl>
      {violations.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold text-red-600">Regras violadas</div>
          <ul className="list-disc pl-5 text-xs">{violations.map((v) => <li key={v.code}>{v.text}{isAdmin && EXCEPTION_CODES.includes(v.code) && !done.includes(v.code) && <button type="button" onClick={() => authorize(v.code)} className="ml-2 underline text-primary">Autorizar exceção</button>}</li>)}</ul>
        </div>
      )}
      {alerts.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold text-orange-600">Alertas e divergências</div>
          <ul className="list-disc pl-5 text-xs">{alerts.map((a) => <li key={a.code}>{a.text}{isAdmin && EXCEPTION_CODES.includes(a.code) && !done.includes(a.code) && <button type="button" onClick={() => authorize(a.code)} className="ml-2 underline text-primary">Autorizar exceção</button>}</li>)}</ul>
        </div>
      )}
      {isAdmin && (
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Motivo da exceção (obrigatório para autorizar)"
          className="mt-3 h-8 w-full rounded-md border border-border bg-background px-2 text-xs" />
      )}
      {policy.counterProposal && (
        <p className="mt-3 text-xs"><span className="font-semibold">Contraproposta permitida: </span>{policy.counterProposal}</p>
      )}
      {Array.isArray(policy.pendingDocuments) && policy.pendingDocuments.length > 0 && (
        <div className="mt-3">
          <div className="text-xs font-semibold">Documentos a solicitar (anexe e rode a análise novamente)</div>
          <ul className="list-disc pl-5 text-xs">{policy.pendingDocuments.map((d: string) => <li key={d}>{d}</li>)}</ul>
        </div>
      )}
      {policy.scenarios && (
        <div className="mt-3 grid gap-2 text-xs sm:grid-cols-3">
          <div><div className="font-semibold">Melhor cenário</div>{policy.scenarios.best}</div>
          <div><div className="font-semibold">Cenário base</div>{policy.scenarios.base}</div>
          <div><div className="font-semibold">Pior cenário</div>{policy.scenarios.worst}</div>
        </div>
      )}
      <p className="mt-2 text-[10px] text-muted-foreground">Política {policy.version}. A IA não pode decidir acima deste teto.</p>
    </section>
  );
}
