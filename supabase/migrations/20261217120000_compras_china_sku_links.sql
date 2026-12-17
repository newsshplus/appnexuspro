-- Vínculo manual (validado por pessoa) entre o SKU/código do fornecedor da planilha Compras China e o SKU do catálogo/Magento.
CREATE TABLE IF NOT EXISTS public.compras_china_sku_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_sku text NOT NULL UNIQUE,   -- SKU da planilha, normalizado (maiúsculas, sem espaços)
  catalog_sku text NOT NULL,           -- SKU/product_id do catálogo (Magento / feed)
  note text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.compras_china_sku_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "cc_sku_links_select" ON public.compras_china_sku_links;
CREATE POLICY "cc_sku_links_select" ON public.compras_china_sku_links FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "cc_sku_links_insert" ON public.compras_china_sku_links;
CREATE POLICY "cc_sku_links_insert" ON public.compras_china_sku_links FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "cc_sku_links_update" ON public.compras_china_sku_links;
CREATE POLICY "cc_sku_links_update" ON public.compras_china_sku_links FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "cc_sku_links_delete" ON public.compras_china_sku_links;
CREATE POLICY "cc_sku_links_delete" ON public.compras_china_sku_links FOR DELETE TO authenticated USING (true);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.compras_china_sku_links TO authenticated;
