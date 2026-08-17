
-- Create temp table with unique records
CREATE TEMP TABLE freight_keep AS
SELECT DISTINCT ON (numero_nf, empresa) *
FROM freight_records
ORDER BY numero_nf, empresa, created_at ASC;

-- Truncate both tables (cascade)
TRUNCATE freight_records CASCADE;

-- Reinsert unique records
INSERT INTO freight_records SELECT * FROM freight_keep;

DROP TABLE freight_keep;
