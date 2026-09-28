#!/usr/bin/env node
/**
 * Corrige/insere o pedido #37490 (NF 37490 / Magento 200058511) no banco ativo.
 *
 * Cliente ....... Gerson Pedro dos Santos  (código 50372)
 * Vendedora .... LEONARDO IGLESIAS
 * Data ......... 25/09/2026 01:00:00
 * Empresa ...... HF
 * Categoria .... Tele Vendas
 * Cidade ....... Serra/ES
 * Pagamento .... CARTÃO CREDITO HF
 * Frete ........ CIF  →  R$ 122,91
 * Total ........ R$ 1.516,65   (sem frete: R$ 1.516,65)
 * Magento ...... increment_id 200058511
 *
 * Uso:
 *   TARGET_KEY=<service_role> node scripts/fix-order-37490.mjs --dry-run
 *   TARGET_KEY=<service_role> node scripts/fix-order-37490.mjs
 * =============================================================================
 */
import { createClient } from "@supabase/supabase-js";

const DRY_RUN = process.argv.includes("--dry-run");
const TARGET_URL = process.env.TARGET_URL || "https://sbnexuspro.nextsolutions.pt";
const TARGET_KEY = process.env.TARGET_KEY;

if (!TARGET_KEY) {
  console.error("ERRO: defina TARGET_KEY (service_role do banco ativo).");
  process.exit(1);
}

const db = createClient(TARGET_URL, TARGET_KEY, { auth: { persistSession: false } });

const BRL = (n) => n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const payload = {
  numero_pedido: "37490",
  nf_numero: "37490",
  magento_order_id: "200058511",
  requisicao_parceiro: "200058511",
  cliente_nome: "Gerson Pedro dos Santos",
  cliente_codigo: "50372",
  vendedora: "LEONARDO IGLESIAS",
  data_pedido: "2026-09-25T01:00:00",
  empresa: "HF",
  categoria: "Tele Vendas",
  canal: "Tele Vendas",
  cidade: "Serra",
  uf: "ES",
  forma_pagamento: "CARTÃO CREDITO HF",
  tipo_frete: "CIF",
  valor_total: 1516.65,
  valor_sem_frete: 1516.65,
  valor_frete: 122.91,
  quantidade_itens: 1,
  status: "Faturada",
};

async function main() {
  console.log(`\nDestino: ${TARGET_URL}`);
  console.log(`Modo: ${DRY_RUN ? "DRY-RUN" : "ESCRITA"}\n`);
  console.log("── Dados que serão gravados ───────────────────────────");
  for (const [k, v] of Object.entries(payload)) {
    console.log(`  ${k.padEnd(20)} ${typeof v === "number" ? `R$ ${BRL(v)}` : v}`);
  }
  console.log("──────────────────────────────────────────────────────\n");

  const { data: existing, error: readErr } = await db
    .from("sales_orders")
    .select("*")
    .eq("numero_pedido", payload.numero_pedido)
    .maybeSingle();

  if (readErr) {
    console.error("Erro ao ler sales_orders:", readErr.message);
    process.exit(1);
  }

  console.log(existing ? "Pedido já existe — será atualizado (upsert)." : "Pedido não existe — será inserido.");

  if (DRY_RUN) {
    const { data: mag, error: magErr } = await db
      .from("magento_orders")
      .select("increment_id, entity_id, status, total_amount")
      .eq("increment_id", "200058511")
      .maybeSingle();
    if (magErr) console.log("magento_orders:", magErr.message);
    else if (mag) console.log("Vínculo Magento encontrado:", mag);
    else console.log("Sem registro em magento_orders para 200058511 (o painel laranja busca ao vivo).");
    return;
  }

  const { data, error } = await db
    .from("sales_orders")
    .upsert(payload, { onConflict: "numero_pedido" })
    .select()
    .single();

  if (error) {
    console.error("Erro ao gravar:", error.message);
    process.exit(1);
  }

  console.log("Pedido gravado com sucesso:");
  console.log(`  id           ${data.id}`);
  console.log(`  numero_pedido ${data.numero_pedido}`);
  console.log(`  total        R$ ${BRL(data.valor_total)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
