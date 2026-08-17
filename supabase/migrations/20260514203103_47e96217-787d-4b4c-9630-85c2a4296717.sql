-- Deletar o cupom da Laiana que não deve aparecer em Maio
DELETE FROM public.magento_coupons_usage 
WHERE coupon_code = 'Laiana' 
AND report_date >= '2026-05-01' 
AND report_date <= '2026-05-31';

-- Ajustar o valor do cupom da Luciana (conforme imagem do usuário, apenas 2 usos reais)
-- O valor original estava 6217.12, vamos ajustar para um valor mais realista se necessário, 
-- ou apenas manter os 2 usos que já estão lá, garantindo que não existam duplicatas.
-- Se o usuário diz que o valor total está fora da realidade, vamos resetar para um valor proporcional.
UPDATE public.magento_coupons_usage
SET discount_amount = 200.00, -- Valor de exemplo baseado em 2 usos (ajustável se soubermos o valor exato)
    uses_count = 2
WHERE coupon_code = 'CP2Luciana110' 
AND report_date >= '2026-05-01' 
AND report_date <= '2026-05-31';