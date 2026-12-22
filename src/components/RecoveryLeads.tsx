import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Copy, Mail, Phone } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { brl } from "@/pages/intelligence/shared";
import { emailFor, mailto, type Contact, type Lead, type Source } from "../../supabase/functions/_shared/recovery";

export const SOURCE_LABEL: Record<Source, string> = { carrinho: "Carrinho parado", nao_pago: "Pedido sem pagamento", orcamento: "Orçamento parado", ritmo: "Hora de recomprar", segunda: "Segunda compra" };
const chance = (p: number) => (p < 0.01 ? "menos de 1%" : `${Math.round(p * 100)}%`);

/** Por que este cliente está na lista, com o número que sustenta a chance. */
function reason(l: Lead): string {
  const days = `${l.since} dia${l.since === 1 ? "" : "s"}`;
  if (l.source === "ritmo") return `Compra a cada ${Math.round(l.rhythm || 0)} dias em média e está há ${days} sem comprar.`;
  if (l.source === "segunda") return `Comprou uma vez, há ${days}, e ainda não voltou.`;
  return `${l.source === "nao_pago" ? `Pedido ${l.what}` : l.what || (l.source === "carrinho" ? "Carrinho" : "Orçamento")}, ${l.since === 0 ? "de hoje" : `há ${days}`}.${l.orders ? ` Já comprou ${l.orders} vez${l.orders > 1 ? "es" : ""}.` : " Ainda não é cliente."}`;
}

/** Clientes para recuperar: e-mail que o vendedor revisa e envia do próprio e-mail, ligação ou sem interesse. Nada sai sozinho. */
export default function RecoveryLeads({ leads, register, showSeller }: { leads: Lead[]; register: (l: Lead, how: Contact["how"]) => Promise<void>; showSeller?: boolean }) {
  const navigate = useNavigate();
  const { user, sellerAssignment } = useAuth();
  const [target, setTarget] = useState<Lead | null>(null);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);

  const open = (l: Lead) => { const m = emailFor(l, sellerAssignment?.seller_name || (user?.user_metadata as any)?.full_name || ""); setSubject(m.subject); setBody(m.body); setTarget(l); };
  const save = async (l: Lead, how: Contact["how"], ok: string) => {
    setBusy(true);
    try { await register(l, how); toast.success(ok); return true; } catch { toast.error("Não foi possível registrar o contato. O cliente continua na lista."); return false; } finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(`${subject}\n\n${body}`); toast.success("Texto copiado."); } catch { toast.error("Não foi possível copiar."); } };

  return (
    <div className="space-y-2">
      {leads.map((l) => (
        <Card key={l.key} className="p-3 text-xs flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1">
            <p className="text-sm font-bold break-words">{l.name || "Cliente"} · {brl(l.value)} <Badge variant="secondary" className="text-[10px]">{SOURCE_LABEL[l.source]}</Badge></p>
            <p className="text-muted-foreground break-words">{reason(l)}{showSeller && ` Vendedor: ${l.seller || "sem vendedor"}.`}</p>
            <p className="text-muted-foreground">{l.base > 0 ? <>Chance de comprar em 30 dias: <b className="text-foreground">{chance(l.p)}</b>, com base em {l.base.toLocaleString("pt-BR")} casos parecidos.</> : "Ainda sem histórico suficiente para calcular a chance."}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {l.email && <Button size="sm" className="h-8 gap-1 text-xs" disabled={busy} onClick={() => open(l)}><Mail className="h-3.5 w-3.5" /> E-mail</Button>}
            {l.phone && <Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy} onClick={async () => { if (await save(l, "ligacao", "Ligação registrada.")) navigate(`/vendas?tab=chamadas&ligar=${encodeURIComponent(l.phone)}`); }}><Phone className="h-3.5 w-3.5" /> Ligar</Button>}
            <Button size="sm" variant="ghost" className="h-8 text-xs" disabled={busy} onClick={() => void save(l, "sem_interesse", "Fora da lista por 90 dias.")}>Sem interesse</Button>
          </div>
        </Card>
      ))}
      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto">
          <DialogHeader><DialogTitle>E-mail para {target?.name || "o cliente"}</DialogTitle><DialogDescription className="break-words">Revise o texto. Ele abre no seu programa de e-mail para {target?.email} e só sai quando você enviar.</DialogDescription></DialogHeader>
          <div className="space-y-3">
            <div><Label htmlFor="rec-subject">Assunto</Label><Input id="rec-subject" value={subject} onChange={(e) => setSubject(e.target.value)} /></div>
            <div><Label htmlFor="rec-body">Mensagem</Label><Textarea id="rec-body" rows={11} value={body} onChange={(e) => setBody(e.target.value)} /></div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={async () => { if (!target) return; window.location.href = mailto(target.email, { subject, body }); if (await save(target, "email", "Contato registrado. Envie o e-mail no seu programa.")) setTarget(null); }}><Mail className="mr-1 h-4 w-4" /> Abrir no meu e-mail</Button>
              <Button variant="outline" onClick={() => void copy()}><Copy className="mr-1 h-4 w-4" /> Copiar texto</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
