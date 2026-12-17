import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { withResponseCache } from "../_shared/response-cache.ts";
const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.0';

Deno.serve(withAuth("user", withResponseCache("google_feed", 120000, async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json().catch(() => ({}));
    let url: string | undefined = body?.url;
    const isCron = body?.cron === true;

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    // Authenticate (skip for cron invocations using service role)
    if (!isCron) {
      const token = req.headers.get('Authorization')?.replace('Bearer ', '');
      if (!token) {
        return new Response(JSON.stringify({ error: 'Token de autorização ausente' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const { data: { user }, error: authError } = await supabase.auth.getUser(token);
      if (authError || !user) {
        return new Response(JSON.stringify({ error: 'Não autorizado ou token inválido' }), {
          status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }

    // Fallback: load URL from system_settings (used by cron)
    if (!url) {
      const { data: setting, error: settingError } = await supabase
        .from('system_settings').select('value').eq('key', 'google_feed_url').maybeSingle();
      if (settingError) console.error("Error fetching google_feed_url setting:", settingError.message);
      url = setting?.value;
    }

    if (!url) {
      return new Response(JSON.stringify({
        success: true, skipped: true, count: 0,
        message: 'Google Feed não configurado. Configure a URL do feed em Admin > E-commerce.',
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    console.log('Fetching Google Feed from:', url);
    
    const parseLocalizedNumber = (value: string): number => {
      if (!value) return 0;
      let str = String(value).trim().replace(/[¤$€£¥\sA-Za-z]/g, '');

      const lastComma = str.lastIndexOf(',');
      const lastDot = str.lastIndexOf('.');
      const isCommaDecimal = lastComma > lastDot && lastComma !== -1;

      if (isCommaDecimal) {
        str = str.replace(/\./g, '').replace(',', '.');
      } else {
        str = str.replace(/,/g, '');
      }

      const parsed = parseFloat(str);
      return Number.isFinite(parsed) ? parsed : 0;
    };

    // Fetch with abort controller + cache bust to avoid stale XML
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 55000); // 55s timeout

    let feedUrl: URL;
    try {
      feedUrl = new URL(url);
    } catch {
      clearTimeout(timeout);
      return new Response(JSON.stringify({
        success: false, skipped: true, count: 0,
        message: `URL do Google Feed inválida: ${url}`,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const fetchHeaders = {
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      'User-Agent': 'Mozilla/5.0 (compatible; FeedBot/1.0)',
    };

    const busted = new URL(feedUrl.toString());
    busted.searchParams.set('_ts', Date.now().toString());

    let resp: Response;
    try {
      resp = await fetch(busted.toString(), { signal: controller.signal, headers: fetchHeaders });
      // Some servers reject the cache-bust query param — retry with the clean URL
      if (!resp.ok) {
        resp = await fetch(feedUrl.toString(), { signal: controller.signal, headers: fetchHeaders });
      }
    } catch (e) {
      clearTimeout(timeout);
      return new Response(JSON.stringify({
        success: false, skipped: true, count: 0,
        message: `Não foi possível acessar o Google Feed (${(e as Error).message}).`,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }
    clearTimeout(timeout);

    if (!resp.ok) {
      return new Response(JSON.stringify({
        success: false, skipped: true, count: 0,
        message: `Google Feed indisponível (${resp.status} ${resp.statusText}). Verifique a URL em Admin > E-commerce.`,
      }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
    }

    const xmlText = await resp.text();
    console.log(`Feed fetched: ${xmlText.length} chars`);

    // Parse XML items directly in the edge function to reduce payload size
    const items: any[] = [];
    const itemRegex = /<item>([\s\S]*?)<\/item>/g;
    let match;
    while ((match = itemRegex.exec(xmlText)) !== null) {
      const block = match[1];
      const get = (tag: string) => {
        const m = block.match(new RegExp(`<${tag}[^>]*>(?:<!\\[CDATA\\[)?([\\s\\S]*?)(?:\\]\\]>)?<\\/${tag}>`, 'i'));
        return m ? m[1].replace(/^\s+|\s+$/g, '') : '';
      };
      const priceValue = parseLocalizedNumber(get('g:price'));
      const salePriceValue = parseLocalizedNumber(get('g:sale_price'));
      
      items.push({
        product_id: get('g:id'),
        title: get('title'),
        link: get('link'),
        price: priceValue || 0,
        sale_price: salePriceValue || null,
        description: get('description').substring(0, 1000),
        product_type: get('g:product_type'),
        image_link: get('g:image_link'),
        brand: get('g:brand'),
        gtin: get('g:gtin'),
        availability: get('g:availability'),
      });
    }

    console.log(`Parsed ${items.length} items from feed`);

    // Não substituir o catálogo por uma limpeza seguida de INSERT.
    // Validar os identificadores e fazer UPSERT por product_id: se um lote falhar,
    // os produtos anteriores continuam disponíveis e a execução pode ser repetida.
    const uniqueItems = new Map<string, any>();
    const missingIds = items.filter((item) => !String(item.product_id || '').trim()).length;
    if (items.length === 0 || missingIds > 0) {
      return new Response(JSON.stringify({
        success: false,
        skipped: true,
        count: 0,
        message: items.length === 0
          ? 'O feed não contém produtos. O catálogo anterior foi preservado.'
          : `O feed contém ${missingIds} produtos sem identificador. O catálogo anterior foi preservado.`,
      }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    for (const item of items) {
      const productId = String(item.product_id || '').trim();
      uniqueItems.set(productId, { ...item, product_id: productId });
    }
    const validItems = [...uniqueItems.values()];
    if (validItems.length === 0) {
      return new Response(JSON.stringify({
        success: false,
        skipped: true,
        count: 0,
        message: 'O feed não contém produtos com identificador válido. O catálogo anterior foi preservado.',
      }), {
        status: 422,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const BATCH = 500;
    let upserted = 0;
    for (let i = 0; i < validItems.length; i += BATCH) {
      const batch = validItems.slice(i, i + BATCH);
      const { error } = await supabase
        .from('google_feed_products')
        .upsert(batch, { onConflict: 'product_id' });
      if (error) {
        console.error(`Batch ${i / BATCH + 1} error:`, error.message);
        throw new Error(`Erro ao actualizar lote ${Math.floor(i / BATCH) + 1}: ${error.message}. O catálogo anterior não foi apagado.`);
      }
      upserted += batch.length;
    }
    console.log(`Upserted ${upserted} Google Feed products; previous records were not deleted.`);

    return new Response(JSON.stringify({ 
      success: true, 
      count: upserted,
      message: `${upserted} produtos actualizados/importados do Google Feed. Os registos anteriores não foram apagados.`
    }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (error) {
    console.error('Error fetching feed:', error);
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
})));
