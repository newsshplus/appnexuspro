import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Handshake } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { WhatsAppSendModal } from "@/components/WhatsAppSendModal";
import { supabase } from "@/integrations/supabase/client";
import { partnerLink, type Referral } from "@/lib/intelligence/referral";
import { brl } from "@/pages/intelligence/shared";

const db = supabase as any, TYPES = ["Arquiteto", "Instalador", "Revenda", "Oficina", "Outro"], tag = (t: string) => `Parceiro: ${t}`, TAGS = TYPES.map(tag), SELECT = "id,full_name,company,phone,tags";
interface Contact { id: string; full_name: string; company: string | null; phone: string | null; tags: string[] }

/** Parceiros: contatos do CRM marcados com uma etiqueta. Cada um tem link próprio e a tela soma o que os indicados pagaram. */
export default function Partners({ number, refs }: { number: string; refs: Referral[] }) {
  const client = useQueryClient(), [find, setFind] = useState(""), [type, setType] = useState(TYPES[0]), [busy, setBusy] = useState(false), [target, setTarget] = useState<Contact | null>(null), ok = number.replace(/\D/g, "").length >= 10, low = find.trim().replace(/[%_,()\\"]/g, "");
  const list = useQuery({ queryKey: ["partners"], retry: 1, queryFn: async () => { const { data, error } = await db.from("crm_contacts").select(SELECT).overlaps("tags", TAGS).order("full_name").limit(500); if (error) throw error; return (data || []) as Contact[]; } });
  const found = useQuery({ queryKey: ["partner-search", low], enabled: low.length > 2, retry: false, queryFn: async () => { const { data, error } = await db.from("crm_contacts").select(SELECT).or(`full_name.ilike.%${low}%,company.ilike.%${low}%,phone.ilike.%${low}%`).limit(8); if (error) throw error; return (data || []) as Contact[]; } });
  const mark = async (c: Contact, t: string | null) => {
    setBusy(true);
    try {
      const now = await db.from("crm_contacts").select("tags").eq("id", c.id).single(); if (now.error) throw now.error; // relê: outra pessoa pode ter mudado as etiquetas
      const { data, error } = await db.from("crm_contacts").update({ tags: [...(now.data.tags || []).filter((x: string) => !TAGS.includes(x)), ...(t ? [tag(t)] : [])] }).eq("id", c.id).select("id"); if (error) throw error; if (!data?.length) throw new Error("este contato é da carteira de outra pessoa");
      setFind(""); await client.invalidateQueries({ queryKey: ["partners"] }); toast.success(t ? "Parceiro cadastrado." : "Deixou de ser parceiro. O contato continua no CRM.");
    } catch (e: any) { toast.error(`Não foi possível salvar: ${e?.message || "sem conexão"}`); } finally { setBusy(false); }
  };
  const rows = (list.data || []).map((c) => { const l = refs.filter((r) => r.from.id === c.id); return { c, n: l.length, deals: l.filter((r) => r.proposals).length, paid: l.reduce((a, r) => a + r.paid, 0) }; }).sort((a, b) => b.paid - a.paid || b.n - a.n);
  const kind = (c: Contact) => c.tags.find((t) => TAGS.includes(t))?.slice(10) || "";
  return (
    <Card className="space-y-3 p-3 text-xs"><div><h3 className="flex items-center gap-2 text-sm font-black"><Handshake className="h-4 w-4 text-primary" />Parceiros</h3><p className="text-muted-foreground">Arquitetos, instaladores, revendas e oficinas que mandam clientes. Cada um tem o próprio link, e aqui aparece quanto os indicados pagaram nos últimos 12 meses.</p></div>
      <div className="flex flex-col gap-2 sm:flex-row"><Input aria-label="Buscar contato no CRM" className="h-9" placeholder="Buscar no CRM por nome, empresa ou telefone" value={find} onChange={(e) => setFind(e.target.value)} /><select aria-label="Tipo de parceiro" className="h-9 rounded-md border bg-background px-2" value={type} onChange={(e) => setType(e.target.value)}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
      {low.length > 2 && (found.isLoading ? <p>Buscando...</p> : found.error ? <p className="text-rose-600">Não consegui buscar no CRM agora.</p> : !found.data?.length ? <p>Ninguém encontrado. Cadastre o contato no CRM e volte aqui.</p> : <div className="divide-y rounded-md border">{found.data.map((c) => <div key={c.id} className="flex items-center justify-between gap-2 p-2"><span className="min-w-0 break-words"><b>{c.full_name}</b>{c.company && <span className="block text-muted-foreground">{c.company}</span>}</span><Button size="sm" variant="outline" disabled={busy} onClick={() => void mark(c, type)}>Marcar como {type.toLowerCase()}</Button></div>)}</div>)}
      {list.error ? <p className="text-rose-600">Não consegui ler os parceiros. <button type="button" className="underline" onClick={() => void list.refetch()}>Tentar de novo</button></p> : !list.isLoading && !rows.length ? <p className="text-muted-foreground">Nenhum parceiro ainda. Busque um contato acima para começar.</p>
        : <div className="divide-y">{rows.map(({ c, n, deals, paid }) => <div key={c.id} className="space-y-1.5 py-2"><div className="flex justify-between gap-2"><span className="min-w-0 break-words"><b className="text-sm">{c.full_name}</b><span className="block text-muted-foreground">{[kind(c), c.company, `${n} ${n === 1 ? "indicado" : "indicados"}`, deals && `${deals} com proposta`].filter(Boolean).join(" · ")}</span></span><b className="shrink-0">{brl(paid)}</b></div>
          <div className="flex flex-wrap gap-1.5"><Button size="sm" variant="outline" className="h-8" disabled={!ok} onClick={() => void navigator.clipboard.writeText(partnerLink(number, c.id)).then(() => toast.success("Link copiado."), () => toast.error("O navegador não permitiu copiar."))}>Copiar link</Button>{c.phone && <Button size="sm" variant="outline" className="h-8" disabled={!ok} onClick={() => setTarget(c)}>Enviar link</Button>}<Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => void mark(c, null)}>Retirar</Button></div></div>)}</div>}
      {!ok && rows.length > 0 && <p className="text-amber-600">Informe abaixo o número que recebe os indicados para liberar os links.</p>}
      <WhatsAppSendModal open={!!target} onOpenChange={(o) => !o && setTarget(null)} contactName={target?.full_name || ""} contactPhone={target?.phone || ""} onSuccess={() => setTarget(null)} defaultMessage={target ? `Olá, ${target.full_name.trim().split(/\s+/)[0]}! Este é o seu link de parceiro. Quem você indicar por ele cai direto no nosso atendimento, e a indicação fica registrada no seu nome:\n${partnerLink(number, target.id)}` : ""} />
    </Card>);
}
