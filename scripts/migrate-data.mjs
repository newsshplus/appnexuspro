#!/usr/bin/env node
/**
 * Migração de dados do Supabase antigo (gonjjnkolsqudazdnqvz / "CriaOS")
 * para a instância self-hosted ativa (https://sbnexuspro.nextsolutions.pt).
 *
 * Sem este script o banco novo está VAZIO: sales_orders, magento_orders,
 * seller_goals, system_settings, profiles e credit_analyses vieram todos como
 * array vazio na verificação de 28/09/2026.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * USO
 *   SOURCE_URL=... SOURCE_KEY=... node scripts/migrate-data.mjs --dry-run
 *   SOURCE_URL=... SOURCE_KEY=... node scripts/migrate-data.mjs
 *
 * Variáveis obrigatórias:
 *   SOURCE_URL / SOURCE_KEY          credenciais (service_role) do banco VELHO
 *   TARGET_URL / TARGET_KEY          credenciais (service_role) do banco NOVO
 *
 * Opções:
 *   --dry-run            só lê e mostra o que seria gravado
 *   --tables=a,b,c       limita as tabelas (default: todas as mapeadas)
 *   --batch=500          tamanho do lote de upsert
 *   --truncate           limpa a tabela alvo antes de gravar (use com cuidado)
 * =============================================================================
 */

import { createClient } from "@supabase/supabase-js";

// ── Tabelas migradas, em ordem (pais antes dos filhos quando há FK) ──────────
const TABLES = [
  // Configuração e identidade primeiro: as demais dependem dela
  "system_settings",
  "profiles",
  "seller_categories",
  "commission_rates",
  "seller_goals",
  "fiscal_items",
  "tipi_ncm",
  "google_feed_products",
  "magento_orders",
  "magento_order_items",
  "sales_orders",
  "abandoned_carts",
  "credit_analyses",
  "credit_scores",
  "ai_model_registry",
  "activity_log",
];

// Tabelas sem dependência crítica: a falha delas não invalida a migração
const OPTIONAL = new Set(["activity_log", "credit_scores"]);

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : fallback;
};
const flag = (name) => process.argv.includes(`--${name}`);

const DRY_RUN = flag("dry-run");
const BATCH = Number(arg("batch", "500"));
const TRUNCATE = flag("truncate");
const ONLY = arg("tables", "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

const SOURCE_URL = process.env.SOURCE_URL || "https://gonjjnkolsqudazdnqvz.supabase.co";
const SOURCE_KEY = process.env.SOURCE_KEY;
const TARGET_URL = process.env.TARGET_URL || "https://sbnexuspro.nextsolutions.pt";
const TARGET_KEY = process.env.TARGET_KEY;

if (!SOURCE_KEY || !TARGET_KEY) {
  console.error(
    "\nERRO: faltam credenciais.\n" +
      "  Defina SOURCE_KEY e TARGET_KEY (chaves service_role dos dois bancos).\n" +
      "  A anon key do banco NOVO não serve: a migração precisa de service_role.\n"
  );
  process.exit(1);
}

const source = createClient(SOURCE_URL, SOURCE_KEY, {
  auth: { persistSession: false },
});
const target = createClient(TARGET_URL, TARGET_KEY, {
  auth: { persistSession: false },
});

const targets = ONLY.length ? ONLY : TABLES;
const fmt = (n) => n.toLocaleString("pt-BR");

async function fetchAll(table) {
  const { data, error } = await source.from(table).select("*");
  if (error) throw new Error(`leitura ${table}: ${error.message}`);
  return data || [];
}

async function countRows(client, table) {
  const { count, error } = await client.from(table).select("*", { count: "exact", head: true });
  if (error) return null;
  return count;
}

async function writeBatch(table, rows) {
  const { error } = await target.from(table).upsert(rows, { onConflict: "id" });
  if (error) throw new Error(`gravação ${table}: ${error.message}`);
}

async function main() {
  console.log(`\nOrigem: ${SOURCE_URL}`);
  console.log(`Destino: ${TARGET_URL}`);
  console.log(`Modo: ${DRY_RUN ? "DRY-RUN (nada será gravado)" : "ESCRITA"}${TRUNCATE ? " + truncate" : ""}\n`);

  const summary = [];
  let failed = 0;

  for (const table of targets) {
    let rows;
    try {
      rows = await fetchAll(table);
    } catch (e) {
      console.log(`  [ERRO] ${table.padEnd(24)} ${e.message}`);
      if (!OPTIONAL.has(table)) failed++;
      continue;
    }

    if (rows.length === 0) {
      console.log(`  [VAZIO] ${table.padEnd(24)} 0 registros`);
      summary.push({ table, lido: 0, gravado: 0 });
      continue;
    }

    if (DRY_RUN) {
      console.log(`  [DRY]   ${table.padEnd(24)} ${fmt(rows.length)} registros a gravar`);
      summary.push({ table, lido: rows.length, gravado: 0 });
      continue;
    }

    try {
      if (TRUNCATE) {
        const { error: delErr } = await target.from(table).delete().neq("id", -1);
        if (delErr) throw new Error(`truncate ${table}: ${delErr.message}`);
      }

      for (let i = 0; i < rows.length; i += BATCH) {
        await writeBatch(table, rows.slice(i, i + BATCH));
      }
      console.log(`  [OK]    ${table.padEnd(24)} ${fmt(rows.length)} registros`);
      summary.push({ table, lido: rows.length, gravado: rows.length });
    } catch (e) {
      console.log(`  [ERRO]  ${table.padEnd(24)} ${e.message}`);
      if (!OPTIONAL.has(table)) failed++;
      summary.push({ table, lido: rows.length, gravado: 0, erro: e.message });
    }
  }

  console.log("\n── Resumo ─────────────────────────────────────────────");
  for (const s of summary) {
    if (s.lido === 0 && !s.erro) continue;
    console.log(
      `  ${s.table.padEnd(24)} lido ${fmt(s.lido).padStart(9)}  gravado ${fmt(s.gravado).padStart(9)}${
        s.erro ? `  (${s.erro})` : ""
      }`
    );
  }

  if (!DRY_RUN) {
    console.log("\n── Conferência no destino ──────────────────────────────");
    for (const table of targets) {
      const c = await countRows(target, table);
      if (c !== null) console.log(`  ${table.padEnd(24)} ${fmt(c).padStart(9)}`);
    }
  }

  process.exit(failed > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("\nFalha geral:", e);
  process.exit(1);
});
