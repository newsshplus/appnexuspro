import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(withAuth("user", async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    const userAuthHeader = req.headers.get('Authorization')!

    const supabaseClient = createClient(
      supabaseUrl,
      Deno.env.get('SUPABASE_ANON_KEY') ?? '',
      { global: { headers: { Authorization: userAuthHeader } } }
    )

    // Admin client for bypass RLS on logging and integration fetching if needed
    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey)

    const { data: { user }, error: authError } = await supabaseClient.auth.getUser()
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      })
    }

    const { action, integration_id, integration: tempIntegration } = await req.json()

    if (action === 'test') {
      const integration = tempIntegration;
      console.log(`Testing connection to ${integration.store_url} (${integration.platform})`);
      
      // Basic URL validation
      try {
        new URL(integration.store_url);
      } catch (e) {
        return new Response(JSON.stringify({ success: false, message: 'URL inválida' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        })
      }

      // Mocking a successful connection test
      // In a real implementation, we would call the WooCommerce/Magento API here
      await new Promise(resolve => setTimeout(resolve, 1500));

      return new Response(JSON.stringify({ 
        success: true, 
        message: 'Conexão simulada com sucesso para ' + integration.platform 
      }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 200,
      })
    }

    if (action === 'sync') {
      if (!integration_id) throw new Error('integration_id is required');

      // Fetch integration details - use admin to ensure we can see it during sync
      const { data: integration, error: intError } = await supabaseAdmin
        .from('ecommerce_integrations')
        .select('*')
        .eq('id', integration_id)
        .single()

      if (intError || !integration) {
        console.error('Integration error:', intError);
        throw new Error('Integração não encontrada ou erro de acesso.');
      }

      // Create log entry: In Progress - use admin client to bypass RLS for system logs
      const { data: log, error: logError } = await supabaseAdmin
        .from('ecommerce_sync_logs')
        .insert({
          integration_id,
          status: 'in_progress',
          message: 'Iniciando sincronização de produtos e estoque...'
        })
        .select()
        .single()

      if (logError || !log) {
        console.error('Log creation error:', logError);
        // We continue even if log creation fails, but we'll need to handle 'log' being null
      }

      try {
        console.log(`Syncing ${integration.store_url}...`);
        
        console.log(`Syncing products and inventory from Magento: ${integration.store_url}...`);
        
        // Use the existing magento-products logic to fetch real data
        console.log("Calling magento-products with fetchAll: true");
        let productsSynced = 0;
        let productsUpdated = 0;
        let syncWarning: string | null = null;

        try {
          const { data: healthData, error: productsError } = await supabaseAdmin.functions.invoke("magento-products", {
            body: { fetchAll: true, pageSize: 1000 },
          });

          if (productsError) {
            syncWarning = `Aviso: magento-products retornou erro: ${productsError.message || productsError}`;
            console.warn(syncWarning);
          } else if (healthData?.skipped) {
            syncWarning = healthData.message || "Integração Magento não configurada.";
            console.warn(syncWarning);
          } else if (healthData?.products && healthData.products.length > 0) {
            productsSynced = healthData.products.length;
            console.log(`Upserting ${healthData.products.length} products into magento_inventory...`);
            const inventoryData = healthData.products.map((p: any) => ({
              sku: p.sku,
              qty: p.stock ?? 0,
              product_name: p.name || 'Sem nome',
              is_in_stock: p.is_in_stock ?? false,
              updated_at: new Date().toISOString()
            }));

            const batchSize = 500;
            for (let i = 0; i < inventoryData.length; i += batchSize) {
              const batch = inventoryData.slice(i, i + batchSize);
              const { error: upsertError } = await supabaseAdmin
                .from('magento_inventory')
                .upsert(batch, { onConflict: 'sku' });
              if (upsertError) {
                console.error(`Error upserting batch ${i}:`, upsertError);
              } else {
                productsUpdated += batch.length;
              }
            }
          }
        } catch (innerErr: any) {
          syncWarning = `Erro ao buscar produtos: ${innerErr.message}`;
          console.error(syncWarning);
        }

        const syncMessage = syncWarning
          ? `Sincronização parcial. ${productsSynced} produtos. Aviso: ${syncWarning}`
          : `Sincronização concluída com sucesso. ${productsSynced} produtos processados.`;

        // Update log to success
        if (log) {
          await supabaseAdmin
            .from('ecommerce_sync_logs')
            .update({
              status: syncWarning ? 'warning' : 'success',
              message: syncMessage,
              products_synced: productsSynced,
              products_updated: productsUpdated,
            })
            .eq('id', log.id)
        }

        // Update integration last_sync_at
        await supabaseAdmin
          .from('ecommerce_integrations')
          .update({ last_sync_at: new Date().toISOString() })
          .eq('id', integration_id)

        return new Response(JSON.stringify({
          success: true,
          products_synced: productsSynced,
          products_updated: productsUpdated,
          warning: syncWarning,
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          status: 200,
        })

      } catch (syncError: any) {
        if (log) {
          await supabaseAdmin
            .from('ecommerce_sync_logs')
            .update({
              status: 'error',
              message: `Erro durante a sincronização: ${syncError.message}`
            })
            .eq('id', log.id)
        }

        throw syncError;
      }
    }

    return new Response(JSON.stringify({ error: 'Action not supported' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })

  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
}));