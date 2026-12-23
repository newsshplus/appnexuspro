import { passCarts, saveDraws, type Draw } from "../_shared/cart-pass.ts";
import { assignLoose, loadCartOwners, ownerForCart, pickOwner } from "../_shared/cart-owner.ts";
import { saveAutoContacts } from "../_shared/auto-contacts.ts";
import { markBought } from "../_shared/cart-bought.ts";
import { cartPerson, magentoTime, cartValue, sameCart } from "../_shared/cart-value.ts";
import { applyEnvSecrets } from "../_shared/secrets.ts";
import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { withSyncGuard } from "../_shared/sync-guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.38.4"

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

import { withUserAgent } from "../_shared/auth.ts"

withUserAgent()

const adminClient = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
serve(withAuth("user", withSyncGuard(adminClient, {
  key: "magento_sync", ttlMs: 3 * 60 * 1000, lockMs: 8 * 60 * 1000,
  scope: (b) => `${b.startDate || ""}:${b.endDate || ""}:${b.syncOrders === false ? 0 : 1}:${b.syncQuotes === false ? 0 : 1}`,
}, async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const startedAt = Date.now()
  try {
    // Quem pode chamar já foi conferido por withAuth (usuário logado ou o próprio servidor).
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    const { data: settings, error: configError } = await supabase
      .from('system_settings')
      .select('key, value')
      .in('key', ['magento_url', 'magento_username', 'magento_password', 'magento_access_token'])

    const config: any = {}
    settings?.forEach(s => config[s.key] = s.value)

    applyEnvSecrets(config);
    const hasAdminCreds = Boolean(config.magento_username && config.magento_password);
    const hasIntegrationToken = Boolean(config.magento_access_token);

    // Exigir usuário E senha ignorava quem cadastrou apenas o token de
    // integração (suportado logo abaixo). A função retornava `success: true`
    // com `skipped: true` e o painel mostrava "Sincronização concluída — 0 pedidos".
    if (configError || !config.magento_url || (!hasAdminCreds && !hasIntegrationToken)) {
      console.warn("Magento sync skipped: Missing credentials in system_settings");
      const message = !config.magento_url
        ? 'URL do Magento não configurada no Admin > E-commerce.'
        : 'Integração Magento sem credencial: informe usuário e senha de admin ou um token de integração.';
      return new Response(
        JSON.stringify({
          // `ok: false` para o painel não anunciar sucesso.
          success: false,
          ok: false,
          skipped: true,
          error: message,
          message,
          config_present: {
            url: !!config.magento_url,
            user: !!config.magento_username,
            pass: !!config.magento_password,
            integration_token: hasIntegrationToken,
          },
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      )
    }

    const normalizeMagentoUrl = (raw?: string) => {
      if (!raw) return "";
      let base = raw.trim().replace(/\/+$/, "");
      if (!/\/rest$/i.test(base)) base = `${base}/rest`;
      return base;
    };
    
    const magentoUrl = normalizeMagentoUrl(config.magento_url);
    const adminUser = config.magento_username;
    const adminPass = config.magento_password;

    let token = "";
    
    const fetchAdminToken = async () => {
      const authUrl = `${magentoUrl.replace(/\/rest$/, "")}/rest/V1/integration/admin/token`;
      console.log(`Authenticating at: ${authUrl}`);
      const tokenResponse = await fetch(authUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: adminUser, password: adminPass })
      })

      if (!tokenResponse.ok) {
        throw new Error('Falha na autenticação com o Magento.');
      }
      return await tokenResponse.json();
    };

    if (config.magento_access_token) {
      token = config.magento_access_token;
      console.log("Using stored Magento integration token.");
    } else {
      token = await fetchAdminToken();
    }


    const returningCache = new Map<string, boolean>();
    async function checkIsReturning(email: string, customerId?: string) {
      if (!email && !customerId) return false;
      const cacheKey = email || `id:${customerId}`;
      if (returningCache.has(cacheKey)) return returningCache.get(cacheKey)!;
      // Os pedidos já estão no banco: perguntar ao Magento por cliente era o que mais demorava.
      if (!email) return false;
      const { data } = await supabase.from('magento_orders').select('id').ilike('customer_email', email.replace(/[\\%_]/g, '\\$&')).in('status', ['complete', 'processing']).limit(1);
      const result = !!data?.length;
      returningCache.set(cacheKey, result);
      return result;
    }

    // 1. Fetch Active Quotes (Carts) - Direct API V1/carts/search
    // Required search criteria: is_active = 1 AND items_count > 0
    const quoteCriteria = new URLSearchParams({
      'searchCriteria[filter_groups][0][filters][0][field]': 'is_active',
      'searchCriteria[filter_groups][0][filters][0][value]': '1',
      'searchCriteria[filter_groups][0][filters][0][condition_type]': 'eq',
      'searchCriteria[filter_groups][1][filters][0][field]': 'items_count',
      'searchCriteria[filter_groups][1][filters][0][value]': '0',
      'searchCriteria[filter_groups][1][filters][0][condition_type]': 'gt',
      'searchCriteria[sortOrders][0][field]': 'updated_at',
      'searchCriteria[sortOrders][0][direction]': 'DESC',
      'searchCriteria[pageSize]': '120'
    })
    // Só carrinho com e-mail serve para contato: sem este filtro, visitantes anônimos ocupam a página inteira.
    const withEmail = new URLSearchParams(quoteCriteria)
    withEmail.set('searchCriteria[filter_groups][2][filters][0][field]', 'customer_email')
    withEmail.set('searchCriteria[filter_groups][2][filters][0][value]', '1')
    withEmail.set('searchCriteria[filter_groups][2][filters][0][condition_type]', 'notnull')
    
    console.log(`Fetching quotes from: ${magentoUrl}/V1/carts/search?${quoteCriteria.toString()}`);
    
    const fetchQuotes = async (tk: string) => {
      const headers = { 'Authorization': `Bearer ${tk}`, 'Content-Type': 'application/json' };
      const resp = await fetch(`${magentoUrl}/V1/carts/search?${withEmail.toString()}`, { headers });
      if (resp.ok || resp.status === 401 || resp.status === 403) return resp;
      await resp.text();
      return await fetch(`${magentoUrl}/V1/carts/search?${quoteCriteria.toString()}`, { headers });
    }

    let quotesResponse = await fetchQuotes(token)

    // Admin token fallback if initial token (integration) fails
    if (!quotesResponse.ok && hasAdminCreds && (quotesResponse.status === 401 || quotesResponse.status === 403)) {
      try {
        console.warn("Quotes fetch unauthorized with integration token. Trying with fresh admin token...");
        const adminToken = await fetchAdminToken();
        if (adminToken) {
          quotesResponse = await fetchQuotes(adminToken);
          if (quotesResponse.ok) token = adminToken;
        }
      } catch (e) {
        console.error("Admin token fallback failed:", (e as Error).message);
      }
    }

    let quotesWarning: string | null = null;
    let quotesData: any = { items: [] };
    if (!quotesResponse.ok) {
      const err = await quotesResponse.text();
      console.error("Magento Quotes API error:", err);
      const denied = quotesResponse.status === 401 || quotesResponse.status === 403;
      quotesWarning = `Carrinhos não atualizados: ${denied ? 'o acesso do Magento não tem permissão para ler carrinhos (Magento_Cart::manage)' : `o Magento respondeu erro ${quotesResponse.status}`}. Os pedidos seguem normais. Detalhe: ${err.slice(0, 160)}`;
    } else {
      quotesData = await quotesResponse.json();
    }

    const quotes = quotesData.items || [];
    
    console.log(`Found ${quotes.length} quotes in Magento.`);

    
    // Orçamento de tempo: pedidos/carrinhos demais estouravam o limite do servidor (resposta 504/546 sem corpo,
    // que a tela mostrava como "non-2xx"). Ao esgotar, devolve o que já sincronizou e avisa.
    // Conta desde a chegada do pedido: o servidor derruba a função perto de 60 s, sem gravar a situação.
    const BUDGET_MS = 38000
    let partial = false
    const outOfTime = () => { if (Date.now() - startedAt > BUDGET_MS) { partial = true; return true } return false }

    const owners = await loadCartOwners(supabase), draws: Draw[] = []
    const syncedResults: any[] = []
    let quotesKept = 0, quotesSaved = 0, noContact = 0, writeErrors = 0, writeError = ''; // gravação recusada não pode passar por sincronização concluída

    // Run tasks with limited concurrency to stay inside the worker resource budget
    async function runPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
      let idx = 0;
      const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
        while (idx < items.length) {
          const current = items[idx++];
          try { await worker(current); } catch (e) { console.error(e); }
        }
      });
      await Promise.all(runners);
    }

    // O que já está gravado, de uma vez: carrinho igual não gasta consulta no Magento e sobra tempo para os novos.
    const saved = new Map<string, any>()
    if (quotes.length) {
      const { data: rows } = await supabase.from('abandoned_carts').select('magento_quote_id,customer_email,assigned_seller_id,total_value,items_count,updated_at,recovered_at').in('magento_quote_id', quotes.map((q: any) => String(q.id)))
      for (const x of rows || []) saved.set(String(x.magento_quote_id), x)
    }

    // Consulta lenta ou recusada não derruba o carrinho: segue com o que já se sabe dele.
    const ask = (url: string, ms = 8000): Promise<Response> => fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' } }).catch((e) => new Response(String(e?.message || e), { status: 504 }))

    // Process Quotes
    await runPool(quotes || [], 8, async (quote: any) => {
      if (outOfTime()) return
      {
        const person = cartPerson(quote), customerId = person.id, existing = saved.get(String(quote.id));
        let customerEmail = person.email, customerName = person.name, phone = person.phone;
        
        // Sem e-mail e sem cadastro não há com quem falar.
        if (!customerEmail && !customerId) { noContact++; return; }
        let total = cartValue(quote);
        if (total > 0 && existing?.customer_email && (existing.assigned_seller_id || !owners.sellers.length) && sameCart(existing, { total_value: total, items_count: quote.items_count, updated_at: quote.updated_at })) { quotesKept++; return }

        // A lista já costuma trazer e-mail e telefone; só pergunta de novo o que faltar.
        if (customerEmail && phone) { /* completo */ }
        else if (customerId) {
          const custRes = await ask(`${magentoUrl}/V1/customers/${customerId}`)
          if (custRes.ok) {
            const custData = await custRes.json()
            customerName = `${custData.firstname || ''} ${custData.lastname || ''}`.trim() || customerName
            customerEmail = custData.email || customerEmail
            if (custData.addresses?.length > 0) {
              const mainAddr = custData.addresses.find((a: any) => a.default_billing || a.default_shipping) || custData.addresses[0]
              phone = mainAddr.telephone || phone
            }
          }
        } else {
          const addrRes = await ask(`${magentoUrl}/V1/carts/${quote.id}/billing-address`)
          if (addrRes.ok) {
            const addrData = await addrRes.json()
            phone = addrData.telephone || phone
            customerEmail = addrData.email || customerEmail
            if (!customerName) customerName = `${addrData.firstname || ''} ${addrData.lastname || ''}`.trim()
          }
        }

        if (!customerEmail) {
          noContact++;
          return;
        }
        // Itens sem preço na lista: pergunta o total do carrinho.
        if (!total) {
          const sum = await ask(`${magentoUrl}/V1/carts/${quote.id}/totals`)
          if (sum.ok) total = Number((await sum.json())?.grand_total) || 0
          else await sum.text()
        }
        const isReturning = await checkIsReturning(customerEmail, customerId || undefined)

        const cartData = {
          magento_quote_id: quote.id.toString(),
          magento_customer_id: customerId,
          customer_email: customerEmail,
          customer_name: customerName || (customerId ? 'Cliente Registrado' : 'Visitante'),
          phone: phone,
          total_value: total,
          items_count: quote.items_count,
          items: quote.items?.map((item: any) => ({ sku: item.sku, name: item.name, price: item.price, qty: item.qty || 0 })),
          updated_at: quote.updated_at,
          synced_at: new Date().toISOString(),
          source_type: 'quote',
          is_returning: isReturning,
          // Mexeu no carrinho depois da compra: é uma nova intenção, volta para a lista.
          ...(existing?.recovered_at && magentoTime(quote.updated_at) > magentoTime(existing.recovered_at) + 3600_000 ? { recovered_at: null, recovered_value: null } : {})
        }
        
        const owner = existing?.assigned_seller_id ? null : await pickOwner(supabase, owners, customerEmail)
        if (owner) (cartData as any).assigned_seller_id = owner.id
        
        // Regravar carrinho igual é trabalho à toa, e onde o banco ainda carimba a hora da gravação apagaria há quanto tempo ele está parado.
        if (!(cartData as any).assigned_seller_id && sameCart(existing, cartData)) { quotesKept++; return }
        const { data, error } = await supabase.from('abandoned_carts').upsert(cartData, { onConflict: 'magento_quote_id' }).select().single()
        if (!error) { quotesSaved++; syncedResults.push(data); if (owner?.drawn && data?.id && !data.recovered_at) draws.push({ cart: data.id, user: owner.id, value: Number(data.total_value) || 0 }) }
        else { writeErrors++; writeError ||= error.message }
      }
    })

    // Carrinho deixado de lado em silêncio parecia lista completa: a situação conta cada motivo.
    if (!quotesWarning && quotes.length && noContact === quotes.length) quotesWarning = `O Magento devolveu ${quotes.length} carrinhos, mas nenhum com e-mail ou cadastro do cliente.`
    // Quem já comprou sai das listas, e a venda aparece no resultado.
    let bought: number | null = null
    try { bought = await markBought(supabase) } catch (e) { console.error('Compras não marcadas nos carrinhos:', (e as Error)?.message || e) }
    // Só com folga de tempo: o aviso da manhã repete estas duas etapas do registro.
    if (Date.now() - startedAt < 30000) {
      try { draws.push(...await assignLoose(supabase, owners)) } catch (e) { console.error('Carrinhos sem vendedor:', (e as Error)?.message || e) }
      // Primeiro registra quem já falou com o cliente; só então o carrinho sem contato pode passar adiante.
      try { await saveAutoContacts(supabase); await passCarts(supabase, owners) } catch (e) { console.error('Contatos automáticos e repasse:', (e as Error)?.message || e) }
    }
    try { await saveDraws(supabase, draws) } catch (e) { console.error('Sorteio não registrado:', (e as Error)?.message || e) }
    // A tela de recuperação mostra quando os carrinhos entraram pela última vez e o motivo de uma falha.
    await supabase.from('system_settings').upsert({ key: 'magento_carts_status', value: JSON.stringify({ at: new Date().toISOString(), ok: !quotesWarning, found: quotes.length, saved: quotesSaved, kept: quotesKept, no_contact: noContact, bought, partial, write_errors: writeErrors, error: quotesWarning || writeError || '' }) }, { onConflict: 'key' })

    // 2. Fetch Orders - Period support
    const { startDate, endDate, syncOrders } = await req.json().catch(() => ({}));
    
    let orders: any[] = [];
    if (syncOrders !== false && !outOfTime()) {
      const orderCriteria = new URLSearchParams({
        'searchCriteria[sortOrders][0][field]': 'created_at',
        'searchCriteria[sortOrders][0][direction]': 'DESC',
        'searchCriteria[pageSize]': '200'
      });

      let groupIdx = 0;
      if (startDate) {
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][field]`, 'created_at');
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][value]`, startDate);
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][condition_type]`, 'gteq');
        groupIdx++;
      }
      if (endDate) {
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][field]`, 'created_at');
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][value]`, /^\d{4}-\d{2}-\d{2}$/.test(String(endDate)) ? `${endDate} 23:59:59` : endDate); // inclui o último dia inteiro
        orderCriteria.append(`searchCriteria[filter_groups][${groupIdx}][filters][0][condition_type]`, 'lteq');
        groupIdx++;
      }
      
      console.log(`Fetching orders from: ${magentoUrl}/V1/orders?${orderCriteria.toString()}`);
      const ordersResponse = await ask(`${magentoUrl}/V1/orders?${orderCriteria.toString()}`, 15000);

      if (ordersResponse.ok) {
        const ordersData = await ordersResponse.json();
        orders = ordersData.items || [];
      } else {
        const err = await ordersResponse.text();
        console.error("Magento Orders API error:", err);
      }
    }

    // Process Orders
    await runPool(orders || [], 8, async (order: any) => {
      if (outOfTime()) return
      {
        const isPending = order.status === 'pending' || order.status === 'pending_payment';
        const isCanceled = order.status === 'canceled';
        const isComplete = order.status === 'complete' || order.status === 'processing';
        
        // If it's a period sync, we might want to store complete orders as well for BI
        // but the table abandoned_carts is specifically for abandoned/pending.
        // Let's keep it focused on non-complete for now unless it's a full BI sync.
        if (isComplete) return;


        const phone = order.billing_address?.telephone || order.shipping_address?.telephone || '';
        const customerName = `${order.customer_firstname || order.billing_address?.firstname || ''} ${order.customer_lastname || order.billing_address?.lastname || ''}`.trim();
        const customerEmail = order.customer_email || order.billing_address?.email;

        if (!customerEmail && !phone) return;
        const isReturning = await checkIsReturning(customerEmail, order.customer_id?.toString())

        const orderData = {
          magento_quote_id: `ord-${order.increment_id || order.entity_id}`,
          magento_customer_id: order.customer_id?.toString() || null,
          magento_order_id: order.increment_id || order.entity_id.toString(),
          customer_email: customerEmail,
          customer_name: customerName || 'Cliente',
          phone: phone,
          total_value: order.grand_total,
          items_count: order.total_item_count,
          items: order.items?.map((item: any) => ({ sku: item.sku, name: item.name, price: item.price, qty: item.qty_ordered || 0 })),
          updated_at: order.created_at, // Use created_at as reference for orders
          synced_at: new Date().toISOString(),
          source_type: 'order',
          order_status: order.status,
          is_returning: isReturning
        }

        const { data: existing } = await supabase.from('abandoned_carts').select('assigned_seller_id').eq('magento_quote_id', orderData.magento_quote_id).maybeSingle()
        if (!existing?.assigned_seller_id) { const id = await ownerForCart(supabase, owners, customerEmail); if (id) (orderData as any).assigned_seller_id = id }

        const { data, error } = await supabase.from('abandoned_carts').upsert(orderData, { onConflict: 'magento_quote_id' }).select().single()
        if (!error) syncedResults.push(data)
        else { writeErrors++; writeError ||= error.message }
      }
    })

    if (writeErrors) console.error(`Carrinhos/pedidos não gravados: ${writeErrors}. Primeiro erro: ${writeError}`)
    return new Response(JSON.stringify({ 
      message: 'Sincronização concluída.', 
      ordersCount: orders.length, 
      quotesCount: quotes.length,
      synced: syncedResults.length,
      partial,
      warning: partial
        ? `Tempo limite atingido: ${syncedResults.length} registros sincronizados. Rode de novo ou escolha um período menor.${quotesWarning ? ' ' + quotesWarning : ''}`
        : quotesWarning,
      writeErrors,
      writeError: writeError || undefined
    }), { headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: msg }), { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })
  }
})));
