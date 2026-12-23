import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import UnifiedCard from "@/components/UnifiedCard";
import { useUnified } from "@/hooks/useTouches";
import { codesOf, type Unified } from "@/lib/intelligence/contacts";

function List({ pick, empty }: { pick: (l: Unified[]) => Unified[]; empty: string }) {
  const { list, loading, missing } = useUnified(), navigate = useNavigate();
  if (loading) return <p className="text-xs text-muted-foreground">Cruzando vendas, orçamentos e estoque…</p>;
  if (!list) return <p className="text-xs text-amber-600">Não foi possível cruzar os dados agora.</p>;
  const l = pick(list);
  return <div className="space-y-2 text-xs">{l.length ? l.map((u) => <UnifiedCard key={u.id} u={u} />) : <p className="text-muted-foreground">{empty}</p>}{missing.length > 0 && <p className="text-amber-600">Não foi possível ler: {missing.join(", ")}. Pode faltar motivo.</p>}<button type="button" className="underline" onClick={() => navigate("/vendas?tab=inteligencia&painel=lista")}>Ver a lista única completa</button></div>;
}
/** Motivos de contato de todas as análises: os 5 primeiros do dia, ou os de um cliente. Só calcula quando a pessoa pede, porque lê dois anos de vendas. */
export default function ReasonsToTalk({ person }: { person?: { phones: string[]; email: string } }) {
  const [open, setOpen] = useState(false), mine = new Set(person ? [...person.phones.flatMap((phone) => codesOf({ name: "", phone, email: "" })), ...codesOf({ name: "", phone: "", email: person.email })] : []);
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>{person ? "Ver motivos para falar com este cliente" : "Ver mais motivos para falar com clientes"}</Button>;
  return person ? <List pick={(l) => l.filter((u) => codesOf(u.person).some((c) => mine.has(c)))} empty="Nenhuma análise aponta motivo agora, ou o cliente recebeu contato há menos de 15 dias." /> : <List pick={(l) => l.slice(0, 5)} empty="Nenhum cliente com motivo de contato agora." />;
}
