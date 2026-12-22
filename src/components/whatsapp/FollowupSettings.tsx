import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toast } from "sonner";

type Step = { delay_hours: number; message: string };
const DEFAULT_STEPS: Step[] = [
  { delay_hours: 3, message: "Olá {nome}! Ficou alguma dúvida? Estou por aqui para ajudar." },
  { delay_hours: 24, message: "Olá {nome}! Passando para saber se ainda posso ajudar com a sua compra." },
  { delay_hours: 72, message: "Olá {nome}, ainda tem interesse? Posso preparar uma condição especial para você." },
  { delay_hours: 168, message: "Olá {nome}, vou encerrar seu atendimento por aqui. Se precisar, é só chamar!" },
];

/** Cadência de follow-up por caixa: reenvia a quem parou de responder. Começa desligado. */
export default function FollowupSettings({ inboxId }: { inboxId: string }) {
  const [enabled, setEnabled] = useState(false);
  const [steps, setSteps] = useState<Step[]>(DEFAULT_STEPS);
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(18);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (supabase as any).from("whatsapp_followup_rules").select("*").eq("inbox_id", inboxId).maybeSingle()
      .then(({ data }: any) => {
        if (!data) return;
        setEnabled(!!data.enabled);
        if (Array.isArray(data.steps) && data.steps.length) setSteps(data.steps);
        setStartHour(data.start_hour ?? 9);
        setEndHour(data.end_hour ?? 18);
      });
  }, [inboxId]);

  const save = async (nextEnabled = enabled) => {
    setSaving(true);
    const clean = steps.filter((s) => s.message.trim()).map((s) => ({ delay_hours: Math.max(1, Number(s.delay_hours) || 24), message: s.message.trim() }));
    const { error } = await (supabase as any).from("whatsapp_followup_rules").upsert({
      inbox_id: inboxId, enabled: nextEnabled, steps: clean, start_hour: startHour, end_hour: Math.max(endHour, startHour + 1), updated_at: new Date().toISOString(),
    });
    setSaving(false);
    if (error) { toast.error(`Não foi possível salvar: ${error.message}. Rode docs/FOLLOWUP_WHATSAPP.sql no banco.`); return; }
    setEnabled(nextEnabled);
    toast.success(nextEnabled ? "Follow-up ativado" : "Follow-up salvo");
  };

  return (
    <div className="rounded border bg-secondary/50 p-2 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-foreground">Follow-up automático</span>
        <Badge variant={enabled ? "default" : "secondary"}>{enabled ? "Ativo" : "Desligado"}</Badge>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant={enabled ? "destructive" : "outline"} className="flex-1 h-7 text-[10px]" disabled={saving} onClick={() => save(!enabled)}>
          {enabled ? "Desativar" : "Ativar"}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="h-7 text-[10px]" onClick={() => setOpen((v) => !v)}>{open ? "Fechar" : "Configurar"}</Button>
      </div>
      {open && (
        <div className="space-y-2">
          {steps.map((s, i) => (
            <div key={i} className="space-y-1 rounded border bg-background p-2">
              <div className="flex items-center gap-1 text-[10px]">
                <span>Etapa {i + 1}: após</span>
                <Input type="number" min={1} value={s.delay_hours} onChange={(e) => setSteps((p) => p.map((x, j) => (j === i ? { ...x, delay_hours: Number(e.target.value) } : x)))} className="h-6 w-16 text-[10px] px-1" />
                <span>h sem resposta</span>
                {steps.length > 1 && <Button type="button" size="sm" variant="ghost" className="h-6 ml-auto text-[10px]" onClick={() => setSteps((p) => p.filter((_, j) => j !== i))}>Remover</Button>}
              </div>
              <textarea value={s.message} onChange={(e) => setSteps((p) => p.map((x, j) => (j === i ? { ...x, message: e.target.value } : x)))} rows={2} className="w-full rounded border bg-background p-1 text-[11px]" />
            </div>
          ))}
          <Button type="button" size="sm" variant="outline" className="h-7 text-[10px]" onClick={() => setSteps((p) => [...p, { delay_hours: 72, message: "" }])}>+ Etapa</Button>
          <div className="flex items-center gap-1 text-[10px]">
            <span>Enviar entre</span>
            <Input type="number" min={0} max={23} value={startHour} onChange={(e) => setStartHour(Number(e.target.value))} className="h-6 w-12 text-[10px] px-1" />
            <span>h e</span>
            <Input type="number" min={1} max={24} value={endHour} onChange={(e) => setEndHour(Number(e.target.value))} className="h-6 w-12 text-[10px] px-1" />
            <span>h (Brasília)</span>
          </div>
          <Button type="button" size="sm" className="w-full h-7 text-[10px]" disabled={saving} onClick={() => save()}>Salvar cadência</Button>
          <p className="text-[9px] text-muted-foreground">Só reativa clientes que já conversaram e pararam de responder; para sozinho quando o cliente responde. O carrinho aberto (com o link do pedido) ou o último produto mostrado entra sozinho no fim da mensagem; quem já pagou não recebe. Se preferir escolher o lugar, use {"{nome}"}, {"{carrinho}"}, {"{produto}"} e {"{link}"}. Uma primeira etapa de até 20 h continua no número oficial; depois de 24 h sem resposta do cliente, segue pelo número direto, se configurado.</p>
        </div>
      )}
    </div>
  );
}
