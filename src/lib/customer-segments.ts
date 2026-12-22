import type { PurchaseRow } from "@/lib/churn-risk";

/** Agrupa pedidos por cliente e define ondas de reativação e segmentos de campanha. Não altera cálculo de vendas. */
export type CustomerRow = PurchaseRow & { product?: string; seller?: string; state?: string; city?: string };
export interface Customer {
  key: string; name: string; phone: string; email: string; seller: string;
  orders: number; total: number; lastDate: string; daysSince: number; lastProduct: string; state?: string; city?: string;
}

/** Celular/fixo brasileiro só com DDD + número (10 ou 11 dígitos). Vazio se não servir para contato. */
export function cleanPhone(raw: unknown): string {
  let d = String(raw ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 10 && d.length !== 11) return "";
  if (/^(\d)\1+$/.test(d.slice(2)) || Number(d.slice(0, 2)) < 11) return "";
  if (d.length === 11 && d[2] !== "9") return "";
  return d;
}

const normName = (s: string) => s.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ");

/** Mesma pessoa com e sem e-mail no pedido vira um só cliente, desde que o telefone aponte para um único e-mail. */
export function withCustomerKeys<T extends CustomerRow>(rows: T[]): T[] {
  const emails = new Map<string, Set<string>>();
  for (const r of rows) {
    const p = cleanPhone(r.phone);
    if (p && r.email) (emails.get(p) ?? emails.set(p, new Set()).get(p)!).add(r.email);
  }
  return rows.map((r) => {
    const p = cleanPhone(r.phone);
    const known = p ? emails.get(p) : undefined;
    const email = r.email || (known?.size === 1 ? [...known][0] : "");
    return { ...r, key: email || p || normName(r.name) };
  }).filter((r) => r.key);
}

export function buildCustomers(rows: CustomerRow[], now = new Date()): Customer[] {
  const today = Date.parse(now.toISOString().slice(0, 10));
  const by = new Map<string, CustomerRow[]>();
  for (const r of withCustomerKeys(rows)) (by.get(r.key) ?? by.set(r.key, []).get(r.key)!).push(r);
  return [...by.entries()].map(([key, unsorted]) => {
    const list = [...unsorted].sort((a, b) => b.date.localeCompare(a.date));
    const lastDate = list[0].date.slice(0, 10);
    const place = list.find((r) => r.state); // estado e cidade do mesmo pedido
    return {
      key, lastDate,
      name: list.find((r) => r.name)?.name || list[0].email || list[0].phone,
      phone: list.map((r) => cleanPhone(r.phone)).find(Boolean) || "",
      email: list.find((r) => r.email)?.email || "",
      seller: list.find((r) => r.seller)?.seller || "",
      state: place?.state || "", city: place?.city || "",
      orders: new Set(list.map((r) => r.order || r.date)).size,
      total: list.reduce((a, r) => a + r.value, 0),
      daysSince: Math.max(0, Math.round((today - Date.parse(lastDate)) / 86400000)),
      lastProduct: list.filter((r) => r.date === list[0].date).sort((a, b) => b.value - a.value)[0]?.product || "",
    };
  }).sort((a, b) => b.total - a.total);
}

export interface Segment { id: string; label: string; hint: string; message: string; match: (c: Customer) => boolean }

/** Ondas de reativação: quanto mais tempo sem comprar, mais direta a mensagem. */
export const WAVES: Segment[] = [
  { id: "onda1", label: "Onda 1 · 60 a 119 dias", hint: "Esfriando: basta lembrar que você existe.", match: (c) => c.daysSince >= 60 && c.daysSince < 120,
    message: "Olá {nome}, tudo bem? Passando para saber se está precisando repor alguma coisa. Posso te ajudar com um orçamento? Se não quiser receber mensagens, responda SAIR." },
  { id: "onda2", label: "Onda 2 · 120 a 239 dias", hint: "Parou: mostre novidade e pergunte o motivo.", match: (c) => c.daysSince >= 120 && c.daysSince < 240,
    message: "Olá {nome}! Faz um tempo que você não compra com a gente e chegaram novidades. Quer que eu te mande o que temos de novo? Se não quiser receber mensagens, responda SAIR." },
  { id: "onda3", label: "Onda 3 · 240 dias ou mais", hint: "Quase perdido: última tentativa, com condição especial se você aprovar.", match: (c) => c.daysSince >= 240,
    message: "Olá {nome}! Sentimos sua falta por aqui. Me conta o que você está precisando que eu vejo a melhor condição para você. Se não quiser receber mensagens, responda SAIR." },
];

export function campaignSegments(all: Customer[]): Segment[] {
  const totals = all.filter((c) => c.orders >= 2).map((c) => c.total).sort((a, b) => b - a);
  const vipCut = totals.length ? totals[Math.max(0, Math.ceil(totals.length * 0.1) - 1)] : Infinity;
  return [
    { id: "vip", label: "Melhores clientes (10% que mais compram)", hint: "Com 2 ou mais pedidos e compra nos últimos 180 dias.", match: (c) => c.orders >= 2 && c.total >= vipCut && c.daysSince <= 180,
      message: "Olá {nome}! Você é um dos nossos melhores clientes e quis te avisar em primeira mão das novidades. Quer que eu te mande? Se não quiser receber mensagens, responda SAIR." },
    { id: "uma-compra", label: "Compraram uma única vez (30 a 180 dias)", hint: "O segundo pedido é o que transforma em cliente fiel.", match: (c) => c.orders === 1 && c.daysSince >= 30 && c.daysSince <= 180,
      message: "Olá {nome}, tudo certo com o seu pedido? Se precisar de mais alguma coisa, é só me chamar por aqui. Se não quiser receber mensagens, responda SAIR." },
    ...WAVES,
  ];
}
