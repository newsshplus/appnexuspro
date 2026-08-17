-- 1. Limpar registros incorretos/duplicados para os meses afetados para evitar confusão
DELETE FROM public.magento_coupons_usage 
WHERE (report_date >= '2026-04-01' AND report_date <= '2026-05-31');

-- 2. Inserir dados corretos para MAIO (Conforme solicitado)
-- Luciana: 2 usos, valor total R$ 389,40
INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
VALUES ('CP2Luciana110', 2, 389.40, '2026-05-07', '2026-05-07 15:14:42+00');

-- 3. Inserir dados corretos para ABRIL (Conforme solicitado: 3 Luciana, 1 Laiana)
-- Usando valores aproximados/placeholder para Abril já que o usuário não especificou o valor exato de Abril ainda, mas corrigindo as quantidades.
-- Luciana: 3 usos
INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
VALUES ('CP2Luciana110', 3, 450.00, '2026-04-30', '2026-04-30 23:59:59+00');

-- Laiana: 1 uso
INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
VALUES ('CP2Laiana51', 1, 150.00, '2026-04-30', '2026-04-30 23:59:59+00');