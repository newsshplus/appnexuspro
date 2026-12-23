import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Case } from "@/lib/intelligence/warranty";
import { fetchAll } from "@/pages/intelligence/shared";

const db = supabase as any, BUCKET = "warranty-photos", KEY = ["warranty-cases"];
export const MAX_PHOTOS = 8;
export const noTable = (e: any) => ["42P01", "PGRST205"].includes(e?.code);
/** Foto do celular vira JPEG de até 1600 px: sobe rápido e perde a localização gravada no arquivo. */
export async function shrink(file: File): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error(`não consegui abrir ${file.name}. Use foto em JPG ou PNG`)); i.src = url; });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), cv = document.createElement("canvas"); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    const g = cv.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise<Blob>((ok, no) => cv.toBlob((b) => (b ? ok(b) : no(new Error("não consegui preparar a foto"))), "image/jpeg", 0.82));
  } finally { URL.revokeObjectURL(url); }
}
export const casesQuery = { queryKey: KEY, staleTime: 60_000, retry: false, queryFn: () => fetchAll<Case>((a, b) => db.from("warranty_cases").select("*").order("code", { ascending: false }).range(a, b), 10000) };
export function useWarranty() {
  const client = useQueryClient(), q = useQuery(casesQuery), put = (c: Case) => client.setQueryData<Case[]>(KEY, (l) => (l?.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [c, ...(l || [])]));
  const change = async (id: string, v: Partial<Case> & { note?: string }): Promise<Case> => { const { data, error } = await db.from("warranty_cases").update(v).eq("id", id).select("*").single(); if (error) throw error; put(data); return data; };
  const add = async (v: Partial<Case> & { note?: string }): Promise<Case> => { const { data, error } = await db.from("warranty_cases").insert(v).select("*").single(); if (error) throw error; put(data); return data; };
  const attach = async (c: Case, files: File[]): Promise<void> => {
    if (c.photos.length + files.length > MAX_PHOTOS) throw new Error(`cada caso guarda até ${MAX_PHOTOS} fotos`);
    const done: string[] = [];
    try { for (const f of files) { const path = `${c.id}/${crypto.randomUUID()}.jpg`, { error } = await supabase.storage.from(BUCKET).upload(path, await shrink(f), { contentType: "image/jpeg" }); if (error) throw error; done.push(path); } }
    // O que já subiu fica ligado ao caso, mesmo se a próxima foto falhar.
    finally { if (done.length) { const { data } = await db.from("warranty_cases").select("photos").eq("id", c.id).single(); await change(c.id, { photos: [...(data?.photos || c.photos), ...done] }); } }
  };
  return { ...q, change, add, attach };
}
export const usePhotos = (paths: string[]) => useQuery({ queryKey: ["warranty-photos", ...paths], enabled: paths.length > 0, staleTime: 50 * 60_000, retry: false, queryFn: async () => { const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, 3600); if (error) throw error; return (data || []).map((x) => x.signedUrl || "").filter(Boolean); } });

export interface OrderLine { id: string; order: string; date: string; sku: string; product: string; qty: number; name: string; phone: string; email: string; carrier: string }
/** Itens do pedido ou da nota, só os que a pessoa já pode ver. */
export async function findOrder(text: string): Promise<OrderLine[]> {
  const t = text.trim().replace(/[^\w-]/g, ""); if (t.length < 3) throw new Error("digite pelo menos 3 letras ou números do pedido");
  const { data, error } = await db.from("sales_orders").select("id,numero_pedido,requisicao_parceiro,data_pedido,sku,descricao,quantidade,nome_cliente,cliente,customer_phone,customer_email,transportadora").or(`numero_pedido.ilike.${t}%,requisicao_parceiro.ilike.${t}%`).neq("sku", "").order("data_pedido", { ascending: false }).limit(30);
  if (error) throw error;
  return (data || []).map((r: any) => ({ id: r.id, order: r.numero_pedido || "", date: String(r.data_pedido || "").slice(0, 10), sku: r.sku || "", product: r.descricao || r.sku || "", qty: Math.max(1, Number(r.quantidade) || 1), name: r.nome_cliente || r.cliente || "", phone: r.customer_phone || "", email: r.customer_email || "", carrier: r.transportadora || "" }));
}
/** Último fornecedor e custo registrados em Compras para o produto. */
export async function supplierOf(sku: string): Promise<{ supplier: string; unit: number }> {
  if (!sku) return { supplier: "", unit: 0 }; const { data } = await db.from("purchases").select("supplier,unit_cost_total_brl").eq("sku", sku).order("purchase_date", { ascending: false }).limit(1);
  return { supplier: data?.[0]?.supplier || "", unit: Number(data?.[0]?.unit_cost_total_brl) || 0 };
}
