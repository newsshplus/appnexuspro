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

  const handleAuth = async () => {
    if (!pin.trim()) {
      toast.error("Informe o PIN do administrador.");
      return;
    }
    
    setLoading(true);
    try {
      const { data: setting, error: settingErr } = await supabase
        .from('system_settings')
        .select('value')
        .eq('key', 'pdv_admin_pin')
        .maybeSingle();
        
      if (settingErr) throw settingErr;

      // Sem PIN configurado a liberação fica bloqueada (antes caía num PIN padrão público).
      const validPin = setting?.value;
      if (!validPin) {
        toast.error("PIN de administrador não configurado. Defina 'pdv_admin_pin' em Configurações.");
        setLoading(false);
        return;
      }

      if (pin !== validPin) {
        toast.error("PIN inválido ou incorreto.");
        setLoading(false);
        return;
      }

      const { data: user } = await supabase.auth.getUser();
      const skus = cart.map(item => item.product.product_id).join(", ");

      const { data: authRow, error: authErr } = await supabase.from('pdv_discount_authorizations').insert({
        requested_by: user.user?.id,
        authorized_by: user.user?.id,
        original_price: totalValue,
        discounted_price: totalValue,
        status: 'approved',
        sku: skus,
        authorized_at: new Date().toISOString()
      }).select('id').single();

      if (authErr) throw authErr;

      toast.success("Desconto liberado com sucesso pelo administrador!");
      setPin("");
      onSuccess(authRow?.id);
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
