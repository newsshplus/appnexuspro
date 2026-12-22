import { notifyDataChanged } from "@/lib/data-refresh";
import { useEffect, useRef, useState } from "react";
import { Database } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { fetchFonteProduto, isMissingSql, setFonteProduto, type FonteProduto } from "@/lib/faturamentoApi";
import { importMonth, missingMonths, type MonthRange } from "@/lib/magento-history";

const LABEL: Record<FonteProduto, string> = { magento: "pedidos do Magento", notas: "planilha de notas por produto" };

/** Diz de onde vêm as vendas por produto. O administrador troca quando a planilha de notas por produto existir. */
export default function ProductSource({ onChange }: { onChange?: () => void }) {
  const { isAdmin } = useAuth();
  const [src, setSrc] = useState<FonteProduto | "sql" | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { fetchFonteProduto().then(setSrc).catch((e) => setSrc(isMissingSql(e) ? "sql" : null)); }, []);
  const [missing, setMissing] = useState<MonthRange[]>([]);
  const [progress, setProgress] = useState("");
  const stop = useRef(false);
  useEffect(() => { if (src === "magento" && isAdmin) missingMonths().then(setMissing).catch(() => setMissing([])); }, [src, isAdmin]);
  useEffect(() => () => { stop.current = true; }, []);
  if (!src) return null;
  if (src === "sql") return <p className="text-xs text-amber-600">A API ainda não enxerga a troca de fonte. Se o SQL docs/VENDAS_PRODUTO.sql já rodou, os números abaixo já vêm do Magento: falta só a API reler o banco (veja no Diagnóstico, em Admin).</p>;
  const other: FonteProduto = src === "magento" ? "notas" : "magento";
  const swap = async () => {
    setSaving(true);
    try { await setFonteProduto(other); setSrc(other); notifyDataChanged(); toast.success(`Vendas por produto agora vêm de: ${LABEL[other]}.`); onChange?.(); }
    catch (e: any) { toast.error(e?.message || "Não foi possível trocar a fonte."); }
    finally { setSaving(false); }
  };
  const importHistory = async () => {
    stop.current = false;
    let done = 0;
    try {
      for (const [i, m] of missing.entries()) {
        if (stop.current) break;
        const say = (n: number) => setProgress(`Importando ${m.label} (${i + 1} de ${missing.length})${n ? `: ${n} pedidos` : ""}`);
        say(0); done += await importMonth(m, say);
      }
      toast.success(`${done} pedidos do Magento importados.`);
    } catch (e: any) { toast.error(`Importação interrompida: ${e?.message || e}. Clique de novo para continuar de onde parou.`); }
    finally { if (done) notifyDataChanged("sync"); setProgress(""); missingMonths().then(setMissing).catch(() => undefined); onChange?.(); }
  };
  return (
    <div className="space-y-1">
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><Database className="h-3.5 w-3.5" /> Fonte: {LABEL[src]}</span>
      {isAdmin && <button type="button" onClick={swap} disabled={saving} className="underline underline-offset-2 hover:text-foreground disabled:opacity-60">{saving ? "Trocando..." : `Usar ${LABEL[other]}`}</button>}
    </p>
    {src === "magento" && isAdmin && missing.length > 0 && (
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-amber-600">
        <span aria-live="polite">{progress ? `${progress}. Deixe esta tela aberta.` : `Faltam pedidos do Magento de ${missing.length} dos últimos 12 meses (${missing[missing.length - 1].label} a ${missing[0].label}). Sem eles, a tendência e a sazonalidade ficam incompletas.`}</span>
        <button type="button" onClick={progress ? () => { stop.current = true; } : importHistory} className="underline underline-offset-2">{progress ? "Parar após este mês" : "Importar histórico"}</button>
      </p>)}
    </div>
  );
}
