import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AlertTriangle, CheckCircle2 } from "lucide-react";

type Row = { inbox_id: string; enviadas: number; entregues: number; lidas: number; falhas: number; recebidas: number; ultima_recebida: string | null };

/** Saúde de entrega das últimas 24h de uma caixa; alerta quando as falhas passam de 30%. */
export default function InboxHealth({ inboxId, status }: { inboxId: string; status?: string | null }) {
  const [row, setRow] = useState<Row | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    (supabase as any).rpc("whatsapp_delivery_health", { _hours: 24 }).then(({ data, error }: any) => {
      if (error) { setMissing(true); return; }
      setRow((data as Row[] | null)?.find((r) => r.inbox_id === inboxId) ?? null);
    });
  }, [inboxId]);

  if (missing) return null; // SQL ainda não aplicado ou sem permissão
  const enviadas = Number(row?.enviadas ?? 0);
  const falhas = Number(row?.falhas ?? 0);
  const taxa = enviadas ? falhas / enviadas : 0;
  const alerta = (status && status !== "connected") || (enviadas >= 5 && taxa > 0.3);
  const pct = (n: number) => (enviadas ? Math.round((n / enviadas) * 100) : 0);

  return (
    <div className={`rounded border p-2 text-[10px] space-y-1 ${alerta ? "border-destructive/50 bg-destructive/5" : "bg-secondary/50"}`}>
      <div className="flex items-center gap-1 font-semibold text-foreground">
        {alerta ? <AlertTriangle className="w-3 h-3 text-destructive" /> : <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
        Entrega nas últimas 24h
      </div>
      {enviadas === 0 && !row?.recebidas ? (
        <p className="text-muted-foreground">Sem movimento no período.</p>
      ) : (
        <p className="text-muted-foreground">
          {enviadas} enviadas · {pct(Number(row?.entregues ?? 0))}% entregues · {pct(Number(row?.lidas ?? 0))}% lidas · <b className={falhas ? "text-destructive" : ""}>{falhas} falhas</b> · {Number(row?.recebidas ?? 0)} recebidas
        </p>
      )}
      {status && status !== "connected" && <p className="text-destructive font-medium">Caixa desconectada: reconecte o QR Code.</p>}
      {enviadas >= 5 && taxa > 0.3 && <p className="text-destructive font-medium">Muitas falhas de envio ({Math.round(taxa * 100)}%): verifique o provedor.</p>}
    </div>
  );
}
