import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MapPin } from "lucide-react";
import CustomerNote from "@/components/CustomerNote";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { buildCustomers, cleanPhone } from "@/lib/customer-segments";
import { routeUrl, visitCities, visitsIn } from "@/lib/intelligence/fieldTools";
import { loadPurchaseRows } from "@/lib/purchase-rows";
import { Empty, Loading, brl, fetchAll } from "./shared";

interface Addr { street: string; cep: string }
/** Quem visitar em cada cidade, por valor, com a rota no mapa. */
export default function VisitsTab() {
  const [find, setFind] = useState(""), [city, setCity] = useState<{ city: string; state: string } | null>(null), [picked, setPicked] = useState<string[]>([]);
  const q = useQuery({ queryKey: ["visits"], staleTime: 10 * 60_000, retry: false, queryFn: async () => buildCustomers((await loadPurchaseRows(730)).rows) });
  const cities = useMemo(() => visitCities(q.data || []), [q.data]), list = useMemo(() => (city ? visitsIn(q.data || [], city.city, city.state).slice(0, 40) : []), [q.data, city]);
  const addr = useQuery({ queryKey: ["visit-address", city?.city], enabled: !!city, staleTime: 10 * 60_000, retry: false, queryFn: async () => { const m = new Map<string, Addr>(), l = await fetchAll<any>((a, b) => (supabase as any).from("magento_orders").select("id,customer_email,customer_phone,ship_phone,ship_street,ship_postcode").ilike("ship_city", city!.city.replace(/[%_]/g, "")).not("ship_street", "is", null).order("order_date", { ascending: false }).order("id").range(a, b), 3000); for (const o of l) for (const k of [String(o.customer_email || "").toLowerCase(), cleanPhone(o.customer_phone), cleanPhone(o.ship_phone)]) if (k && !m.has(k)) m.set(k, { street: o.ship_street, cep: String(o.ship_postcode || "") }); return m; } });
  if (q.isLoading) return <Loading />;
  if (q.error) return <div className="p-3 sm:p-6"><Empty>Não foi possível ler as vendas agora.</Empty></div>;
  const where = (c: { email: string; phone: string }) => addr.data?.get(c.email) || addr.data?.get(c.phone), low = find.trim().toLowerCase(), shown = cities.filter((c) => !low || `${c.city} ${c.state}`.toLowerCase().includes(low)).slice(0, 30);
  const url = city ? routeUrl(list.filter((v) => picked.includes(v.c.key)).map((v) => { const a = where(v.c); return { name: v.c.name, address: a ? `${a.street}, ${city.city} - ${city.state}${a.cep ? `, ${a.cep}` : ""}` : "", cep: a?.cep || "" }; })) : "";
  return (
    <div className="space-y-3 p-3 text-xs sm:p-6"><div><h2 className="flex items-center gap-2 text-lg font-black"><MapPin className="h-5 w-5 text-primary" /> Visitas</h2><p className="text-muted-foreground">Escolha a cidade para onde você vai e veja quem vale a visita, por valor de compra e por quem está parando.</p></div>
      {!city ? <><Input aria-label="Buscar cidade" className="h-9 max-w-xs" placeholder="Buscar cidade" value={find} onChange={(e) => setFind(e.target.value)} />
        {!shown.length ? <Empty>Nenhuma cidade encontrada nas vendas.</Empty> : <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{shown.map((c) => <button key={`${c.city}|${c.state}`} type="button" className="rounded-lg border bg-card p-3 text-left" onClick={() => { setCity(c); setPicked([]); }}><b className="text-sm">{c.city}{c.state && `/${c.state}`}</b><span className="block">{c.customers} {c.customers === 1 ? "cliente" : "clientes"} · {brl(c.yearly)} por ano</span>{c.stopped > 0 && <span className="block text-amber-600">{brl(c.stopped)} por ano de quem parou há 120 dias ou mais</span>}</button>)}</div>}</>
        : <><div className="flex flex-wrap items-center gap-2"><Button size="sm" variant="outline" onClick={() => setCity(null)}>Trocar cidade</Button><b className="text-sm">{city.city}/{city.state}</b>
          {url ? <a className="inline-flex h-9 items-center rounded-md bg-primary px-3 font-semibold text-primary-foreground" href={url} target="_blank" rel="noopener noreferrer">Abrir rota ({picked.length})</a> : <span className="text-muted-foreground">{addr.isLoading ? "Procurando endereços..." : "Marque quem visitar (até 10) para abrir a rota."}</span>}</div>
          {addr.error && <p className="text-amber-600">Não consegui ler os endereços dos pedidos: a rota fica indisponível agora.</p>}
          {list.map((v) => { const a = where(v.c), on = picked.includes(v.c.key); return <Card key={v.c.key} className="flex flex-wrap items-center justify-between gap-2 p-3"><label className="flex min-w-0 flex-1 basis-56 items-start gap-2"><input type="checkbox" className="mt-1" checked={on} disabled={!a || (!on && picked.length >= 10)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, v.c.key] : p.filter((x) => x !== v.c.key)))} /><span className="min-w-0 break-words"><b className="text-sm">{v.c.name}</b><span className="block">{v.reason} · {brl(v.yearly)} por ano</span><span className="block text-muted-foreground">{a ? a.street : addr.isLoading ? "" : "sem endereço nos pedidos do site"}{v.c.phone && ` · ${v.c.phone}`}</span></span></label>
            {(v.c.phone || v.c.email) && <CustomerNote person={{ name: v.c.name, phone: v.c.phone, email: v.c.email }} />}</Card>; })}
          <p className="text-muted-foreground">Os endereços vêm da última entrega do site. Só quando você toca em "Abrir rota" eles vão para o Google Maps, em ordem de CEP.</p></>}
    </div>);
}
