import pg from 'pg';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

const { Pool } = pg;

async function setup() {
  console.log('=== NexusPro Local Setup ===\n');

  // 1. Connect to PostgreSQL
  const pool = new Pool({
    host: 'localhost',
    port: 5433,
    database: 'postgres',
    user: 'postgres',
    password: 'postgres',
  });

  try {
    // 2. Create database if not exists (UTF8!)
    const dbCheck = await pool.query("SELECT 1 FROM pg_database WHERE datname = 'nexuspro_local'");
    if (dbCheck.rows.length === 0) {
      console.log('Creating database nexuspro_local (UTF8)...');
      await pool.query(`CREATE DATABASE nexuspro_local TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`);
      console.log('Database created!');
    } else {
      const enc = await pool.query(
        "SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = 'nexuspro_local'"
      );
      const current = enc.rows[0]?.enc;
      console.log(`Database nexuspro_local already exists. Encoding: ${current}`);
      if (current && current.toUpperCase() !== 'UTF8') {
        console.log('WARNING: database encoding is not UTF8. Recreate it manually with:');
        console.log("  CREATE DATABASE nexuspro_local TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C';");
      }
    }
  } catch (err) {
    console.error('Database creation error:', err.message);
  } finally {
    await pool.end();
  }

  // 3. Connect to nexuspro_local and run schema
  const appPool = new Pool({
    host: 'localhost',
    port: 5433,
    database: 'nexuspro_local',
    user: 'postgres',
    password: 'postgres',
  });

  try {
    console.log('\nRunning schema.sql...');
    const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
    await appPool.query(schema);
    console.log('Schema applied successfully!');
  } catch (err) {
    console.error('Schema error:', err.message);
  } finally {
    await appPool.end();
  }

  console.log('\n=== Setup Complete ===');
  console.log('Now run: cd local-server && npm start');
}

setup().catch(console.error);
