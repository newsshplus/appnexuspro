-- 1. Limpar registros de Abril para CP2Laiana51 e CP2Luciana110
DELETE FROM public.magento_coupons_usage 
WHERE (coupon_code IN ('CP2Laiana51', 'CP2Luciana110'))
AND report_date >= '2026-04-01' AND report_date <= '2026-04-30';

-- 2. Inserir CP2Laiana51 (Abril)
-- Pedido: subtotal 11646.40, total 10272.12 -> Desconto: 1374.28
INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
VALUES ('CP2Laiana51', 1, 1374.28, '2026-04-23', '2026-04-23 13:40:25+00');

-- 3. Inserir CP2Luciana110 (Abril)
-- Pedido 1: subtotal 4198.89, total 3703.42 -> Desconto: 495.47
-- Pedido 2: subtotal 8397.78, total 7406.84 -> Desconto: 990.94
-- O usuário mencionou 3 usos para Luciana em Abril. 
-- Total Desconto (2 identificados): 495.47 + 990.94 = 1486.41
INSERT INTO public.magento_coupons_usage (coupon_code, uses_count, discount_amount, report_date, last_used_at)
VALUES ('CP2Luciana110', 3, 1486.41, '2026-04-23', '2026-04-23 19:29:00+00');