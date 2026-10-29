import { ALLOWED_ORIGIN } from "../_shared/cors.ts";
import { withAuth } from "../_shared/guard.ts";
import { serve } from "https://deno.land/std@0.168.0/http/server.ts"
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'
import * as xlsx from 'https://esm.sh/xlsx@0.18.5'

const corsHeaders = {
  "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

serve(withAuth("user", async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  try {
    const body = await req.json()
    const { fileBase64, type } = body

    if (!fileBase64) {
      throw new Error('Nenhum arquivo recebido (fileBase64 vazio).')
    }

    // Decode base64 -> Uint8Array
    const binary = atob(fileBase64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)

    const workbook = xlsx.read(bytes, { type: 'array', cellDates: true })
    const sheetName = workbook.SheetNames[0]
    if (!sheetName) throw new Error('Planilha sem abas legíveis.')
    const sheet = workbook.Sheets[sheetName]
    const rows = xlsx.utils.sheet_to_json(sheet, { defval: null, raw: false }) as any[]

    if (!rows.length) {
      throw new Error('Planilha vazia ou sem linhas reconhecíveis.')
    }
    console.log(`Linhas lidas: ${rows.length}, colunas: ${Object.keys(rows[0] || {}).join(', ')}`)

    // AI Column Mapping
    const sampleRows = rows.slice(0, 5)
    const prompt = `Map these columns to a standardized schema for ${type}s. 
    Sample data: ${JSON.stringify(sampleRows)}
    
    Standard Schema for purchases:
    - purchase_date (YYYY-MM-DD)
    - supplier
    - sku
    - product_name
    - quantity_bought
    - unit_value_usd
    - exchange_rate_brl
    - total_value_brl
    
    Standard Schema for sales:
    - sale_date (YYYY-MM-DD)
    - sku
    - product_name
    - quantity_sold
    - unit_price_brl
    
    Return a JSON mapping object: { "original_column": "standard_column" }`

    const aiResponse = await fetch('https://ai.gateway.lovable.dev/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${Deno.env.get('LOVABLE_API_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'google/gemini-2.5-flash',
        messages: [{ role: 'system', content: 'You are a data mapper. Always reply with valid JSON only.' }, { role: 'user', content: prompt }],
        response_format: { type: 'json_object' }
      })
    })

    if (!aiResponse.ok) {
      const errText = await aiResponse.text()
      throw new Error(`AI Gateway ${aiResponse.status}: ${errText.slice(0, 300)}`)
    }

    const aiResult = await aiResponse.json()
    const content = aiResult?.choices?.[0]?.message?.content
    if (!content) {
      throw new Error('AI returned empty content: ' + JSON.stringify(aiResult).slice(0, 300))
    }
    const cleaned = content.replace(/```json\n?|\n?```/g, '').trim()
    const mapping = JSON.parse(cleaned)

    const DATE_FIELDS = new Set(['purchase_date', 'sale_date'])
    const INT_FIELDS = new Set(['quantity_bought', 'quantity_sold'])
    const NUM_FIELDS = new Set(['unit_value_usd', 'total_value_usd', 'taxes_usd', 'total_with_taxes_usd', 'exchange_rate_brl', 'total_value_brl', 'unit_cost_total_brl', 'unit_price_brl', 'total_price_brl'])
    const TEXT_FIELDS = new Set(['supplier', 'sku', 'product_name'])
    const ALLOWED = new Set([...DATE_FIELDS, ...INT_FIELDS, ...NUM_FIELDS, ...TEXT_FIELDS])

    function parseDate(v: any): string | null {
      if (v == null || v === '') return null
      if (v instanceof Date && !isNaN(v.getTime())) return v.toISOString().slice(0, 10)
      const s = String(v).trim()
      if (/%/.test(s)) return null
      const dmy = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/)
      if (dmy) {
        const [, d, m, y] = dmy
        let yr = parseInt(y); if (yr < 100) yr += 2000
        const dd = parseInt(d), mm = parseInt(m)
        if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null
        return `${yr}-${String(mm).padStart(2,'0')}-${String(dd).padStart(2,'0')}`
      }
      const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/)
      if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
      const d2 = new Date(s)
      return isNaN(d2.getTime()) ? null : d2.toISOString().slice(0, 10)
    }
    function parseNum(v: any): number | null {
      if (v == null || v === '') return null
      const s = String(v).replace(/[R$\s%]/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')
      const n = parseFloat(s)
      return isNaN(n) ? null : n
    }

    const skipped: any[] = []
    const processedRows = rows.map((row: any) => {
      const mappedRow: any = {}
      for (const [original, standard] of Object.entries(mapping)) {
        const key = standard as string
        if (!ALLOWED.has(key)) continue
        const raw = row[original as string]
        if (DATE_FIELDS.has(key)) mappedRow[key] = parseDate(raw)
        else if (INT_FIELDS.has(key)) { const n = parseNum(raw); mappedRow[key] = n == null ? null : Math.round(n) }
        else if (NUM_FIELDS.has(key)) mappedRow[key] = parseNum(raw)
        else mappedRow[key] = raw == null ? null : String(raw)
      }
      return mappedRow
    }).filter((r: any) => {
      const dateKey = type === 'purchase' ? 'purchase_date' : 'sale_date'
      const qtyKey = type === 'purchase' ? 'quantity_bought' : 'quantity_sold'
      if (!r[dateKey] || !r.sku) { skipped.push(r); return false }
      if (r[qtyKey] == null) r[qtyKey] = 0
      return true
    })

    console.log(`Linhas válidas: ${processedRows.length}, ignoradas: ${skipped.length}`)

    // Save to DB (Simplified logic)
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    )

    // Upsert products first, then insert transactions
    for (const row of processedRows) {
      if (row.sku) {
        await supabase.from('products').upsert({
          sku: String(row.sku),
          name: row.product_name || 'Product ' + row.sku
        })
      }
    }

    const { error: dbError } = await supabase.from(type === 'purchase' ? 'purchases' : 'sales').insert(processedRows)

    if (dbError) throw dbError

    return new Response(JSON.stringify({ success: true, count: processedRows.length, skipped: skipped.length }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: msg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    })
  }
}));