ALTER TABLE magento_orders 
ADD COLUMN IF NOT EXISTS payment_method TEXT,
ADD COLUMN IF NOT EXISTS source_platform TEXT;

-- Update existing records if possible or keep as null for future syncs
UPDATE magento_orders SET source_platform = 'Site' WHERE source_platform IS NULL;
