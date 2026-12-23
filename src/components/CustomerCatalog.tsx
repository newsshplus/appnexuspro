import { useState } from "react";
import { BookOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useSellerScope } from "@/lib/intelligence/useSellerScope";
import { supabase } from "@/integrations/supabase/client";
import { catalogHtml, catalogItems, priceLines, type CatalogItem, type FeedItem } from "@/lib/intelligence/lot5";
import { fetchAll } from "@/pages/intelligence/shared";

/** Catálogo só com o que interessa a este cliente. Abre pronto para salvar em PDF; nada é enviado. */
export default function CustomerCatalog({ name, bought, offers }: { name: string; bought: { sku: string; name: string }[]; offers: { family: string }[] }) {
  const { sellerName } = useSellerScope(), [items, setItems] = useState<CatalogItem[] | null>(null), [off, setOff] = useState<string[]>([]), [busy, setBusy] = useState(false);
  const build = async () => {
    setBusy(true);
    try {
      const db = supabase as any, [feed, stock] = await Promise.all([fetchAll<FeedItem>((a, b) => db.from("google_feed_products").select("id,product_id,title,price,sale_price,image_link,link").order("id").range(a, b)), fetchAll<any>((a, b) => db.from("magento_inventory").select("sku,qty").gt("qty", 0).order("sku").range(a, b))]);
      const l = catalogItems(feed, new Map(stock.map((s) => [String(s.sku).trim(), Number(s.qty) || 0])), bought, offers);
      if (!l.length) toast.info("Não achei produtos em estoque ligados ao que este cliente compra."); else { setOff([]); setItems(l); }
    } catch (e: any) { toast.error(`Não foi possível montar: ${e?.message || "falha ao ler os produtos"}`); } finally { setBusy(false); }
  };
  const chosen = (items || []).filter((i) => !off.includes(i.sku));
  const open = () => {
    const w = window.open("", "_blank"); if (!w) { toast.error("O navegador bloqueou a nova aba. Libere e tente de novo."); return; }
    w.opener = null; w.document.write(catalogHtml(name, sellerName || "", chosen)); w.document.close(); let done = false; const print = () => { if (!done) { done = true; w.focus(); w.print(); } };
    // Espera as fotos; se alguma travar, imprime mesmo assim.
    void Promise.all([...w.document.images].map((i) => (i.complete ? null : new Promise((r) => { i.onload = i.onerror = () => r(null); })))).then(print); setTimeout(print, 6000);
  };
  return (<><Button size="sm" variant="outline" className="h-8 gap-1 text-xs" disabled={busy || (!bought.length && !offers.length)} onClick={() => void build()}><BookOpen className="h-3.5 w-3.5" /> {busy ? "Montando..." : "Catálogo do cliente"}</Button>
    <Dialog open={!!items} onOpenChange={(o) => !o && setItems(null)}><DialogContent className="max-h-[90dvh] overflow-y-auto"><DialogHeader><DialogTitle>Catálogo para {name}</DialogTitle><DialogDescription>Desmarque o que não quer mostrar. Na tela de impressão, escolha "Salvar como PDF".</DialogDescription></DialogHeader>
      <div className="divide-y rounded-md border text-xs">{(items || []).map((i) => { const p = priceLines(i.full); return <label key={i.sku} className="flex items-center gap-2 p-2"><input type="checkbox" checked={!off.includes(i.sku)} onChange={(e) => setOff((o) => (e.target.checked ? o.filter((x) => x !== i.sku) : [...o, i.sku]))} />{i.image && <img src={i.image} alt="" className="h-10 w-10 shrink-0 rounded bg-white object-contain" />}<span className="min-w-0 break-words"><b>{i.name}</b><span className="block text-muted-foreground">{i.why} · {p.pix} no Pix ou 10x de {p.ten}</span></span></label>; })}</div>
      <Button disabled={!chosen.length} onClick={open}>Abrir para salvar ({chosen.length})</Button></DialogContent></Dialog></>);
}
