import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useRecordTouch } from "@/hooks/useRecordTouch";
import { loadSendableInboxes } from "@/lib/whatsappInboxes";
import { MessageSquare, Send, RefreshCw } from "lucide-react";

interface WhatsAppSendModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactName: string;
  contactPhone: string;
  defaultMessage: string;
  /** Recebe o retorno da edge (conversation_id, message_id) para vincular ao pedido/carrinho. */
  /** De qual análise veio: o contato passa a contar em Recuperação, Lista única e no aviso do sino. */
  analysis?: string;
  contactEmail?: string | null;
  onSuccess?: (result?: { conversation_id?: string; message_id?: string; inbox_id?: string }) => void;
}

export function WhatsAppSendModal({ open, onOpenChange, contactName, contactPhone, defaultMessage, analysis, contactEmail, onSuccess }: WhatsAppSendModalProps) {
  const { user, isAdmin } = useAuth(), record = useRecordTouch();
  const [inboxes, setInboxes] = useState<any[]>([]);
  const [selectedInboxId, setSelectedInboxId] = useState<string>("");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (open) {
      setMessage(defaultMessage);
      loadInboxes();
    }
  }, [open, defaultMessage]);

  const loadInboxes = async () => {
    const data = await loadSendableInboxes(user?.id, isAdmin);
    setInboxes(data || []);
    if (data && data.length > 0) {
      const last = localStorage.getItem("wa_last_inbox");
      setSelectedInboxId((cur) => cur || (data.find((i: any) => i.id === last)?.id ?? data[0].id));
    }
  };

  const handleSend = async () => {
    if (!selectedInboxId) {
      toast.error("Selecione uma caixa de entrada.");
      return;
    }
    if (!contactPhone || contactPhone.replace(/\D/g, "").length < 10) {
      toast.error("Telefone do contato inválido. Use DDD + número.");
      return;
    }
    if (!message.trim()) {
      toast.error("Digite a mensagem.");
      return;
    }
    setSending(true);
    try {
      const phone = contactPhone.replace(/\D/g, "");
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          contact_phone: phone,
          contact_name: contactName || undefined,
          content: message,
        },
      });
      if (error || data?.error) {
        let detail = data?.error || error?.message;
        try { const b = await (error as any)?.context?.json?.(); if (b?.error) detail = b.error; } catch { /* sem corpo */ }
        throw new Error(detail);
      }
      try { localStorage.setItem("wa_last_inbox", selectedInboxId); } catch { /* ignore */ }
      toast.success("Mensagem enviada com sucesso!");
      if (analysis) void record({ name: contactName, phone: contactPhone, email: contactEmail || "" }, analysis, "whatsapp").catch(() => toast.warning("Mensagem enviada, mas o contato não entrou no registro das análises."));
      onSuccess?.({ conversation_id: data?.conversation_id, message_id: data?.message_id, inbox_id: selectedInboxId });
      onOpenChange(false);
    } catch(e: any) {
      toast.error("Erro ao enviar: " + e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md bg-card border-border">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-emerald-500" />
            WhatsApp CRM - Envio Interno
          </DialogTitle>
          <DialogDescription className="font-mono text-[11px]">
            Enviar mensagem para {contactName || "Contato"} ({contactPhone || "Sem número"})
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          {inboxes.length === 0 && (
            <p className="text-xs text-amber-500 font-semibold">Nenhuma caixa de WhatsApp conectada. Conecte uma em WhatsApp → Caixas de entrada.</p>
          )}
          <div className="space-y-1.5">
            <Label className="text-xs font-mono text-muted-foreground">Caixa de Entrada Remetente</Label>
            <Select value={selectedInboxId} onValueChange={setSelectedInboxId}>
              <SelectTrigger className="bg-secondary/50 border-border">
                <SelectValue placeholder="Selecione um número" />
              </SelectTrigger>
              <SelectContent>
                {inboxes.map(inbox => (
                  <SelectItem key={inbox.id} value={inbox.id}>
                    {inbox.name} ({inbox.instance_name})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <Label className="text-xs font-mono text-muted-foreground">Mensagem</Label>
            <Textarea 
              className="bg-secondary/50 border-border min-h-[120px] resize-none text-sm"
              value={message}
              onChange={e => setMessage(e.target.value)}
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={handleSend} disabled={sending || inboxes.length === 0} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
            {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Enviar Mensagem
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
