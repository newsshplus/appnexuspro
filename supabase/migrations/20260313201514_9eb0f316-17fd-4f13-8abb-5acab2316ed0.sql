
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS forma_pagto text DEFAULT '';
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS categoria text DEFAULT '';
ALTER TABLE public.sales_orders ADD COLUMN IF NOT EXISTS matriz_filial text DEFAULT '';
