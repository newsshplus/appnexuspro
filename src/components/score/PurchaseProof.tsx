import { useMemo, useState } from "react";
import { proofOf, type BaseRow } from "@/lib/intelligence/creditBase";
import { brl2 } from "@/pages/intelligence/shared";

/** As notas que formam o total mostrado. */
export default function PurchaseProof({ rows, days = 365 }: { rows: BaseRow[]; days?: number }) {
  const [open, setOpen] = useState(false), list = useMemo(() => (open ? proofOf(rows, days) : []), [open, rows, days]);
  if (!rows.length) return null;
  return (
    <div className="w-full"><button type="button" className="min-h-8 font-semibold text-primary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Esconder as notas" : "Ver as notas que formam este valor"}</button>
      {open && <div className="max-h-72 divide-y overflow-y-auto rounded-md border">{list.map((p, i) => <div key={i} className="flex justify-between gap-2 p-2"><span className="min-w-0 break-words"><b>{p.date.split("-").reverse().join("/")}</b> {p.order ? `· nota ${p.order}` : "· sem número"}<span className="block text-muted-foreground">{[p.seller, p.state].filter(Boolean).join(" · ") || "sem vendedor"}</span></span><b className="shrink-0">{brl2(p.value)}</b></div>)}
        <div className="flex justify-between gap-2 bg-muted/40 p-2"><b>{list.length} {list.length === 1 ? "nota" : "notas"}</b><b>{brl2(list.reduce((a, p) => a + p.value, 0))}</b></div></div>}
    </div>);
}
