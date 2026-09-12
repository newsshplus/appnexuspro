-- Drop existing policies to start fresh and avoid conflicts
DROP POLICY IF EXISTS "Enable read access for all authenticated users" ON system_settings;
DROP POLICY IF EXISTS "Enable insert access for all authenticated users" ON system_settings;
DROP POLICY IF EXISTS "Enable update access for all authenticated users" ON system_settings;
DROP POLICY IF EXISTS "Enable full access for authenticated users" ON system_settings;
DROP POLICY IF EXISTS "Permitir leitura para todos" ON system_settings;
DROP POLICY IF EXISTS "Permitir atualização para admins" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated users to read system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated users to insert system_settings" ON system_settings;
DROP POLICY IF EXISTS "Allow authenticated users to update system_settings" ON system_settings;

-- Ensure RLS is enabled
ALTER TABLE system_settings ENABLE ROW LEVEL SECURITY;

-- Create a single comprehensive policy for full access to authenticated users
CREATE POLICY "Enable full access for authenticated users"
ON system_settings
FOR ALL
TO authenticated
USING (true)
WITH CHECK (true);
