import { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Loader2, ShieldAlert } from "lucide-react";

interface PDVDiscountAuthDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  cart: any[];
  totalValue: number;
  onSuccess: (authorizationId?: string) => void;
}

export function PDVDiscountAuthDialog({ open, onOpenChange, cart, totalValue, onSuccess }: PDVDiscountAuthDialogProps) {
  const [pin, setPin] = useState("");
  const [loading, setLoading] = useState(false);

  // O PIN é validado no servidor (função validate-admin-pin). O navegador nunca lê nem compara o PIN:
  // recebe apenas um token temporário de liberação, que o servidor confere ao gerar a proposta.
  const handleAuth = async () => {
    if (!pin.trim()) {
      toast.error("Informe o PIN do administrador.");
      return;
    }

    setLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("validate-admin-pin", {
        body: {
          pin,
          skus: cart.map((item) => item.product.product_id),
          total_value: totalValue,
        },
      });

      if (error || !data?.ok) {
        let detail: string | undefined = data?.error;
        if (!detail && error) {
          try { detail = (await (error as any).context?.json?.())?.error; } catch { /* corpo ilegível */ }
        }
        toast.error(detail || error?.message || "PIN inválido.");
        return;
      }

      toast.success("Desconto liberado pelo administrador!");
      setPin("");
      onSuccess(data.token);
      onOpenChange(false);
    } catch (e: any) {
      toast.error("Erro na liberação: " + e.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-amber-500">
            <ShieldAlert className="w-5 h-5" />
            Liberação de Desconto
          </DialogTitle>
          <DialogDescription>
            O desconto ultrapassa o teto permitido ou a margem mínima. Solicite a senha de um administrador para prosseguir.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4 py-4">
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">PIN do Administrador</label>
            <Input 
              type="password" 
              placeholder="••••" 
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAuth()}
              className="font-mono text-center tracking-[1em] text-lg h-12"
            />
          </div>
          <p className="text-[10px] text-muted-foreground text-center">
            Esta ação será registrada no log de auditoria do sistema.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={loading}>
            Cancelar
          </Button>
          <Button onClick={handleAuth} disabled={loading} className="gap-2 bg-amber-600 hover:bg-amber-700 text-white">
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            Autorizar Desconto
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
