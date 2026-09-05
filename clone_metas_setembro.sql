DELETE FROM seller_goals WHERE mes = 9 AND ano = 2026;
INSERT INTO seller_goals (vendedor, canal, mes, ano, meta_valor, meta_semanal, bonus_semanal)
SELECT vendedor, canal, 9, 2026, meta_valor, meta_semanal, bonus_semanal
FROM seller_goals WHERE mes = 8 AND ano = 2026;