DELETE FROM seller_goals WHERE mes = 9 AND ano = 2026;
INSERT INTO seller_goals (vendedor, canal, mes, ano, meta_valor, meta_semanal, bonus_semanal) VALUES
('Carlos Monteiro', 'Tele Vendas', 9, 2026, 190000, 47500, 100),
('Carlos Monteiro', 'Amazon HF', 9, 2026, 30000, 7500, 100),
('Carlos Monteiro', 'Magazine Luiza HORUS', 9, 2026, 30000, 7500, 100),
('Carlos Monteiro', 'Mercado Livre HORUS', 9, 2026, 250000, 62500, 100),
('FABIO SCHICOVSKI RIBOSKI', 'Tele Vendas', 9, 2026, 230000, 57500, 100),
('JULIA SILVA DE SOUZA', 'Tele Vendas', 9, 2026, 150000, 37500, 100),
('JULIA SILVA DE SOUZA', 'Amazon HF', 9, 2026, 25000, 6250, 100),
('JULIA SILVA DE SOUZA', 'Mercado Livre HORUS', 9, 2026, 200000, 50000, 100),
('NATHAN ARAUJO MACHADO', 'Tele Vendas', 9, 2026, 180000, 45000, 100),
('LEONARDO IGLESIAS', 'Tele Vendas', 9, 2026, 170000, 42500, 100),
('PEDRO PAULO SIVIRINO', 'Tele Vendas', 9, 2026, 160000, 40000, 100),
('HF', 'Tele Vendas', 9, 2026, 120000, 30000, 100);

-- Verificar resultado
SELECT vendedor, canal, meta_valor FROM seller_goals WHERE mes = 9 AND ano = 2026 ORDER BY meta_valor DESC;