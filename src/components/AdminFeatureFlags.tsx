import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface FeatureFlagsProps {
  flags: Record<string, boolean>;
  setFlags: (flags: Record<string, boolean>) => void;
}

export default function AdminFeatureFlags({ flags, setFlags }: FeatureFlagsProps) {
  const handleSave = async () => {
    try {
      const entries = Object.entries(flags);
      for (const [key, value] of entries) {
        await (supabase as any)
          .from("system_settings")
          .upsert(
            { key, value: String(value), updated_at: new Date().toISOString() },
            { onConflict: "key" }
          );
      }
      toast.success("Feature flags atualizados com sucesso");
    } catch (e) {
      toast.error("Erro ao atualizar feature flags");
    }
  };

  const Toggle = ({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) => (
    <button onClick={() => onChange(!checked)}
      className={`relative w-10 h-5 rounded-full transition-colors ${checked ? "bg-primary" : "bg-secondary border border-border"}`}>
      <div className={`absolute top-0.5 w-4 h-4 rounded-full bg-foreground transition-transform ${checked ? "translate-x-5" : "translate-x-0.5"}`} />
    </button>
  );

  return (
    <div className="space-y-4 max-w-lg">
      {[
        { key: "enable_ai_insights", label: "AI Insights", desc: "Habilita o painel avançado de IA, KPIs e recomendações automáticas" },
        { key: "enable_whatsapp_integration", label: "WhatsApp Integration", desc: "Ativa canais de mensagens, notificações e automação via WhatsApp" },
        { key: "enable_audit_tools", label: "Audit Tools", desc: "Habilita ferramentas de auditoria e logs de performance" },
      ].map((item) => (
        <div key={item.key} className="flex items-center justify-between p-4 rounded-lg bg-secondary/50 border border-border">
          <div>
            <p className="text-sm font-bold text-foreground">{item.label}</p>
            <p className="text-[10px] text-muted-foreground">{item.desc}</p>
          </div>
          <Toggle
            checked={!!flags[item.key]}
            onChange={(v) => setFlags({ ...flags, [item.key]: v })}
          />
        </div>
      ))}
      <Button onClick={handleSave} size="sm" className="mt-4">
        Salvar alterações
      </Button>
    </div>
  );
}
