import { useState } from "react";
import { Camera, Search } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/useAuth";
import { MAX_PHOTOS, findOrder, supplierOf, type OrderLine, type useWarranty } from "@/hooks/useWarranty";
import { DEFECTS, br, dueFrom, rightOf, sameOpen, type Blame, type Case } from "@/lib/intelligence/warranty";

const EMPTY = { order: "", sku: "", product: "", qty: "1", name: "", phone: "", email: "", bought: "", received: "", defect: "", detail: "", carrier: "" };
const field = "h-10 w-full rounded-md border bg-background px-2 text-sm";

export default function WarrantyForm({ today, cases, api, onDone }: { today: string; cases: Case[]; api: ReturnType<typeof useWarranty>; onDone: (id?: string) => void }) {
  const { user, isAdmin } = useAuth(), [find, setFind] = useState(""), [lines, setLines] = useState<OrderLine[] | null>(null), [f, setF] = useState(EMPTY), [files, setFiles] = useState<File[]>([]), [busy, setBusy] = useState(false);
  const set = (v: Partial<typeof EMPTY>) => setF((x) => ({ ...x, ...v })), right = rightOf(f.received || null, f.bought || null, today), twin = sameOpen(cases, f.order, f.sku);
  const search = async () => { setBusy(true); try { setLines(await findOrder(find)); } catch (e: any) { toast.error(`Não foi possível buscar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); } };
  const pick = (l: OrderLine) => { setF((x) => ({ ...x, order: l.order, sku: l.sku, product: l.product, qty: "1", name: l.name, phone: l.phone, email: l.email, bought: l.date, carrier: l.carrier })); setLines(null); };
  const save = async () => {
    const qty = Number(f.qty);
    if (!f.product.trim()) return void toast.error("Diga qual é o produto."); if (!f.defect) return void toast.error("Escolha o que aconteceu."); if (!Number.isInteger(qty) || qty < 1) return void toast.error("A quantidade precisa ser 1 ou mais.");
    if ([f.bought, f.received].some((d) => d && d > today)) return void toast.error("A data está no futuro. Confira."); if (f.bought && f.received && f.received < f.bought) return void toast.error("A entrega não pode ser antes da compra.");
    setBusy(true);
    let c: Case;
    try {
      const blame: Blame = DEFECTS[f.defect][2], sup = isAdmin && blame === "fabrica" ? await supplierOf(f.sku).catch(() => null) : null;
      c = await api.add({ created_by: user!.id, assigned_to: user!.id, order_number: f.order.trim(), sku: f.sku.trim(), product: f.product.trim().slice(0, 500), qty, customer_name: f.name.trim(), customer_phone: f.phone.trim(), customer_email: f.email.trim(), bought_on: f.bought || null, received_on: f.received || null, defect: f.defect, detail: f.detail.trim().slice(0, 4000), opened_on: today, due_on: dueFrom(today), blame, charge_to: blame === "transportadora" ? f.carrier : sup?.supplier || "" });
    } catch (e: any) { toast.error(`O caso não foi salvo: ${e?.message || "sem conexão"}`); setBusy(false); return; }
    // O caso já existe: se só a foto falhar, a pessoa anexa depois sem abrir outro.
    try { if (files.length) await api.attach(c, files); toast.success(`Caso nº ${c.code} aberto. Prazo: ${br(c.due_on)}.`); } catch (e: any) { toast.error(`Caso nº ${c.code} aberto, mas faltou foto: ${e?.message || "sem conexão"}. Anexe pelo caso.`); }
    setBusy(false); onDone(c.id);
  };
  return (
    <Card className="space-y-3 p-3 text-xs"><b className="text-sm">Abrir caso</b>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void search(); }}><Input aria-label="Número do pedido ou da nota" className="h-10 min-w-0 flex-1" placeholder="Número do pedido ou da nota" value={find} onChange={(e) => setFind(e.target.value)} /><Button type="submit" variant="outline" className="h-10" disabled={busy}><Search className="mr-1 h-4 w-4" />Buscar</Button></form>
      {lines && (lines.length ? <div className="space-y-1.5"><p>Toque no produto com problema:</p>{lines.map((l) => <button key={l.id} type="button" className="w-full rounded-md border p-2 text-left hover:bg-muted" onClick={() => pick(l)}><b className="break-words">{l.product.split("\n")[0]}</b><span className="block text-muted-foreground">{[`Pedido ${l.order}`, l.date && br(l.date), l.name].filter(Boolean).join(", ")}</span></button>)}</div> : <p>Nenhum pedido com esse número entre os que você pode ver. Preencha à mão abaixo.</p>)}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 sm:col-span-2">Produto<Input className="h-10" value={f.product} onChange={(e) => set({ product: e.target.value })} /></label>
        <label className="space-y-1">Pedido<Input className="h-10" value={f.order} onChange={(e) => set({ order: e.target.value })} /></label>
        <div className="grid grid-cols-[1fr_5rem] gap-2"><label className="space-y-1">SKU<Input className="h-10" value={f.sku} onChange={(e) => set({ sku: e.target.value })} /></label><label className="space-y-1">Quantas<Input className="h-10" inputMode="numeric" value={f.qty} onChange={(e) => set({ qty: e.target.value.replace(/\D/g, "") })} /></label></div>
        <label className="space-y-1">Cliente<Input className="h-10" value={f.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label className="space-y-1">Telefone<Input className="h-10" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} /></label>
        <label className="space-y-1">E-mail<Input className="h-10" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} /></label>
        <div className="grid grid-cols-2 gap-2"><label className="min-w-0 space-y-1">Comprou em<Input className="h-10 px-2" type="date" max={today} value={f.bought} onChange={(e) => set({ bought: e.target.value })} /></label><label className="min-w-0 space-y-1">Recebeu em<Input className="h-10 px-2" type="date" max={today} value={f.received} onChange={(e) => set({ received: e.target.value })} /></label></div>
        <label className="space-y-1 sm:col-span-2">O que aconteceu<select className={field} value={f.defect} onChange={(e) => set({ defect: e.target.value })}><option value="">Escolha</option>{Object.entries(DEFECTS).map(([k, [t]]) => <option key={k} value={k}>{t}</option>)}</select></label>
        <label className="space-y-1 sm:col-span-2">Detalhes<Textarea rows={3} placeholder="O que o cliente contou, número de série, o que já foi testado" value={f.detail} onChange={(e) => set({ detail: e.target.value })} /></label>
      </div>
      <p className={right.ok === false ? "text-amber-600" : "text-muted-foreground"}>{right.text}</p>
      {twin && <p className="text-amber-600">Já existe o caso nº {twin.code} aberto para este pedido e produto.</p>}
      <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-md border px-3 focus-within:ring-2 focus-within:ring-ring"><Camera className="h-4 w-4" />{files.length ? `${files.length} ${files.length === 1 ? "foto" : "fotos"}` : "Escolher fotos"}<input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { const l = [...(e.target.files || [])]; if (l.length > MAX_PHOTOS) toast.error(`Cada caso guarda até ${MAX_PHOTOS} fotos.`); setFiles(l.slice(0, MAX_PHOTOS)); }} /></label>
      <div className="flex gap-2"><Button disabled={busy} onClick={() => void save()}>{busy ? "Aguarde..." : "Salvar caso"}</Button><Button variant="ghost" disabled={busy} onClick={() => onDone()}>Cancelar</Button></div>
    </Card>);
}
