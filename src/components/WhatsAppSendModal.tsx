import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { MessageSquare, Send, RefreshCw } from "lucide-react";

interface WhatsAppSendModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  contactName: string;
  contactPhone: string;
  defaultMessage: string;
  onSuccess?: () => void;
}

export function WhatsAppSendModal({ open, onOpenChange, contactName, contactPhone, defaultMessage, onSuccess }: WhatsAppSendModalProps) {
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
    const { data } = await supabase.from("whatsapp_inboxes").select("id, name, instance_name").eq("status", "connected");
    if (data && data.length > 0) {
      setInboxes(data);
      if (!selectedInboxId) setSelectedInboxId(data[0].id);
    }
  };

  const handleSend = async () => {
    if (!selectedInboxId) {
      toast.error("Selecione uma caixa de entrada.");
      return;
    }
    if (!contactPhone) {
      toast.error("Telefone do contato inválido.");
      return;
    }
    setSending(true);
    try {
      const phone = contactPhone.replace(/\D/g, "");
      const { data, error } = await supabase.functions.invoke("whatsapp-send", {
        body: {
          inbox_id: selectedInboxId,
          contact_phone: phone,
          content: message,
        },
      });
      if (error) throw error;
      toast.success("Mensagem enviada com sucesso!");
      onSuccess?.();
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
          <Button onClick={handleSend} disabled={sending} className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white">
            {sending ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            Enviar Mensagem
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
