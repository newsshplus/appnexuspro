import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MonitorPlay, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { tvNumbers, type TvSale } from "@/lib/intelligence/fieldTools";
import { brl, fetchAll } from "@/pages/intelligence/shared";
import { syncSalesSheet } from "@/services/salesSheetSync";

const local = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** Painel para a TV da sala: vendas do dia e do mês, sem nome de cliente, meta ou comissão. */
export default function TvPanel() {
  const [open, setOpen] = useState(false);
  return <><Button size="sm" variant="outline" className="mb-3 gap-1" onClick={() => setOpen(true)}><MonitorPlay className="h-4 w-4" /> Painel de TV</Button>{open && <Screen onClose={() => setOpen(false)} />}</>;
}
function Screen({ onClose }: { onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null), [clock, setClock] = useState(new Date()), [sheet, setSheet] = useState("");
  const q = useQuery({ queryKey: ["tv-sales"], refetchInterval: 2 * 60_000, refetchIntervalInBackground: true, retry: 1, queryFn: () => fetchAll<TvSale>((a, b) => (supabase as any).from("sales_orders").select("id,numero_pedido,data_pedido,vendedora,status,status_class,is_faturavel,valor_faturavel,valor_sem_frete,categoria,cidade,estado,empresa").gte("data_pedido", local(-45)).order("data_pedido", { ascending: false }).order("id").range(a, b)) });
  const { refetch } = q;
  useEffect(() => { const t = setInterval(() => setClock(new Date()), 20_000); return () => clearInterval(t); }, []);
  useEffect(() => { void box.current?.requestFullscreen?.().catch(() => undefined); const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", esc); return () => { window.removeEventListener("keydown", esc); if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined); }; }, [onClose]);
  // A venda chega pela planilha: relê a cada 30 minutos, para a TV não depender de alguém tocar em Atualizar.
  useEffect(() => { let alive = true; const run = async () => { try { const r = await syncSalesSheet(); if (alive) { setSheet(r.ok ? "" : r.message); void refetch(); } } catch (e: any) { if (alive) setSheet(`planilha não atualizou: ${e?.message || "falha"}`); } }; const t = setInterval(() => void run(), 30 * 60_000); return () => { alive = false; clearInterval(t); }; }, [refetch]);
  const day = local(), n = useMemo(() => tvNumbers(q.data || [], day), [q.data, day]), top = Math.max(1, ...n.rank.map((r) => r.month)), at = q.dataUpdatedAt ? new Date(q.dataUpdatedAt).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "";
  return (
    <div ref={box} role="dialog" aria-label="Painel de TV" className="fixed inset-0 z-[100] overflow-y-auto bg-background p-4 text-foreground sm:p-8">
      <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-black sm:text-4xl">Vendas de hoje</h2><div className="flex items-center gap-3"><span className="text-xl font-bold tabular-nums sm:text-4xl">{clock.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span><Button size="icon" variant="ghost" aria-label="Fechar painel" onClick={onClose}><X /></Button></div></div>
      {q.error && !q.data ? <p className="mt-6 text-lg">Não consegui ler as vendas agora. Tento de novo em 2 minutos.</p> : q.isLoading ? <p className="mt-6 text-lg">Carregando...</p> : <>
        <div className="mt-4 grid gap-3 sm:mt-8 sm:grid-cols-3">{[["Hoje", brl(n.today), `${n.orders} ${n.orders === 1 ? "nota" : "notas"}${n.usual ? ` · dia comum: ${brl(n.usual)}` : ""}`], ["No mês", brl(n.month), `${n.monthOrders} notas`], ["Melhor dia do mês", n.best ? brl(n.best.value) : "-", n.best ? (n.best.day === day ? "é hoje!" : n.best.day.split("-").reverse().slice(0, 2).join("/")) : "sem vendas ainda"]].map(([k, v, s]) => <div key={k} className="rounded-2xl border bg-card p-4 sm:p-6"><p className="text-sm text-muted-foreground sm:text-xl">{k}</p><b className="block text-3xl sm:text-5xl">{v}</b><p className="text-sm sm:text-lg">{s}</p></div>)}</div>
        <div className="mt-4 grid gap-4 sm:mt-8 lg:grid-cols-2">
          <div className="rounded-2xl border bg-card p-4 sm:p-6"><h3 className="mb-3 text-lg font-bold sm:text-2xl">Vendedores</h3>{n.rank.slice(0, 8).map((r, i) => <div key={r.name} className="mb-3"><div className="flex justify-between gap-3 text-base sm:text-2xl"><span className="min-w-0 truncate">{i + 1}. {r.name}</span><b className="shrink-0">{r.today ? brl(r.today) : "-"}</b></div><div className="flex items-center gap-2 text-sm text-muted-foreground"><span className="h-2 flex-1 rounded bg-muted"><span className="block h-2 rounded bg-primary" style={{ width: `${Math.max(2, (r.month / top) * 100)}%` }} /></span>{brl(r.month)} no mês</div></div>)}{!n.rank.length && <p>Sem vendas no mês.</p>}</div>
          <div className="rounded-2xl border bg-card p-4 sm:p-6"><h3 className="mb-3 text-lg font-bold sm:text-2xl">Maiores vendas de hoje</h3>{n.last.slice(0, 8).map((s) => <p key={s.id} className="mb-2 flex justify-between gap-3 text-base sm:text-2xl"><span className="min-w-0 truncate">{s.seller}{s.place && <span className="text-muted-foreground"> · {s.place}</span>}</span><b className="shrink-0">{brl(s.value)}</b></p>)}{!n.last.length && <p className="text-lg">A primeira venda do dia aparece aqui.</p>}</div></div></>}
      <p className="mt-4 text-sm text-muted-foreground">Atualizado às {at}. {q.error ? "A última leitura falhou; mostro a anterior. " : ""}{sheet && `Atenção: ${sheet}. `}Relê as vendas a cada 2 minutos e a planilha a cada 30.</p>
    </div>);
}
