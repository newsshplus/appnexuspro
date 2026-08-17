import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Cross-reference: procura menções de nomes de produtos mais vendidos
 * (magento_product_reports) dentro dos textos das reclamações do
 * Reclame Aqui (reclame_aqui_complaints). Correspondência simples por
 * substring normalizada — sem IA.
 *
 * Retorna um Map<sku, { count, sample }> com número de menções e um
 * trecho amostral da reclamação para tooltip.
 */

const STOPWORDS = new Set([
  "de","da","do","das","dos","e","a","o","as","os","para","com","sem",
  "em","no","na","nos","nas","um","uma","por","pra","the","and","of","x",
  "kit","pack","conjunto","novo","nova","original","importado","importada",
]);

function normalize(s: string): string {
  return (s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(name: string): string[] {
  return normalize(name)
    .split(" ")
    .filter((w) => w.length >= 4 && !STOPWORDS.has(w));
}

export type MentionEntry = { count: number; sample: string };

export function useComplaintProductMentions(topSkus = 200, sampleWindow = 500) {
  const [map, setMap] = useState<Map<string, MentionEntry>>(new Map());
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const since = new Date();
        since.setDate(since.getDate() - 180);
        const [{ data: raRows }, { data: reports }] = await Promise.all([
          supabase
            .from("reclame_aqui_complaints")
            .select("complaints, fetched_at")
            .gte("fetched_at", since.toISOString())
            .order("fetched_at", { ascending: false })
            .limit(20),
          supabase
            .from("magento_product_reports")
            .select("sku, name, sold_count")
            .order("sold_count", { ascending: false })
            .limit(topSkus),
        ]);

        // Build a single normalized haystack from complaint texts + titles
        const parts: string[] = [];
        (raRows || []).forEach((r: any) => {
          const arr: any[] = Array.isArray(r.complaints) ? r.complaints : [];
          arr.forEach((c) => {
            if (c?.titulo) parts.push(String(c.titulo));
            if (c?.texto) parts.push(String(c.texto));
          });
        });
        const haystack = normalize(parts.join(" \n "));
        // Aggregate by SKU (dedupe products with same name)
        const seen = new Map<string, { sku: string; name: string; sold: number }>();
        (reports || []).forEach((r: any) => {
          const k = String(r.sku);
          const cur = seen.get(k);
          if (!cur || Number(r.sold_count || 0) > cur.sold) {
            seen.set(k, { sku: k, name: r.name || "", sold: Number(r.sold_count || 0) });
          }
        });

        const result = new Map<string, MentionEntry>();
        if (haystack.length > 0) {
          seen.forEach(({ sku, name }) => {
            const toks = tokens(name);
            if (toks.length < 2) return;
            // Require at least 2 tokens present to reduce false positives
            let hits = 0;
            const positions: number[] = [];
            toks.forEach((t) => {
              const idx = haystack.indexOf(t);
              if (idx >= 0) {
                hits += 1;
                positions.push(idx);
              }
            });
            if (hits >= 2) {
              const p = Math.max(0, positions[0] - 60);
              const sample = haystack.slice(p, p + sampleWindow).trim();
              result.set(sku, { count: hits, sample });
            }
          });
        }
        if (alive) setMap(result);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [topSkus, sampleWindow]);

  return { mentions: map, loading };
}
