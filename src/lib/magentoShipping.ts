import { supabase } from "@/integrations/supabase/client";

// Pedidos já consultados no Magento nesta sessão (evita repetir chamadas).
const ATTEMPTED = new Set<string>();

/** Busca no Magento o envio/endereço dos pedidos informados (máx. 120 novos por vez). Devolve true se consultou algum. */
export async function enrichMagentoShipping(refs: string[]): Promise<boolean> {
  const todo = [...new Set(refs.map((r) => String(r ?? "").trim()).filter((r) => r && !ATTEMPTED.has(r)))].slice(0, 120);
  if (todo.length === 0) return false;
  todo.forEach((r) => ATTEMPTED.add(r));
  for (let i = 0; i < todo.length; i += 40) {
    await supabase.functions.invoke("magento-order-shipping", { body: { refs: todo.slice(i, i + 40) } }).catch(() => null);
  }
  return true;
}
