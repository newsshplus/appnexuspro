import express from 'express';
import cors from 'cors';
import pg from 'pg';

const { Pool } = pg;

const PORT = 54321;
const DB_CONFIG = {
  host: 'localhost',
  port: 5433,
  database: 'nexuspro_local',
  user: 'postgres',
  password: 'postgres',
};

const pool = new Pool(DB_CONFIG);
const app = express();
app.use(cors({ origin: '*' }));
app.use(express.json({ limit: '10mb' }));

// Health check
app.get('/', (_req, res) => res.json({ status: 'ok', message: 'NexusPro Local API' }));

// ============================================================
// Supabase PostgREST Emulator
// Format: GET/POST /rest/v1/{table}
// ============================================================

function parsePostgrestQuery(query) {
  const filters = [];
  const params = [];
  let paramIdx = 1;

  // SELECT (strip from CSV, handle quoted identifiers)
  const select = query.select
    ? query.select.split(',').map(c => c.trim().replace(/^"|"$/g, '')).filter(Boolean).join(', ')
    : '*';

  // Order
  const orderParts = [];
  if (query.order) {
    const parts = query.order.split(',');
    for (const part of parts) {
      const [col, ...rest] = part.split('.');
      const dir = rest.includes('desc') ? 'DESC' : 'ASC';
      if (rest.includes('nullsfirst')) {
        orderParts.push(`${col.replace(/^"|"$/g, '')} ${dir} NULLS FIRST`);
      } else if (rest.includes('nullslast')) {
        orderParts.push(`${col.replace(/^"|"$/g, '')} ${dir} NULLS LAST`);
      } else {
        orderParts.push(`${col.replace(/^"|"$/g, '')} ${dir}`);
      }
    }
  }

  // Range
  let limit = null;
  let offset = null;
  if (query.limit) limit = parseInt(query.limit);
  if (query.offset) offset = parseInt(query.offset);

  // Filters: eq, neq, gt, gte, lt, lte, like, ilike, in, is
  for (const [key, value] of Object.entries(query)) {
    if (['select', 'order', 'limit', 'offset'].includes(key)) continue;
    if (key.startsWith('accept') || key.startsWith('apikey') || key.startsWith('Authorization')) continue;
    if (typeof value !== 'string') continue;

    const match = value.match(/^(eq|neq|gt|gte|lt|lte|like|ilike|in|is)\.(.*)$/);
    if (match) {
      const [, op, val] = match;
      switch (op) {
        case 'eq':
          filters.push(`${key} = $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'neq':
          filters.push(`${key} != $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'gt':
          filters.push(`${key} > $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'gte':
          filters.push(`${key} >= $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'lt':
          filters.push(`${key} < $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'lte':
          filters.push(`${key} <= $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'like':
          filters.push(`${key} LIKE $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'ilike':
          filters.push(`${key} ILIKE $${paramIdx}`);
          params.push(cleanValue(val));
          paramIdx++;
          break;
        case 'in': {
          const vals = val.replace(/^\(/, '').replace(/\)$/, '')
            .split(',')
            .map(v => cleanValue(v))
            .filter(v => v !== '')
            .map(v => {
              // If the original value was quoted, keep as string
              return String(v);
            });
          if (vals.length > 0) {
            const placeholders = vals.map(() => `$${paramIdx++}`);
            filters.push(`${key} IN (${placeholders.join(', ')})`);
            params.push(...vals);
          }
          break;
        }
        case 'is':
          if (val === 'null') {
            filters.push(`${key} IS NULL`);
          } else if (val === 'true') {
            filters.push(`${key} IS TRUE`);
          } else if (val === 'false') {
            filters.push(`${key} IS FALSE`);
          }
          break;
      }
      continue;
    }

    // Plain value = eq
    filters.push(`${key} = $${paramIdx}`);
    params.push(cleanValue(value));
    paramIdx++;
  }

  return { select, filters, params, orderParts, limit, offset };
}

function cleanValue(val) {
  if (typeof val !== 'string') return val;
  // Strip surrounding double quotes (PostgREST quoted values)
  if (val.startsWith('"') && val.endsWith('"')) {
    return val.slice(1, -1);
  }
  return val;
}

function mapColumn(col) {
  if (col === '*' || col === '* ') return '*';
  return col;
}

// ============================================================
// REST API Routes
// ============================================================

// Handle preflight
app.options('/rest/v1/:table', cors({ origin: '*' }));

// GET/HEAD /rest/v1/{table} - SELECT/COUNT
app.get('/rest/v1/:table', async (req, res) => {
  try {
    const { table } = req.params;
    const { select, filters, params, orderParts, limit, offset } = parsePostgrestQuery(req.query);
    const isHead = req.method === 'HEAD';

    // Expose headers so the browser (cross-origin) can read counts
    res.set('Access-Control-Expose-Headers', 'Content-Range, X-Total-Count');

    if (isHead) {
      let sql = `SELECT COUNT(*) as count FROM ${table}`;
      const values = [...params];
      if (filters.length > 0) sql += ` WHERE ${filters.join(' AND ')}`;
      const result = await pool.query(sql, values);
      const count = result.rows[0].count;
      res.set('Content-Range', `*/${count}`);
      res.set('X-Total-Count', String(count));
      return res.status(200).end();
    }

    let sql = `SELECT ${mapColumn(select)} FROM ${table}`;
    const values = [...params];

    if (filters.length > 0) {
      sql += ` WHERE ${filters.join(' AND ')}`;
    }
    if (orderParts.length > 0) {
      sql += ` ORDER BY ${orderParts.join(', ')}`;
    }

    // Handle Range header
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const match = rangeHeader.match(/(\d+)-(\d+)/);
      if (match) {
        const from = parseInt(match[1]);
        const to = parseInt(match[2]);
        sql += ` LIMIT ${to - from + 1} OFFSET ${from}`;
      }
    } else if (limit) {
      sql += ` LIMIT ${limit}`;
      if (offset) sql += ` OFFSET ${offset}`;
    }

    const result = await pool.query(sql, values);

    // Also set total count when filtering is present
    if (rangeHeader && result.rows.length > 0) {
      const countRes = await pool.query(
        `SELECT COUNT(*) as count FROM ${table}${filters.length > 0 ? ` WHERE ${filters.join(' AND ')}` : ''}`,
        params
      );
      const count = countRes.rows[0].count;
      const range = rangeHeader.match(/(\d+)-(\d+)/);
      const from = range ? parseInt(range[1]) : 0;
      res.set('Content-Range', `${from}-${from + result.rows.length - 1}/${count}`);
      res.set('X-Total-Count', String(count));
    }

    res.json(result.rows);
  } catch (err) {
    console.error(`GET ${req.params.table}:`, err.message);
    res.status(400).json({ message: err.message, code: '42P01' });
  }
});

// POST /rest/v1/{table} - INSERT (with upsert support)
app.post('/rest/v1/:table', async (req, res) => {
  try {
    const { table } = req.params;
    const body = req.body;

    // Check for upsert (on_conflict param + Prefer header)
    const onConflict = req.query.on_conflict || req.query.onConflict;
    const prefer = req.headers.prefer || '';
    const isUpsert = prefer.includes('resolution=merge-duplicates') && onConflict;

    // Single insert or bulk
    const rows = Array.isArray(body) ? body : [body];

    const results = [];
    for (const row of rows) {
      const keys = Object.keys(row);
      const values = Object.values(row);
      const placeholders = keys.map((_, i) => `$${i + 1}`);

      let sql;
      if (isUpsert) {
        const conflictCols = String(onConflict).split(',').map(c => c.trim().replace(/^"|"$/g, ''));
        // Exclude conflict cols from SET to avoid self-update issues
        const updateCols = keys.filter(k => !conflictCols.includes(k) && k !== 'created_at');
        if (updateCols.length > 0) {
          const conflictTarget = conflictCols.join(', ');
          const updates = updateCols.map(k => `${k} = EXCLUDED.${k}`).join(', ');
          sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders.join(', ')})
                 ON CONFLICT (${conflictTarget}) DO UPDATE SET ${updates} RETURNING *`;
        } else {
          sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders.join(', ')})
                 ON CONFLICT (${conflictCols.join(', ')}) DO NOTHING RETURNING *`;
        }
      } else {
        sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
      }

      const result = await pool.query(sql, values);
      results.push(result.rows[0]);
    }

    if (prefer.includes('return=representation')) {
      res.status(201).json(Array.isArray(body) ? results : results[0]);
    } else {
      res.status(201).json(results.length === 1 && !Array.isArray(body) ? results[0] : results);
    }
  } catch (err) {
    console.error(`POST ${req.params.table}:`, err.message);
    res.status(400).json({ message: err.message, code: err.code });
  }
});

// PATCH /rest/v1/{table} - UPDATE
app.patch('/rest/v1/:table', async (req, res) => {
  try {
    const { table } = req.params;
    const body = req.body;
    const { filters, params } = parsePostgrestQuery(req.query);

    if (filters.length === 0) {
      return res.status(400).json({ message: 'WHERE clause required for UPDATE' });
    }

    const setClauses = [];
    const setParams = [];
    let paramIdx = params.length + 1;

    for (const [key, value] of Object.entries(body)) {
      setClauses.push(`${key} = $${paramIdx++}`);
      setParams.push(typeof value === 'object' ? JSON.stringify(value) : value);
    }

    const allParams = [...params, ...setParams];
    const sql = `UPDATE ${table} SET ${setClauses.join(', ')} WHERE ${filters.join(' AND ')} RETURNING *`;

    const result = await pool.query(sql, allParams);
    res.json(result.rows);
  } catch (err) {
    console.error(`PATCH ${req.params.table}:`, err.message);
    res.status(400).json({ message: err.message, code: err.code });
  }
});

// DELETE /rest/v1/{table} - DELETE
app.delete('/rest/v1/:table', async (req, res) => {
  try {
    const { table } = req.params;
    const { filters, params } = parsePostgrestQuery(req.query);

    if (filters.length === 0) {
      return res.status(400).json({ message: 'WHERE clause required for DELETE' });
    }

    const sql = `DELETE FROM ${table} WHERE ${filters.join(' AND ')} RETURNING *`;
    const result = await pool.query(sql, params);
    res.json(result.rows);
  } catch (err) {
    console.error(`DELETE ${req.params.table}:`, err.message);
    res.status(400).json({ message: err.message, code: err.code });
  }
});

// ============================================================
// RPC - /rest/v1/rpc/{function_name}
// ============================================================
app.post('/rest/v1/rpc/:fn', async (req, res) => {
  try {
    const { fn } = req.params;
    const args = req.body;

    const keys = Object.keys(args);
    const placeholders = keys.map((_, i) => `$${i + 1}`);
    const values = Object.values(args);

    // Scalar return functions
    const scalarFns = ['days_in_month', 'has_role'];
    if (scalarFns.includes(fn)) {
      const sql = `SELECT ${fn}(${placeholders.join(', ')})`;
      const result = await pool.query(sql, values);
      res.json(result.rows[0][fn]);
      return;
    }

    // Table-returning functions
    const sql = `SELECT * FROM ${fn}(${placeholders.join(', ')})`;
    const result = await pool.query(sql, values);
    res.json(result.rows);
  } catch (err) {
    console.error(`RPC ${req.params.fn}:`, err.message);
    res.status(400).json({ message: err.message, code: err.code });
  }
});

// ============================================================
// Auth endpoints - emula Supabase Auth
// ============================================================

// POST /auth/v1/token?grant_type=password - Login
app.post('/auth/v1/token', async (req, res) => {
  try {
    console.log('[AUTH] Token request:', JSON.stringify(req.body));
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const result = await pool.query(
      'SELECT * FROM local_auth_users WHERE email = $1 AND password_hash = $2',
      [email, password]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = result.rows[0];
    const token = `local-token-${user.id}`;

    res.json({
      access_token: token,
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      refresh_token: 'local-refresh-token',
      user: {
        id: user.id,
        email: user.email,
        user_metadata: { full_name: user.full_name },
        app_metadata: {},
        aud: 'authenticated',
        created_at: user.created_at,
      }
    });
  } catch (err) {
    console.error('Auth error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// GET /auth/v1/user - Get current user
app.get('/auth/v1/user', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ error: 'No token' });
    }

    const token = authHeader.replace('Bearer ', '');
    const userId = token.replace('local-token-', '');

    const result = await pool.query('SELECT * FROM local_auth_users WHERE id = $1', [userId]);
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'User not found' });
    }

    const user = result.rows[0];
    res.json({
      id: user.id,
      email: user.email,
      user_metadata: { full_name: user.full_name },
      app_metadata: {},
      aud: 'authenticated',
      created_at: user.created_at,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /auth/v1/session - Get session
app.get('/auth/v1/session', async (req, res) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.json({ session: null });
    }

    const token = authHeader.replace('Bearer ', '');
    const userId = token.replace('local-token-', '');

    const result = await pool.query('SELECT * FROM local_auth_users WHERE id = $1', [userId]);
    if (result.rows.length === 0) {
      return res.json({ session: null });
    }

    const user = result.rows[0];
    res.json({
      session: {
        access_token: token,
        user: {
          id: user.id,
          email: user.email,
          user_metadata: { full_name: user.full_name },
        }
      }
    });
  } catch (err) {
    res.json({ session: null });
  }
});

// POST /auth/v1/signup - Register (for local use)
app.post('/auth/v1/signup', async (req, res) => {
  try {
    const { email, password, data } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password required' });
    }

    const id = crypto.randomUUID();
    const fullName = data?.full_name || email.split('@')[0];

    await pool.query(
      'INSERT INTO local_auth_users (id, email, password_hash, full_name) VALUES ($1, $2, $3, $4)',
      [id, email, password, fullName]
    );

    await pool.query(
      'INSERT INTO profiles (id, email, full_name) VALUES ($1, $2, $3)',
      [id, email, fullName]
    );

    const token = `local-token-${id}`;
    res.status(201).json({
      access_token: token,
      user: { id, email, user_metadata: { full_name: fullName } }
    });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'User already exists' });
    }
    res.status(500).json({ error: err.message });
  }
});

// Storage stub (returns empty for score-attachments)
app.get('/storage/v1/object/:bucket/*', (req, res) => {
  res.status(404).json({ message: 'Storage not available locally' });
});

// ============================================================
// Start
// ============================================================
app.listen(PORT, '0.0.0.0', () => {
  console.log(`NexusPro Local API running on http://localhost:${PORT}`);
  console.log(`PostgREST endpoint: http://localhost:${PORT}/rest/v1/`);
  console.log(`Database: postgres@localhost:5433/nexuspro_local`);
});
