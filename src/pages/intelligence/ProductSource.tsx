import { useEffect, useState } from "react";
import { Database } from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { fetchFonteProduto, isMissingSql, setFonteProduto, type FonteProduto } from "@/lib/faturamentoApi";

const LABEL: Record<FonteProduto, string> = { magento: "pedidos do Magento", notas: "planilha de notas por produto" };

/** Diz de onde vêm as vendas por produto. O administrador troca quando a planilha de notas por produto existir. */
export default function ProductSource({ onChange }: { onChange?: () => void }) {
  const { isAdmin } = useAuth();
  const [src, setSrc] = useState<FonteProduto | "sql" | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => { fetchFonteProduto().then(setSrc).catch((e) => setSrc(isMissingSql(e) ? "sql" : null)); }, []);
  if (!src) return null;
  if (src === "sql") return <p className="text-xs text-amber-600">Ainda lendo as notas, que não trazem produto. Rode docs/VENDAS_PRODUTO.sql para usar o Magento.</p>;
  const other: FonteProduto = src === "magento" ? "notas" : "magento";
  const swap = async () => {
    setSaving(true);
    try { await setFonteProduto(other); setSrc(other); toast.success(`Vendas por produto agora vêm de: ${LABEL[other]}.`); onChange?.(); }
    catch (e: any) { toast.error(e?.message || "Não foi possível trocar a fonte."); }
    finally { setSaving(false); }
  };
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><Database className="h-3.5 w-3.5" /> Fonte: {LABEL[src]}</span>
      {isAdmin && <button type="button" onClick={swap} disabled={saving} className="underline underline-offset-2 hover:text-foreground disabled:opacity-60">{saving ? "Trocando..." : `Usar ${LABEL[other]}`}</button>}
    </p>
  );
}
