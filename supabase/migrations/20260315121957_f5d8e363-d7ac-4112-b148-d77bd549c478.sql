-- Update valor_frete and tipo_frete in sales_orders based on spreadsheet data
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'FOB' WHERE numero_pedido = '15304';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'FOB' WHERE numero_pedido = '15306';
UPDATE public.sales_orders SET valor_frete = 21.95, tipo_frete = 'CIF' WHERE numero_pedido = '15307';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15308';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15309';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15310';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15311';
UPDATE public.sales_orders SET valor_frete = 32.34, tipo_frete = 'CIF' WHERE numero_pedido = '15312';
UPDATE public.sales_orders SET valor_frete = 183.01, tipo_frete = 'CIF' WHERE numero_pedido = '15313';
UPDATE public.sales_orders SET valor_frete = 69.32, tipo_frete = 'CIF' WHERE numero_pedido = '15314';
UPDATE public.sales_orders SET valor_frete = 49.85, tipo_frete = 'CIF' WHERE numero_pedido = '15315';
UPDATE public.sales_orders SET valor_frete = 90.69, tipo_frete = 'CIF' WHERE numero_pedido = '15316';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15317';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15318';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'FOB' WHERE numero_pedido = '15319';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15320';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'CIF' WHERE numero_pedido = '15321';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'FOB' WHERE numero_pedido = '15322';
UPDATE public.sales_orders SET valor_frete = 171.37, tipo_frete = 'CIF' WHERE numero_pedido = '15323';
UPDATE public.sales_orders SET valor_frete = 0, tipo_frete = 'FOB' WHERE numero_pedido = '15324';

-- Also update freight_records to match
UPDATE public.freight_records SET valor_frete_cliente = 21.95, tipo_frete = 'CIF' WHERE numero_nf = '15307';
UPDATE public.freight_records SET valor_frete_cliente = 32.34, tipo_frete = 'CIF' WHERE numero_nf = '15312';
UPDATE public.freight_records SET valor_frete_cliente = 183.01, tipo_frete = 'CIF' WHERE numero_nf = '15313';
UPDATE public.freight_records SET valor_frete_cliente = 69.32, tipo_frete = 'CIF' WHERE numero_nf = '15314';
UPDATE public.freight_records SET valor_frete_cliente = 49.85, tipo_frete = 'CIF' WHERE numero_nf = '15315';
UPDATE public.freight_records SET valor_frete_cliente = 90.69, tipo_frete = 'CIF' WHERE numero_nf = '15316';
UPDATE public.freight_records SET valor_frete_cliente = 171.37, tipo_frete = 'CIF' WHERE numero_nf = '15323';
UPDATE public.freight_records SET tipo_frete = 'FOB' WHERE numero_nf = '15304';
UPDATE public.freight_records SET tipo_frete = 'FOB' WHERE numero_nf = '15306';
UPDATE public.freight_records SET tipo_frete = 'CIF' WHERE numero_nf IN ('15308','15309','15310','15311','15317','15318','15320','15321');
UPDATE public.freight_records SET tipo_frete = 'FOB' WHERE numero_nf IN ('15319','15322','15324');