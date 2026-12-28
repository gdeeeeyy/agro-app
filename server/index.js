/* eslint-env node */

// NOTE: On Render + Supabase free tiers, Postgres TLS often fails with
// `self-signed certificate in certificate chain`. This override disables
// strict certificate verification for this process so the API can connect.
// You will see a Node warning about TLS being insecure; that's expected here.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';

const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');
const { Buffer } = require('buffer');
const jwt = require('jsonwebtoken');

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL;
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID;
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET;
const RAZORPAY_BASE_URL = process.env.RAZORPAY_BASE_URL || 'https://api.razorpay.com/v1';
const RAZORPAY_CALLBACK_URL = process.env.RAZORPAY_CALLBACK_URL || null;

// Textbelt SMS config for OTP sending (hosted or self-hosted)
// Default URL/key use the public Textbelt demo (1 free SMS/day).
// For higher volume, self-host Textbelt and set TEXTBELT_URL/TEXTBELT_KEY.
const TEXTBELT_URL = process.env.TEXTBELT_URL || 'https://textbelt.com/text';
const TEXTBELT_KEY = process.env.TEXTBELT_KEY || 'textbelt';

// Groq API (server-side only - never expose to client)
const AI_API_KEY = process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY;
const AI_BASE_URL = process.env.AI_BASE_URL || process.env.GROQ_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai';
// Vision-capable model name. You can override this on Render.
const AI_VISION_MODEL = process.env.AI_VISION_MODEL || process.env.GROQ_VISION_MODEL || 'gemini-3.5-flash-lite';

const ADMIN_OTP_NUMBER = '1234567890';
const OTP_WINDOW_MINUTES = 10;

// JWT configuration - use environment variable or fallback to default (change in production!)
const JWT_SECRET = process.env.JWT_SECRET || 'agriismart_jwt_secret_change_in_production';
const JWT_EXPIRES_IN = '7d'; // Access token expires in 7 days
const REFRESH_TOKEN_EXPIRES_IN = '30d'; // Refresh token expires in 30 days

// Generate JWT tokens
function generateTokens(user) {
  const payload = {
    id: user.id,
    number: user.number,
    is_admin: user.is_admin,
  };
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
  const refreshToken = jwt.sign({ ...payload, type: 'refresh' }, JWT_SECRET, { expiresIn: REFRESH_TOKEN_EXPIRES_IN });
  return { token, refreshToken };
}

// Middleware to verify JWT token
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Access token required' });
  }

  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) {
      return res.status(401).json({ error: 'Invalid or expired token' });
    }
    req.user = user;
    next();
  });
}

if (!DATABASE_URL) {
  console.error('DATABASE_URL not set');
  process.exit(1);
}

// Treat common managed Postgres hosts (Neon, Supabase, Render, Railway, etc.) as SSL endpoints.
// Include Supabase pooler hosts even if `sslmode=require` is not present in the URL.
const isManagedSsl = /neon\.tech|supabase\.co|supabase\.com|pooler\.supabase\.com|sslmode=require|render|railway/.test(DATABASE_URL);
const pool = new Pool({ connectionString: DATABASE_URL, ssl: isManagedSsl ? { rejectUnauthorized: false } : undefined });

// Ensure runtime migrations (idempotent)
let isReady = false;
async function runMigrations() {
  const q = async (label, sql, params = []) => {
    try {
      await pool.query(sql, params);
    } catch (e) {
      console.error(`Migration Failed [${label}]:`, e.message);
      // We don't throw here to allow other idempotent migrations to attempt to run,
      // but in a real production app you might want to stop.
    }
  };

  try {
    console.log('Starting database migrations...');
    // Columns that might be missing on older deploys
    await q('products.unit', "ALTER TABLE products ADD COLUMN IF NOT EXISTS unit TEXT");
    await q('products.seller_name', "ALTER TABLE products ADD COLUMN IF NOT EXISTS seller_name TEXT");
    await q('orders.logistics_name', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS logistics_name TEXT");
    await q('orders.tracking_number', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_number TEXT");
    await q('orders.tracking_url', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS tracking_url TEXT");
    await q('orders.stock_deducted', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS stock_deducted BOOLEAN DEFAULT false");

    // Core tables required by API (subset; IF NOT EXISTS keeps this idempotent)
    await q('users.table', `CREATE TABLE IF NOT EXISTS users (
      id BIGSERIAL PRIMARY KEY,
      number TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      full_name TEXT,
      address TEXT,
      booking_address TEXT,
      delivery_address TEXT,
      is_admin INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('users.booking_address', "ALTER TABLE users ADD COLUMN IF NOT EXISTS booking_address TEXT");
    await q('users.delivery_address', "ALTER TABLE users ADD COLUMN IF NOT EXISTS delivery_address TEXT");

    await q('products.table', `CREATE TABLE IF NOT EXISTS products (
      id BIGSERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      plant_used TEXT NOT NULL,
      keywords TEXT NOT NULL,
      details TEXT NOT NULL,
      name_ta TEXT,
      plant_used_ta TEXT,
      details_ta TEXT,
      image TEXT,
      unit TEXT,
      seller_name TEXT,
      stock_available INTEGER DEFAULT 0,
      cost_per_unit DOUBLE PRECISION NOT NULL,
      status TEXT DEFAULT 'approved',
      created_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
      reviewed_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TIMESTAMPTZ,
      review_note TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('products.status', "ALTER TABLE products ADD COLUMN IF NOT EXISTS status TEXT DEFAULT 'approved'");
    await q('products.created_by', "ALTER TABLE products ADD COLUMN IF NOT EXISTS created_by BIGINT");
    await q('products.reviewed_by', "ALTER TABLE products ADD COLUMN IF NOT EXISTS reviewed_by BIGINT");
    await q('products.reviewed_at', "ALTER TABLE products ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ");
    await q('products.review_note', "ALTER TABLE products ADD COLUMN IF NOT EXISTS review_note TEXT");
    await q('products.display_order', "ALTER TABLE products ADD COLUMN IF NOT EXISTS display_order INTEGER");

    await q('keywords.table', `CREATE TABLE IF NOT EXISTS keywords (
      id BIGSERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    await q('crops.table', `CREATE TABLE IF NOT EXISTS crops (
      id BIGSERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      name_ta TEXT,
      image TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now()
    )`);
    // Seed default crops if missing (idempotent)
    await q('crops.seed.tomato', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Tomato', 'தக்காளி'
      WHERE NOT EXISTS (SELECT 1 FROM crops WHERE lower(name) = 'tomato')
    `);
    await q('crops.seed.brinjal', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Brinjal', 'கத்தரிக்காய்'
      WHERE NOT EXISTS (
        SELECT 1 FROM crops WHERE lower(name) IN ('brinjal','eggplant','aubergine')
      )
    `);
    await q('crops.seed.ladiesfinger', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Ladies Finger', 'வெண்டைக்காய்'
      WHERE NOT EXISTS (SELECT 1 FROM crops WHERE lower(name) IN ('ladies finger','ladiesfinger','okra'))
    `);
    await q('crops.seed.paddy', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Paddy', 'நெல்'
      WHERE NOT EXISTS (SELECT 1 FROM crops WHERE lower(name) IN ('paddy','rice'))
    `);
    await q('crops.seed.chilli', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Chilli', 'மிளகாய்'
      WHERE NOT EXISTS (SELECT 1 FROM crops WHERE lower(name) IN ('chilli','chili'))
    `);
    await q('crops.seed.banana', `
      INSERT INTO crops (name, name_ta)
      SELECT 'Banana', 'வாழை'
      WHERE NOT EXISTS (SELECT 1 FROM crops WHERE lower(name) = 'banana')
    `);

    await q('crop_guides.table', `CREATE TABLE IF NOT EXISTS crop_guides (
      id BIGSERIAL PRIMARY KEY,
      crop_id BIGINT NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
      language TEXT NOT NULL DEFAULT 'en',
      cultivation_guide TEXT,
      pest_management TEXT,
      disease_management TEXT,
      updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(crop_id, language)
    )`);

    // Missing tables causing 42P01 errors on Render
    await q('crop_pests.table', `CREATE TABLE IF NOT EXISTS crop_pests (
      id BIGSERIAL PRIMARY KEY,
      crop_id BIGINT NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
      language TEXT NOT NULL DEFAULT 'en',
      name TEXT NOT NULL,
      description TEXT,
      management TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(crop_id, language, name)
    )`);

    await q('crop_pest_images.table', `CREATE TABLE IF NOT EXISTS crop_pest_images (
      id BIGSERIAL PRIMARY KEY,
      pest_id BIGINT NOT NULL REFERENCES crop_pests(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      caption TEXT,
      caption_ta TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('crop_pest_images.caption_ta', "ALTER TABLE crop_pest_images ADD COLUMN IF NOT EXISTS caption_ta TEXT");

    await q('crop_diseases.table', `CREATE TABLE IF NOT EXISTS crop_diseases (
      id BIGSERIAL PRIMARY KEY,
      crop_id BIGINT NOT NULL REFERENCES crops(id) ON DELETE CASCADE,
      language TEXT NOT NULL DEFAULT 'en',
      name TEXT NOT NULL,
      description TEXT,
      management TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(crop_id, language, name)
    )`);

    await q('crop_disease_images.table', `CREATE TABLE IF NOT EXISTS crop_disease_images (
      id BIGSERIAL PRIMARY KEY,
      disease_id BIGINT NOT NULL REFERENCES crop_diseases(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      caption TEXT,
      caption_ta TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    // Simplify bilingual columns (one row per pest/disease with EN+TA fields)
    await q('crop_pests.name_ta', "ALTER TABLE crop_pests ADD COLUMN IF NOT EXISTS name_ta TEXT");
    await q('crop_pests.description_ta', "ALTER TABLE crop_pests ADD COLUMN IF NOT EXISTS description_ta TEXT");
    await q('crop_pests.management_ta', "ALTER TABLE crop_pests ADD COLUMN IF NOT EXISTS management_ta TEXT");
    await q('crop_diseases.name_ta', "ALTER TABLE crop_diseases ADD COLUMN IF NOT EXISTS name_ta TEXT");
    await q('crop_diseases.description_ta', "ALTER TABLE crop_diseases ADD COLUMN IF NOT EXISTS description_ta TEXT");
    await q('crop_diseases.management_ta', "ALTER TABLE crop_diseases ADD COLUMN IF NOT EXISTS management_ta TEXT");
    await q('crop_guides.cultivation_guide_ta', "ALTER TABLE crop_guides ADD COLUMN IF NOT EXISTS cultivation_guide_ta TEXT");
    await q('crop_guides.pest_management_ta', "ALTER TABLE crop_guides ADD COLUMN IF NOT EXISTS pest_management_ta TEXT");
    await q('crop_guides.disease_management_ta', "ALTER TABLE crop_guides ADD COLUMN IF NOT EXISTS disease_management_ta TEXT");
    await q('crop_disease_images.caption_ta', "ALTER TABLE crop_disease_images ADD COLUMN IF NOT EXISTS caption_ta TEXT");

    await q('cart_items.table', `CREATE TABLE IF NOT EXISTS cart_items (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1,
      created_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(user_id, product_id)
    )`);

    await q('orders.table', `CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      total_amount DOUBLE PRECISION NOT NULL,
      payment_method TEXT NOT NULL,
      booking_address TEXT,
      delivery_address TEXT,
      status TEXT DEFAULT 'pending',
      status_note TEXT,
      delivery_date TEXT,
      logistics_name TEXT,
      tracking_number TEXT,
      tracking_url TEXT,
      payment_status TEXT DEFAULT 'unpaid',
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('orders.booking_address', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS booking_address TEXT");
    await q('orders.delivery_address', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS delivery_address TEXT");
    await q('orders.payment_status', "ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status TEXT DEFAULT 'unpaid'");

    await q('order_items.table', `CREATE TABLE IF NOT EXISTS order_items (
      id BIGSERIAL PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      product_id BIGINT NOT NULL REFERENCES products(id),
      product_name TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      price_per_unit DOUBLE PRECISION NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    // Order status history for timeline (Flipkart-style)
    await q('order_status_history.table', `CREATE TABLE IF NOT EXISTS order_status_history (
      id BIGSERIAL PRIMARY KEY,
      order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      note TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('order_status_history.index', "CREATE INDEX IF NOT EXISTS idx_order_status_history_order ON order_status_history(order_id, created_at)");

    // Messaging tables
    await q('conversations.table', `CREATE TABLE IF NOT EXISTS conversations (
      id BIGSERIAL PRIMARY KEY,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('conversation_participants.table', `CREATE TABLE IF NOT EXISTS conversation_participants (
      conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (conversation_id, user_id)
    )`);
    // Backfill columns if table exists with older schema
    await q('conversation_participants.conversation_id', "ALTER TABLE conversation_participants ADD COLUMN IF NOT EXISTS conversation_id BIGINT");
    await q('conversation_participants.user_id', "ALTER TABLE conversation_participants ADD COLUMN IF NOT EXISTS user_id BIGINT");

    await q('messages.table', `CREATE TABLE IF NOT EXISTS messages (
      id BIGSERIAL PRIMARY KEY,
      conversation_id BIGINT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
      sender_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      text TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    // Backfill messages columns if missing
    await q('messages.conversation_id', "ALTER TABLE messages ADD COLUMN IF NOT EXISTS conversation_id BIGINT");
    await q('messages.sender_id', "ALTER TABLE messages ADD COLUMN IF NOT EXISTS sender_id BIGINT");
    await q('messages.text', "ALTER TABLE messages ADD COLUMN IF NOT EXISTS text TEXT");
    await q('messages.created_at', "ALTER TABLE messages ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT now()");
    // Safe index creation
    try { await pool.query("CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at)"); } catch {}

    // In-app notifications (system or per-user)
    await q('notifications.table', `CREATE TABLE IF NOT EXISTS notifications (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      title_ta TEXT,
      message_ta TEXT,
      user_id BIGINT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);
    await q('notifications.title_ta', "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS title_ta TEXT");
    await q('notifications.message_ta', "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS message_ta TEXT");
    await q('notifications.expires_at', "ALTER TABLE notifications ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ");
    
    // Clear all existing notifications as requested by user
    await pool.query("DELETE FROM notifications");

    // Expo push tokens
    await q('push_tokens.table', `CREATE TABLE IF NOT EXISTS push_tokens (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NULL REFERENCES users(id) ON DELETE CASCADE,
      token TEXT UNIQUE NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    // Logistics carriers (for shipping/tracking)
    await q('logistics.table', `CREATE TABLE IF NOT EXISTS logistics (
      id BIGSERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      tracking_url TEXT,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    // login OTP table (10-minute validity)
    await q('login_otps.table', `CREATE TABLE IF NOT EXISTS login_otps (
      id BIGSERIAL PRIMARY KEY,
      number TEXT NOT NULL,
      otp TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT now(),
      expires_at TIMESTAMPTZ DEFAULT (now() + interval '10 minutes')
    )`);
    await q('login_otps.index', "CREATE INDEX IF NOT EXISTS idx_login_otps_number ON login_otps(number)");

    // scan_plants table for mobile Scanner Plants
    await q('scan_plants.table', `CREATE TABLE IF NOT EXISTS scan_plants (
      id BIGSERIAL PRIMARY KEY,
      name TEXT UNIQUE NOT NULL,
      name_ta TEXT
    )`);
    // Product variants
    await q('product_variants.table', `CREATE TABLE IF NOT EXISTS product_variants (
      id BIGSERIAL PRIMARY KEY,
      product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      price DOUBLE PRECISION NOT NULL,
      stock_available INTEGER DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now(),
      UNIQUE(product_id, label)
    )`);
    // Ensure product_variants unique constraint (label per product) if not present
    await q('product_variants.unique_label', `
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'product_variants_product_id_label_key') THEN
          ALTER TABLE product_variants ADD CONSTRAINT product_variants_product_id_label_key UNIQUE (product_id, label);
        END IF;
      END $$;
    `);

    // Low stock alert columns (idempotent)
    await q('products.low_stock_threshold', "ALTER TABLE products ADD COLUMN IF NOT EXISTS low_stock_threshold INTEGER DEFAULT 20");
    await q('products.low_stock_alert_time', "ALTER TABLE products ADD COLUMN IF NOT EXISTS low_stock_alert_time TEXT");
    // Backfill columns for existing installations
    await q('product_variants.label_col', "ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS label TEXT");
    await q('product_variants.price_col', "ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS price DOUBLE PRECISION");
    await q('product_variants.stock_col', "ALTER TABLE product_variants ADD COLUMN IF NOT EXISTS stock_available INTEGER DEFAULT 0");

    // Cart variants support
    await q('cart_items.variant_id', `ALTER TABLE cart_items ADD COLUMN IF NOT EXISTS variant_id BIGINT REFERENCES product_variants(id) ON DELETE CASCADE`);
    // Ensure cart_items variant FK has ON DELETE CASCADE (Postgres doesn't automatically update existing FK)
    await q('cart_items.variant_id_cascade', `
      DO $$ BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.key_column_usage 
          WHERE table_name = 'cart_items' AND column_name = 'variant_id' AND constraint_name = 'cart_items_variant_id_fkey'
        ) THEN
          ALTER TABLE cart_items DROP CONSTRAINT cart_items_variant_id_fkey;
          ALTER TABLE cart_items ADD CONSTRAINT cart_items_variant_id_fkey FOREIGN KEY (variant_id) REFERENCES product_variants(id) ON DELETE CASCADE;
        END IF;
      END $$;
    `);

    // Adjust unique to (user, product, variant)
    await q('cart_items.unique_v2_drop', 'ALTER TABLE cart_items DROP CONSTRAINT IF EXISTS cart_items_user_id_product_id_key');
    await q('cart_items.unique_v2_add', 'DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = \'cart_items_user_product_variant_unique\') THEN ALTER TABLE cart_items ADD CONSTRAINT cart_items_user_product_variant_unique UNIQUE (user_id, product_id, variant_id); END IF; END $$;');

    // Order items capture variant
    await q('order_items.variant_id', 'ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_id BIGINT');
    await q('order_items.variant_label', 'ALTER TABLE order_items ADD COLUMN IF NOT EXISTS variant_label TEXT');
    // Ratings & reviews per ordered product
    await q('order_items.rating', 'ALTER TABLE order_items ADD COLUMN IF NOT EXISTS rating INTEGER');
    await q('order_items.review', 'ALTER TABLE order_items ADD COLUMN IF NOT EXISTS review TEXT');

    // Improved Technologies: categories and articles
    await q('improved_categories.table', `CREATE TABLE IF NOT EXISTS improved_categories (
      id BIGSERIAL PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      name_en TEXT NOT NULL,
      name_ta TEXT
    )`);

    await q('improved_articles.table', `CREATE TABLE IF NOT EXISTS improved_articles (
      id BIGSERIAL PRIMARY KEY,
      category_id BIGINT NOT NULL REFERENCES improved_categories(id) ON DELETE CASCADE,
      heading_en TEXT NOT NULL,
      heading_ta TEXT,
      subheading_en TEXT,
      subheading_ta TEXT,
      body_en TEXT,
      body_ta TEXT,
      created_at TIMESTAMPTZ DEFAULT now(),
      updated_at TIMESTAMPTZ DEFAULT now()
    )`);

    await q('improved_article_images.table', `CREATE TABLE IF NOT EXISTS improved_article_images (
      id BIGSERIAL PRIMARY KEY,
      article_id BIGINT NOT NULL REFERENCES improved_articles(id) ON DELETE CASCADE,
      image_url TEXT NOT NULL,
      public_id TEXT,
      caption_en TEXT,
      caption_ta TEXT,
      position INTEGER,
      created_at TIMESTAMPTZ DEFAULT now()
    )`);

    // Seed fixed Improved Technology categories (idempotent)
    await q('improved_categories.seed', `INSERT INTO improved_categories (slug, name_en, name_ta)
      VALUES
        ('agronomy', 'Agronomy crops', 'வளர்ப்பு பயிர்கள்'),
        ('horticulture', 'Horticulture crops', 'தோட்டக்கலைப் பயிர்கள்'),
        ('animal_husbandry', 'Animal Husbandary', 'கால்நடை வளர்ப்பு'),
        ('post_harvest', 'Post Harvest technologies', 'அறுவடை பிந்தைய தொழில்நுட்பங்கள்')
      ON CONFLICT (slug) DO NOTHING`);

    // Ensure Row Level Security is enabled on all tables (Secures Supabase Data API)
    const tables = [
      'users', 'products', 'cart_items', 'orders', 'order_items', 'keywords',
      'crops', 'crop_guides', 'crop_pests', 'crop_pest_images', 'crop_diseases',
      'crop_disease_images', 'improved_categories', 'improved_articles',
      'improved_article_images', 'order_status_history', 'conversations',
      'conversation_participants', 'messages', 'notifications', 'push_tokens',
      'logistics', 'login_otps', 'scan_plants', 'product_variants'
    ];
    for (const table of tables) {
      await q(`rls.${table}`, `ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
    }

    console.log('Database migrations completed successfully.');
  } catch (e) {
    console.error('Critical Database Migration Error:', e.message);
  } finally {
    isReady = true;
  }
}
runMigrations();

const app = express();
app.use(cors());

// Plant analysis uploads base64 images which can be several MB.
// Increase body limits to avoid 413 Payload Too Large.
app.use(express.json({ limit: '15mb' }));
app.use(express.urlencoded({ limit: '15mb', extended: true }));
// Basic request logger for observability
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    console.log(`${req.method} ${req.path} - ${res.statusCode} (${duration}ms)`);
  });
  next();
});

app.get('/', (req, res) => {
  res.json({
    message: 'agriismart API is running',
    status: isReady ? 'ready' : 'initializing',
    timestamp: new Date().toISOString()
  });
});

app.get('/health', async (req, res) => {
  try { await pool.query('select 1'); res.json({ ok: true }); } catch (e) { res.status(500).json({ ok: false }); }
});

// Block writes until migrations are done (reads allowed to avoid 503s on initial load)
app.use((req, res, next) => {
  if (!isReady && req.method !== 'GET' && req.path !== '/health') {
    return res.status(503).json({ error: 'starting' });
  }
  next();
});

// Helpers
async function one(sql, params) { const { rows } = await pool.query(sql, params); return rows[0] || null; }
async function all(sql, params) { const { rows } = await pool.query(sql, params); return rows; }

// Auth (client sends SHA-256 hash to match app)
app.post('/auth/signup', async (req, res) => {
  const { number, password, full_name } = req.body || {};
  try {
    const u = await one(
      'INSERT INTO users (number, password, full_name, is_admin) VALUES ($1, $2, $3, 0) RETURNING id, number, full_name, is_admin, created_at, booking_address, delivery_address',
      [number, password, full_name || null]
    );
    const tokens = generateTokens(u);
    res.json({ user: u, ...tokens });
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'number already exists' });
    console.error(e);
    res.status(500).json({ error: 'signup failed' });
  }
});

app.post('/auth/signin', async (req, res) => {
  const { number, password } = req.body || {};
  const trimmedNumber = String(number || '').trim();
  
  console.log(`[AUTH] Sign-in attempt: number="${trimmedNumber}", hashPrefix="${String(password || '').substring(0, 8)}..."`);

  const u = await one(
    'SELECT id, number, full_name, is_admin, created_at, booking_address, delivery_address FROM users WHERE number=$1 AND password=$2',
    [trimmedNumber, password]
  );
  
  if (!u) {
    const userExists = await one('SELECT id FROM users WHERE number=$1', [trimmedNumber]);
    if (userExists) {
      console.warn(`[AUTH] Failed sign-in for ${trimmedNumber}: Password mismatch`);
    } else {
      console.warn(`[AUTH] Failed sign-in for ${trimmedNumber}: User not found`);
    }
    return res.status(401).json({ error: 'Invalid number or password' });
  }

  console.log(`[AUTH] Successful sign-in for ${trimmedNumber} (ID: ${u.id})`);
  const tokens = generateTokens(u);
  res.json({ user: u, ...tokens });
});

function randomOtpCode() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// Request login OTP via SMS
app.post('/auth/request-otp', async (req, res) => {
  try {
    const raw = (req.body && req.body.number) || '';
    const number = String(raw).trim();
    if (!number) return res.status(400).json({ error: 'number required' });

    const code = randomOtpCode();
    await pool.query(
      'INSERT INTO login_otps (number, otp, created_at, expires_at) VALUES ($1,$2, now(), now() + interval \'10 minutes\')',
      [number, code]
    );

    if (!TEXTBELT_URL || !TEXTBELT_KEY) {
      console.warn('Textbelt not fully configured, cannot send SMS');
      console.log('OTP for', number, '=>', code);
      return res.status(500).json({ error: 'sms_not_configured' });
    }

    try {
      const params = new URLSearchParams({
        phone: number,
        message: `Your agriismart login OTP is ${code}`,
        key: TEXTBELT_KEY,
      });
      const resp = await fetch(TEXTBELT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: params.toString(),
      });
      const json = await resp.json().catch(() => null);
      if (!json || json.success !== true) {
        console.error('Textbelt send OTP failed:', json || resp.statusText);
        return res.status(500).json({ error: 'otp_send_failed' });
      }
    } catch (e) {
      console.error('Textbelt send OTP failed:', e.message || e);
      return res.status(500).json({ error: 'otp_send_failed' });
    }

    res.json({ ok: true });
  } catch (e) {
    console.error('request-otp error:', e);
    res.status(500).json({ error: 'otp_send_failed' });
  }
});

// Verify login OTP and decide if user exists or must register
app.post('/auth/verify-otp', async (req, res) => {
  try {
    const rawNumber = (req.body && req.body.number) || '';
    const rawOtp = (req.body && req.body.otp) || '';
    const number = String(rawNumber).trim();
    const otp = String(rawOtp).trim();
    if (!number || !otp) return res.status(400).json({ error: 'number and otp required' });

    const row = await one(
      'SELECT otp FROM login_otps WHERE number=$1 AND expires_at > now() ORDER BY created_at DESC LIMIT 1',
      [number]
    );
    if (!row || row.otp !== otp) {
      return res.status(400).json({ error: 'invalid_or_expired_otp' });
    }

    let user = await one(
      'SELECT id, number, full_name, is_admin, created_at, booking_address, delivery_address FROM users WHERE number=$1',
      [number]
    );

    if (!user) {
      // Allow auto-create for special admin number, otherwise require registration.
      if (number === ADMIN_OTP_NUMBER) {
        user = await one(
          'INSERT INTO users (number, password, full_name, is_admin) VALUES ($1,$2,$3,$4) RETURNING id, number, full_name, is_admin, created_at',
          [number, '', null, 2]
        );
        return res.json({ user });
      }
      return res.json({ needsRegistration: true });
    }

    // Ensure admin role for special number
    if (number === ADMIN_OTP_NUMBER && Number(user.is_admin ?? 0) !== 2) {
      await pool.query('UPDATE users SET is_admin=2 WHERE id=$1', [user.id]);
      user = await one('SELECT id, number, full_name, is_admin, created_at, booking_address, delivery_address FROM users WHERE id=$1', [user.id]);
    }

    res.json({ user });
  } catch (e) {
    console.error('verify-otp error:', e);
    res.status(500).json({ error: 'otp_verify_failed' });
  }
});

// Token refresh endpoint
app.post('/auth/refresh', async (req, res) => {
  const { refreshToken } = req.body || {};
  if (!refreshToken) {
    return res.status(401).json({ error: 'Refresh token required' });
  }

  try {
    const decoded = jwt.verify(refreshToken, JWT_SECRET);
    if (decoded.type !== 'refresh') {
      return res.status(401).json({ error: 'Invalid refresh token' });
    }

    // Get fresh user data
    const u = await one(
      'SELECT id, number, full_name, is_admin, created_at, booking_address, delivery_address FROM users WHERE id=$1',
      [decoded.id]
    );
    if (!u) {
      return res.status(401).json({ error: 'User not found' });
    }

    // Generate new tokens
    const tokens = generateTokens(u);
    res.json({ ...tokens, user: u });
  } catch (error) {
    return res.status(401).json({ error: 'Invalid or expired refresh token' });
  }
});

// Get current user info (protected route)
app.get('/auth/me', authenticateToken, async (req, res) => {
  try {
    const u = await one(
      'SELECT id, number, full_name, is_admin, created_at, booking_address, delivery_address FROM users WHERE id=$1',
      [req.user.id]
    );
    if (!u) {
      return res.status(404).json({ error: 'User not found' });
    }
    res.json(u);
  } catch (error) {
    console.error('Get current user error:', error);
    res.status(500).json({ error: 'Failed to get user info' });
  }
});

// Create admin (server-side)
app.post('/auth/create-admin', async (req, res) => {
  const { number, password, full_name, is_admin } = req.body || {};
  const role = [1,2].includes(Number(is_admin)) ? Number(is_admin) : 1;
  try {
    const u = await one(
      'INSERT INTO users (number, password, full_name, is_admin) VALUES ($1, $2, $3, $4) RETURNING id, number, full_name, is_admin, created_at',
      [number, password, full_name || null, role]
    );
    res.json(u);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'number already exists' });
    console.error(e); res.status(500).json({ error: 'create-admin failed' });
  }
});

// Users (update basic details + role)
app.patch('/users/:id', async (req, res) => {
  const { address, booking_address, delivery_address, full_name, number, is_admin } = req.body || {};
  const set = []; const vals=[]; let i=1;
  if (address !== undefined) { set.push(`address=$${i++}`); vals.push(address); }
  if (booking_address !== undefined) { set.push(`booking_address=$${i++}`); vals.push(booking_address); }
  if (delivery_address !== undefined) { set.push(`delivery_address=$${i++}`); vals.push(delivery_address); }
  if (full_name !== undefined) { set.push(`full_name=$${i++}`); vals.push(full_name); }
  if (number !== undefined) { set.push(`number=$${i++}`); vals.push(number); }
  // Role change with last-master guard
  if (is_admin !== undefined) {
    const role = [0,1,2].includes(Number(is_admin)) ? Number(is_admin) : null;
    if (role !== null) {
      // If demoting a master, ensure at least one master remains
      const current = await one('SELECT is_admin FROM users WHERE id=$1', [req.params.id]);
      if (current && Number(current.is_admin) === 2 && role !== 2) {
        const mc = await one('SELECT COUNT(*)::int AS c FROM users WHERE is_admin=2');
        if (mc && mc.c <= 1) {
          return res.status(400).json({ error: 'cannot demote the last master admin' });
        }
      }
      set.push(`is_admin=$${i++}`); vals.push(role);
    }
  }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  try {
    await pool.query(`UPDATE users SET ${set.join(', ')}, created_at=created_at WHERE id=$${i}`, vals);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique') && String(e.message).toLowerCase().includes('users_number_key')) {
      return res.status(400).json({ error: 'number already exists' });
    }
    throw e;
  }
  const u = await one(
    'SELECT id, number, full_name, is_admin, created_at, address, booking_address, delivery_address FROM users WHERE id=$1',
    [req.params.id]
  );
  res.json(u);
});

// Admins
app.get('/admins', async (req, res) => {
  const rows = await all('SELECT id, number, full_name, is_admin FROM users WHERE is_admin > 0 ORDER BY created_at ASC');
  res.json(rows);
});

app.delete('/admins/:id', async (req, res) => {
  const u = await one('SELECT is_admin FROM users WHERE id=$1', [req.params.id]);
  if (u && Number(u.is_admin) === 2) {
    const mc = await one('SELECT COUNT(*)::int AS c FROM users WHERE is_admin=2');
    if (mc && mc.c <= 1) return res.status(400).json({ error: 'cannot delete the last master admin' });
  }
  await pool.query('DELETE FROM users WHERE id=$1 AND is_admin > 0', [req.params.id]);
  res.json({ ok: true });
});

// Delete any user (used by User Manager). Protect last admin.
app.delete('/users/:id', async (req, res) => {
  const u = await one('SELECT is_admin FROM users WHERE id=$1', [req.params.id]);
  if (u && Number(u.is_admin) === 2) {
    const mc = await one('SELECT COUNT(*)::int AS c FROM users WHERE is_admin=2');
    if (mc && mc.c <= 1) return res.status(400).json({ error: 'cannot delete the last admin user' });
  }
  await pool.query('DELETE FROM users WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Products
app.get('/products', async (req, res) => {
  res.json(await all(`
    SELECT
      p.*,
      (SELECT MIN(price) FROM product_variants v WHERE v.product_id = p.id) AS min_price,
      (SELECT label FROM product_variants v2 WHERE v2.product_id = p.id ORDER BY price ASC LIMIT 1) AS min_label,
      COALESCE(AVG(oi.rating)::numeric(3,2), 0) AS avg_rating,
      COUNT(oi.rating) AS rating_count
    FROM products p
    LEFT JOIN order_items oi
      ON oi.product_id = p.id AND oi.rating IS NOT NULL
    WHERE p.status = 'approved'
    GROUP BY p.id
    ORDER BY p.display_order ASC NULLS LAST, p.created_at DESC`));
});

// Place search routes BEFORE ":id" to avoid route shadowing
app.get('/products/search', async (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  const like = `%${q}%`;
  res.json(await all(
    `SELECT
        p.*,
        (SELECT MIN(price) FROM product_variants v WHERE v.product_id = p.id) AS min_price,
        (SELECT label FROM product_variants v2 WHERE v2.product_id = p.id ORDER BY price ASC LIMIT 1) AS min_label,
        COALESCE(AVG(oi.rating)::numeric(3,2), 0) AS avg_rating,
        COUNT(oi.rating) AS rating_count
     FROM products p
     LEFT JOIN order_items oi
       ON oi.product_id = p.id AND oi.rating IS NOT NULL
     WHERE p.status='approved' AND (
      lower(p.name) LIKE $1 OR lower(p.plant_used) LIKE $1 OR lower(p.keywords) LIKE $1 OR lower(p.details) LIKE $1 OR
      lower(p.name_ta) LIKE $1 OR lower(p.plant_used_ta) LIKE $1 OR lower(p.details_ta) LIKE $1)
     GROUP BY p.id
     ORDER BY p.display_order ASC NULLS LAST, p.created_at DESC`, [like]
  ));
});

app.get('/products/by-keyword', async (req, res) => {
  const like = `%${String(req.query.name || '').toLowerCase()}%`;
  res.json(await all(`
    SELECT
      p.*,
      (SELECT MIN(price) FROM product_variants v WHERE v.product_id = p.id) AS min_price,
      (SELECT label FROM product_variants v2 WHERE v2.product_id = p.id ORDER BY price ASC LIMIT 1) AS min_label,
      COALESCE(AVG(oi.rating)::numeric(3,2), 0) AS avg_rating,
      COUNT(oi.rating) AS rating_count
    FROM products p
    LEFT JOIN order_items oi
      ON oi.product_id = p.id AND oi.rating IS NOT NULL
    WHERE p.status='approved' AND lower(p.keywords) LIKE $1
    GROUP BY p.id
    ORDER BY p.display_order ASC NULLS LAST, p.created_at DESC`, [like]));
});

// Admin list (all products with status + rating summary)
app.get('/products/admin', async (req, res) => {
  res.json(await all(`
    SELECT
      p.*,
      COALESCE(AVG(oi.rating)::numeric(3,2), 0) AS avg_rating,
      COUNT(oi.rating) AS rating_count
    FROM products p
    LEFT JOIN order_items oi
      ON oi.product_id = p.id AND oi.rating IS NOT NULL
    WHERE p.status != 'deleted'
    GROUP BY p.id
    ORDER BY p.display_order ASC NULLS LAST, p.created_at DESC`));
});
app.get('/products/pending', async (req, res) => {
  res.json(await all("SELECT * FROM products WHERE status='pending' ORDER BY created_at DESC"));
});

// Deduction of stock for an order (idempotent via stock_deducted flag)
async function deductStockForOrder(orderId) {
  try {
    const flag = await one('SELECT stock_deducted FROM orders WHERE id=$1', [orderId]);
    if (flag && flag.stock_deducted === true) return false;

    const items = await all('SELECT product_id, variant_id, quantity FROM order_items WHERE order_id=$1', [orderId]);
    for (const it of items) {
      if (it.variant_id) {
        await pool.query('UPDATE product_variants SET stock_available = stock_available - $1 WHERE id=$2', [it.quantity, it.variant_id]);
      } else {
        await pool.query('UPDATE products SET stock_available = stock_available - $1 WHERE id=$2', [it.quantity, it.product_id]);
      }
      
      // Low stock alert logic
      try {
        const prod = await one('SELECT stock_available, low_stock_threshold, low_stock_alert_time, created_by, name FROM products WHERE id=$1', [it.product_id]);
        if (prod && prod.created_by) {
          const threshold = prod.low_stock_threshold != null ? Number(prod.low_stock_threshold) : 20;
          const currentStock = Number(prod.stock_available || 0);
          if (Number.isFinite(currentStock) && currentStock <= threshold) {
            const ownerId = Number(prod.created_by);
            const title = `Low stock: ${prod.name || 'Product'}`;
            const msg = `Stock for ${prod.name || 'this product'} is now ${currentStock} (alert at ${threshold}).`;
            await pool.query('INSERT INTO notifications (title, message, user_id) VALUES ($1,$2,$3)', [title, msg, ownerId]);
            const toks = await all('SELECT token FROM push_tokens WHERE user_id=$1', [ownerId]);
            if (toks.length) {
              const pushMsgs = toks.map(t => ({ to: t.token, sound: 'default', title, body: msg }));
              fetch('https://exp.host/--/api/v2/push/send', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(pushMsgs) }).catch(()=>{});
            }
          }
        }
      } catch (le) { console.warn('Low stock alert check failed:', le.message); }
    }
    await pool.query('UPDATE orders SET stock_deducted=true WHERE id=$1', [orderId]);
    return true;
  } catch (err) {
    console.error('deductStockForOrder error:', err);
    return false;
  }
}

app.get('/products/:id/reviews', async (req, res) => {
  const pid = Number(req.params.id);
  if (!Number.isFinite(pid)) return res.status(400).json({ error: 'invalid product id' });
  const rows = await all(
    `SELECT
       oi.id,
       oi.order_id,
       oi.product_id,
       oi.product_name,
       oi.quantity,
       oi.price_per_unit,
       oi.rating,
       oi.review,
       o.user_id,
       o.created_at AS order_created_at,
       u.full_name,
       u.number
     FROM order_items oi
     JOIN orders o ON oi.order_id = o.id
     JOIN users u ON o.user_id = u.id
     WHERE oi.product_id = $1 AND oi.rating IS NOT NULL
     ORDER BY o.created_at DESC, oi.id DESC`,
    [pid]
  );
  res.json(rows);
});

app.get('/products/:id', async (req, res) => {
  const r = await one('SELECT * FROM products WHERE id=$1', [req.params.id]);
  if (!r) return res.status(404).json({ error: 'not found' });
  res.json(r);
});

app.post('/products', async (req, res) => {
  const p = req.body || {};
  const createdBy = p.created_by ? Number(p.created_by) : null;
  const creatorRole = p.creator_role != null ? Number(p.creator_role) : null; // 1=vendor,2=master
  const status = creatorRole === 2 ? 'approved' : 'pending';
  const lowThreshold = p.low_stock_threshold != null ? Number(p.low_stock_threshold) : 20;
  const alertTime = p.low_stock_alert_time ? String(p.low_stock_alert_time) : null;
  const displayOrder = p.display_order != null ? Number(p.display_order) : null;
  const r = await one(
    `INSERT INTO products (name, plant_used, keywords, details, name_ta, plant_used_ta, details_ta, image, unit, seller_name, stock_available, cost_per_unit, low_stock_threshold, low_stock_alert_time, status, created_by, display_order)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING id`,
    [p.name, p.plant_used, p.keywords, p.details, p.name_ta ?? null, p.plant_used_ta ?? null, p.details_ta ?? null, p.image ?? null, p.unit ?? null, p.seller_name ?? null, Number(p.stock_available || 0), Number(p.cost_per_unit || 0), lowThreshold, alertTime, status, createdBy, displayOrder]
  );
  res.json(r);
});

// Admin review products (approve/reject)
app.patch('/products/:id/review', async (req, res) => {
  const { status, note, reviewer_id } = req.body || {};
  const statusLower = String(status || '').toLowerCase();
  if (!['approved','rejected','pending'].includes(statusLower)) return res.status(400).json({ error: 'invalid status' });

  // Update review fields
  await pool.query(
    'UPDATE products SET status=$1, review_note=$2, reviewed_by=$3, reviewed_at=now(), updated_at=now() WHERE id=$4',
    [statusLower, note || null, reviewer_id || null, req.params.id]
  );

  // If a pending vendor product is rejected and has no order history, delete it
  if (statusLower === 'rejected') {
    try {
      const ref = await one('SELECT 1 FROM order_items WHERE product_id=$1 LIMIT 1', [req.params.id]);
      if (!ref) {
        await pool.query('DELETE FROM products WHERE id=$1', [req.params.id]);
        return res.json({ ok: true, deleted: true });
      }
    } catch (e) {
      console.warn('Failed to delete rejected product:', e.message);
    }
  }

  res.json({ ok: true, deleted: false });
});

app.patch('/products/:id', async (req, res) => {
  const allowed = ['name','plant_used','keywords','details','name_ta','plant_used_ta','details_ta','image','unit','seller_name','stock_available','cost_per_unit','low_stock_threshold','low_stock_alert_time','display_order'];
  const set = []; const vals = []; let i = 1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE products SET ${set.join(', ')}, updated_at = now() WHERE id = $${i}`, vals);
  res.json({ ok: true });
});

// Renumber all products sequentially based on creation date
app.post('/products/renumber', async (req, res) => {
  try {
    await pool.query(`
      WITH numbered_products AS (
        SELECT id, ROW_NUMBER() OVER (ORDER BY created_at ASC) as row_num
        FROM products
        WHERE status != 'deleted'
      )
      UPDATE products
      SET display_order = numbered_products.row_num
      FROM numbered_products
      WHERE products.id = numbered_products.id
    `);
    res.json({ ok: true });
  } catch (e) {
    console.error('Renumber error:', e);
    res.status(500).json({ error: 'failed to renumber products' });
  }
});

app.delete('/products/:id', async (req, res) => {
  try {
    const id = req.params.id;
    // Prevent deleting a product that appears in order_items (preserve order history integrity)
    const ref = await one('SELECT 1 FROM order_items WHERE product_id=$1 LIMIT 1', [id]);
    if (ref) {
      // If order history exists, perform a soft-delete by setting status to 'deleted'
      await pool.query("UPDATE products SET status='deleted', updated_at=now() WHERE id=$1", [id]);
      return res.json({ ok: true, softDeleted: true });
    }
    // No order history: hard delete is safe
    await pool.query('DELETE FROM products WHERE id=$1', [id]);
    res.json({ ok: true, deleted: true });
  } catch (e) {
    console.error('Delete product error:', e);
    res.status(500).json({ error: 'failed to delete product' });
  }
});

// Variants
app.get('/products/:id/variants', async (req, res) => {
  const rows = await all('SELECT id, product_id, label, price, stock_available FROM product_variants WHERE product_id=$1 ORDER BY price ASC', [req.params.id]);
  res.json(rows);
});
app.post('/products/:id/variants', async (req, res) => {
  const { label, price, stock_available } = req.body || {};
  const v = await one(`
    INSERT INTO product_variants (product_id, label, price, stock_available)
    VALUES ($1,$2,$3,$4)
    ON CONFLICT (product_id, label)
    DO UPDATE SET price=EXCLUDED.price, stock_available=EXCLUDED.stock_available, updated_at=now()
    RETURNING id`, [req.params.id, label, Number(price), Number(stock_available||0)]);
  res.json(v);
});
app.patch('/variants/:id', async (req, res) => {
  const allowed = ['label','price','stock_available']; const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE product_variants SET ${set.join(', ')}, updated_at=now() WHERE id=$${i}` , vals);
  res.json({ ok: true });
});
app.delete('/variants/:id', async (req, res) => {
  await pool.query('DELETE FROM product_variants WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Keywords
app.get('/keywords', async (req, res) => {
  res.json(await all('SELECT * FROM keywords ORDER BY name ASC'));
});

// Crops
app.get('/crops', async (req, res) => {
  res.json(await all('SELECT * FROM crops ORDER BY name ASC'));
});

app.post('/crops', async (req, res) => {
  const { name, name_ta, image } = req.body || {};
  try {
    const r = await one('INSERT INTO crops (name, name_ta, image) VALUES ($1,$2,$3) RETURNING id', [name, name_ta || null, image || null]);
    res.json(r);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'exists' });
    console.error(e); res.status(500).json({ error: 'create crop failed' });
  }
});

app.patch('/crops/:id', async (req, res) => {
  const allowed = ['name','name_ta','image']; const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE crops SET ${set.join(', ')}, updated_at=now() WHERE id=$${i}`, vals);
  res.json({ ok: true });
});

app.delete('/crops/:id', async (req, res) => {
  await pool.query('DELETE FROM crops WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Crop guides
app.get('/crops/:id/guide', async (req, res) => {
  const lang = String(req.query.lang || 'en');
  const g = await one('SELECT * FROM crop_guides WHERE crop_id=$1 AND language=$2', [req.params.id, lang]);
  // Return bilingual data regardless of requested lang
  const pests = await all('SELECT id, crop_id, name, name_ta, description, description_ta, management, management_ta FROM crop_pests WHERE crop_id=$1 ORDER BY name ASC', [req.params.id]);
  const diseases = await all('SELECT id, crop_id, name, name_ta, description, description_ta, management, management_ta FROM crop_diseases WHERE crop_id=$1 ORDER BY name ASC', [req.params.id]);

  // Attach images for each pest/disease
  const pestIds = pests.map(p => p.id);
  const diseaseIds = diseases.map(d => d.id);
  const pestImages = pestIds.length ? await all('SELECT * FROM crop_pest_images WHERE pest_id = ANY($1::bigint[]) ORDER BY id', [pestIds]) : [];
  const diseaseImages = diseaseIds.length ? await all('SELECT * FROM crop_disease_images WHERE disease_id = ANY($1::bigint[]) ORDER BY id', [diseaseIds]) : [];
  const imgsByPest = pestImages.reduce((m, r) => { (m[r.pest_id] ||= []).push({ id: r.id, image: r.image_url, caption: r.caption, caption_ta: r.caption_ta }); return m; }, {});
  const imgsByDisease = diseaseImages.reduce((m, r) => { (m[r.disease_id] ||= []).push({ id: r.id, image: r.image_url, caption: r.caption, caption_ta: r.caption_ta }); return m; }, {});
  const pestsWithImages = pests.map(p => ({ ...p, images: imgsByPest[p.id] || [] }));
  const diseasesWithImages = diseases.map(d => ({ ...d, images: imgsByDisease[d.id] || [] }));

  res.json({ guide: g || { crop_id: Number(req.params.id), language: lang }, pests: pestsWithImages, diseases: diseasesWithImages });
});

app.put('/crops/:id/guide', async (req, res) => {
  const { language, cultivation_guide, pest_management, disease_management } = req.body || {};
  const lang = language || 'en';
  await pool.query(
    `INSERT INTO crop_guides (crop_id, language, cultivation_guide, pest_management, disease_management)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (crop_id, language)
     DO UPDATE SET cultivation_guide=EXCLUDED.cultivation_guide, pest_management=EXCLUDED.pest_management, disease_management=EXCLUDED.disease_management, updated_at=now()`,
    [req.params.id, lang, cultivation_guide || null, pest_management || null, disease_management || null]
  );
  res.json({ ok: true });
});

// Pests
app.get('/crops/:id/pests', async (req, res) => {
  res.json(await all('SELECT id, crop_id, name, name_ta, description, description_ta, management, management_ta FROM crop_pests WHERE crop_id=$1 ORDER BY name ASC', [req.params.id]));
});
app.post('/crops/:id/pests', async (req, res) => {
  // Legacy: single-language insert (kept for compatibility)
  const { language, name, description, management } = req.body || {};
  const lang = (language || 'en').toLowerCase();
  if (lang === 'ta') {
    const r = await one('INSERT INTO crop_pests (crop_id, language, name_ta, description_ta, management_ta) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.params.id, 'ta', name, description || null, management || null]);
    return res.json(r);
  }
  const r = await one('INSERT INTO crop_pests (crop_id, language, name, description, management) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.params.id, 'en', name, description || null, management || null]);
  res.json(r);
});
app.post('/crops/:id/pests-both', async (req, res) => {
  const { name_en, name_ta, description_en, description_ta, management_en, management_ta } = req.body || {};
  const nameUnique = String((name_en || name_ta || '')).trim();
  if (!nameUnique) return res.status(400).json({ error: 'name required' });
  const r = await one(
    `INSERT INTO crop_pests (crop_id, language, name, name_ta, description, description_ta, management, management_ta)
     VALUES ($1,'en',$2,$3,$4,$5,$6,$7)
     ON CONFLICT (crop_id, language, name)
     DO UPDATE SET 
       name_ta = COALESCE(EXCLUDED.name_ta, crop_pests.name_ta),
       description = COALESCE(EXCLUDED.description, crop_pests.description),
       description_ta = COALESCE(EXCLUDED.description_ta, crop_pests.description_ta),
       management = COALESCE(EXCLUDED.management, crop_pests.management),
       management_ta = COALESCE(EXCLUDED.management_ta, crop_pests.management_ta)
     RETURNING id`,
    [req.params.id, nameUnique, name_ta || null, description_en || null, description_ta || null, management_en || null, management_ta || null]
  );
  res.json(r);
});
app.post('/pests/:id/images', async (req, res) => {
  const { image, caption, caption_ta } = req.body || {};
  const r = await one('INSERT INTO crop_pest_images (pest_id, image_url, caption, caption_ta) VALUES ($1,$2,$3,$4) RETURNING id', [req.params.id, image, caption || null, caption_ta || null]);
  res.json(r);
});
app.get('/pests/:id/images', async (req, res) => {
  res.json(await all('SELECT id, image_url as image, caption, caption_ta FROM crop_pest_images WHERE pest_id=$1 ORDER BY id', [req.params.id]));
});

// Diseases
app.get('/crops/:id/diseases', async (req, res) => {
  res.json(await all('SELECT id, crop_id, name, name_ta, description, description_ta, management, management_ta FROM crop_diseases WHERE crop_id=$1 ORDER BY name ASC', [req.params.id]));
});
app.post('/crops/:id/diseases', async (req, res) => {
  // Legacy single-language insert
  const { language, name, description, management } = req.body || {};
  const lang = (language || 'en').toLowerCase();
  if (lang === 'ta') {
    const r = await one('INSERT INTO crop_diseases (crop_id, language, name_ta, description_ta, management_ta) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.params.id, 'ta', name, description || null, management || null]);
    return res.json(r);
  }
  const r = await one('INSERT INTO crop_diseases (crop_id, language, name, description, management) VALUES ($1,$2,$3,$4,$5) RETURNING id', [req.params.id, 'en', name, description || null, management || null]);
  res.json(r);
});
app.post('/crops/:id/diseases-both', async (req, res) => {
  const { name_en, name_ta, description_en, description_ta, management_en, management_ta } = req.body || {};
  const nameUnique = String((name_en || name_ta || '')).trim();
  if (!nameUnique) return res.status(400).json({ error: 'name required' });
  const r = await one(
    `INSERT INTO crop_diseases (crop_id, language, name, name_ta, description, description_ta, management, management_ta)
     VALUES ($1,'en',$2,$3,$4,$5,$6,$7)
     ON CONFLICT (crop_id, language, name)
     DO UPDATE SET 
       name_ta = COALESCE(EXCLUDED.name_ta, crop_diseases.name_ta),
       description = COALESCE(EXCLUDED.description, crop_diseases.description),
       description_ta = COALESCE(EXCLUDED.description_ta, crop_diseases.description_ta),
       management = COALESCE(EXCLUDED.management, crop_diseases.management),
       management_ta = COALESCE(EXCLUDED.management_ta, crop_diseases.management_ta)
     RETURNING id`,
    [req.params.id, nameUnique, name_ta || null, description_en || null, description_ta || null, management_en || null, management_ta || null]
  );
  res.json(r);
});
app.post('/diseases/:id/images', async (req, res) => {
  const { image, caption, caption_ta } = req.body || {};
  const r = await one('INSERT INTO crop_disease_images (disease_id, image_url, caption, caption_ta) VALUES ($1,$2,$3,$4) RETURNING id', [req.params.id, image, caption || null, caption_ta || null]);
  res.json(r);
});
app.get('/diseases/:id/images', async (req, res) => {
  res.json(await all('SELECT id, image_url as image, caption, caption_ta FROM crop_disease_images WHERE disease_id=$1 ORDER BY id', [req.params.id]));
});

// Update pest/disease (for Masters management)
app.patch('/pests/:id', async (req, res) => {
  const allowed = ['name','name_ta','description','description_ta','management','management_ta'];
  const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE crop_pests SET ${set.join(', ')}, updated_at=now() WHERE id=$${i}`, vals);
  res.json({ ok: true });
});
app.patch('/diseases/:id', async (req, res) => {
  const allowed = ['name','name_ta','description','description_ta','management','management_ta'];
  const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE crop_diseases SET ${set.join(', ')}, updated_at=now() WHERE id=$${i}`, vals);
  res.json({ ok: true });
});

// Delete pest/disease (for Masters management)
app.delete('/pests/:id', async (req, res) => {
  await pool.query('DELETE FROM crop_pests WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});
app.delete('/diseases/:id', async (req, res) => {
  await pool.query('DELETE FROM crop_diseases WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

app.post('/keywords', async (req, res) => {
  try {
    // Preserve original casing; only trim whitespace
    const raw = String(req.body?.name || '').trim();
    if (!raw) return res.status(400).json({ error: 'name required' });
    const r = await one('INSERT INTO keywords (name) VALUES ($1) RETURNING id', [raw]);
    res.json(r);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'exists' });
    throw e;
  }
});

app.delete('/keywords/:id', async (req, res) => {
  await pool.query('DELETE FROM keywords WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Scanner plants
app.get('/scan-plants', async (req, res) => {
  res.json(await all('SELECT * FROM scan_plants ORDER BY name ASC'));
});
app.post('/scan-plants', async (req, res) => {
  const { name, name_ta } = req.body || {};
  try {
    const r = await one('INSERT INTO scan_plants (name, name_ta) VALUES ($1,$2) RETURNING id', [String(name).trim(), name_ta || null]);
    res.json(r);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'exists' });
    console.error(e); res.status(500).json({ error: 'failed' });
  }
});
app.delete('/scan-plants/:id', async (req, res) => {
  await pool.query('DELETE FROM scan_plants WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Improved Technologies: public API
app.get('/improved-categories', async (req, res) => {
  const rows = await all('SELECT * FROM improved_categories ORDER BY name_en ASC', []);
  res.json(rows);
});

app.post('/improved-categories', async (req, res) => {
  try {
    let { slug, name_en, name_ta } = req.body || {};
    name_en = String(name_en || '').trim();
    if (!name_en) return res.status(400).json({ error: 'name_en required' });

    let base = String(slug || name_en)
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!base) base = 'category';

    const r = await one(
      'INSERT INTO improved_categories (slug, name_en, name_ta) VALUES ($1,$2,$3) RETURNING id',
      [base, name_en, name_ta ? String(name_ta).trim() : null]
    );
    res.json(r);
  } catch (e) {
    if (String(e.message || '').toLowerCase().includes('unique')) {
      return res.status(400).json({ error: 'exists' });
    }
    console.error(e);
    res.status(500).json({ error: 'failed' });
  }
});

app.patch('/improved-categories/:id', async (req, res) => {
  const { name_en, name_ta, slug } = req.body || {};
  const set = []; const vals = []; let i = 1;
  if (name_en !== undefined) { set.push(`name_en=$${i++}`); vals.push(name_en); }
  if (name_ta !== undefined) { set.push(`name_ta=$${i++}`); vals.push(name_ta); }
  if (slug !== undefined) { set.push(`slug=$${i++}`); vals.push(slug); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE improved_categories SET ${set.join(', ')} WHERE id=$${i}`, vals);
  res.json({ ok: true });
});

app.delete('/improved-categories/:id', async (req, res) => {
  try {
    // Delete all related articles and images
    const arts = await all('SELECT id FROM improved_articles WHERE category_id=$1', [req.params.id]);
    const artIds = arts.map(a => a.id);
    if (artIds.length) {
      await pool.query('DELETE FROM improved_article_images WHERE article_id = ANY($1::bigint[])', [artIds]);
      await pool.query('DELETE FROM improved_articles WHERE category_id=$1', [req.params.id]);
    }
    await pool.query('DELETE FROM improved_categories WHERE id=$1', [req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error('Delete category error:', e);
    res.status(500).json({ error: 'failed' });
  }
});

app.get('/improved-articles', async (req, res) => {
  const slug = String(req.query.categorySlug || '').trim();
  const lang = String(req.query.lang || 'en').toLowerCase() === 'ta' ? 'ta' : 'en';
  if (!slug) return res.status(400).json({ error: 'categorySlug required' });
  const cat = await one('SELECT id FROM improved_categories WHERE slug=$1', [slug]);
  if (!cat) return res.json([]);
  const rows = await all('SELECT * FROM improved_articles WHERE category_id=$1 ORDER BY created_at DESC', [cat.id]);
  // No extra processing; client picks language-specific fields
  res.json(rows);
});

app.get('/improved-articles/:id', async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) return res.status(400).json({ error: 'invalid id' });
  const art = await one('SELECT * FROM improved_articles WHERE id=$1', [id]);
  if (!art) return res.status(404).json({ error: 'not_found' });
  const images = await all('SELECT * FROM improved_article_images WHERE article_id=$1 ORDER BY COALESCE(position,9999), id', [id]);
  res.json({ ...art, images });
});

// Improved Technologies: admin API (no strict auth yet, rely on app-side role)
app.post('/improved-articles', async (req, res) => {
  const { categorySlug, heading_en, heading_ta, subheading_en, subheading_ta, body_en, body_ta } = req.body || {};
  const slug = String(categorySlug || '').trim();
  if (!slug || !heading_en) return res.status(400).json({ error: 'categorySlug and heading_en required' });
  const cat = await one('SELECT id FROM improved_categories WHERE slug=$1', [slug]);
  if (!cat) return res.status(400).json({ error: 'invalid categorySlug' });
  const r = await one(
    `INSERT INTO improved_articles (category_id, heading_en, heading_ta, subheading_en, subheading_ta, body_en, body_ta)
     VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [cat.id, heading_en, heading_ta || null, subheading_en || null, subheading_ta || null, body_en || null, body_ta || null]
  );
  res.json(r);
});

app.patch('/improved-articles/:id', async (req, res) => {
  const allowed = ['heading_en','heading_ta','subheading_en','subheading_ta','body_en','body_ta'];
  const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE improved_articles SET ${set.join(', ')}, updated_at=now() WHERE id=$${i}`, vals);
  res.json({ ok: true });
});

app.delete('/improved-articles/:id', async (req, res) => {
  await pool.query('DELETE FROM improved_article_images WHERE article_id=$1', [req.params.id]);
  await pool.query('DELETE FROM improved_articles WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

app.post('/improved-articles/:id/images', async (req, res) => {
  const { image, public_id, caption_en, caption_ta, position } = req.body || {};
  if (!image) return res.status(400).json({ error: 'image required' });
  const r = await one(
    'INSERT INTO improved_article_images (article_id, image_url, public_id, caption_en, caption_ta, position) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [req.params.id, image, public_id || null, caption_en || null, caption_ta || null, position != null ? Number(position) : null]
  );
  res.json(r);
});

app.patch('/improved-article-images/:id', async (req, res) => {
  const allowed = ['caption_en','caption_ta','position'];
  const set=[]; const vals=[]; let i=1;
  for (const k of allowed) if (k in req.body) { set.push(`${k}=$${i++}`); vals.push(req.body[k]); }
  if (!set.length) return res.json({ ok: true });
  vals.push(req.params.id);
  await pool.query(`UPDATE improved_article_images SET ${set.join(', ')} WHERE id=$${i}`, vals);
  res.json({ ok: true });
});

app.delete('/improved-article-images/:id', async (req, res) => {
  await pool.query('DELETE FROM improved_article_images WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Cart
app.get('/cart', async (req, res) => {
  const userId = Number(req.query.userId);
  res.json(await all(
    `SELECT ci.*, p.name, p.name_ta, p.image,
            COALESCE(v.price, p.cost_per_unit) as cost_per_unit,
            COALESCE(v.label, NULL) as variant_label,
            v.id AS variant_id
     FROM cart_items ci
     JOIN products p ON ci.product_id = p.id
     LEFT JOIN product_variants v ON ci.variant_id = v.id
     WHERE ci.user_id = $1 ORDER BY ci.created_at DESC`, [userId]
  ));
});

app.post('/cart/add', async (req, res) => {
  const { userId, productId, quantity, variantId } = req.body || {};
  const ex = await one('SELECT 1 FROM cart_items WHERE user_id=$1 AND product_id=$2 AND (variant_id IS NOT DISTINCT FROM $3)', [userId, productId, variantId || null]);
  if (ex) await pool.query('UPDATE cart_items SET quantity = quantity + $1 WHERE user_id=$2 AND product_id=$3 AND (variant_id IS NOT DISTINCT FROM $4)', [quantity || 1, userId, productId, variantId || null]);
  else await pool.query('INSERT INTO cart_items (user_id, product_id, quantity, variant_id) VALUES ($1,$2,$3,$4)', [userId, productId, quantity || 1, variantId || null]);
  res.json({ ok: true });
});

app.patch('/cart/item', async (req, res) => {
  const { userId, productId, quantity, variantId } = req.body || {};
  if (quantity <= 0) await pool.query('DELETE FROM cart_items WHERE user_id=$1 AND product_id=$2 AND (variant_id IS NOT DISTINCT FROM $3)', [userId, productId, variantId || null]);
  else await pool.query('UPDATE cart_items SET quantity=$1 WHERE user_id=$2 AND product_id=$3 AND (variant_id IS NOT DISTINCT FROM $4)', [quantity, userId, productId, variantId || null]);
  res.json({ ok: true });
});

app.delete('/cart/item', async (req, res) => {
  const { userId, productId, variantId } = req.body || {};
  await pool.query('DELETE FROM cart_items WHERE user_id=$1 AND product_id=$2 AND (variant_id IS NOT DISTINCT FROM $3)', [userId, productId, variantId || null]);
  res.json({ ok: true });
});

app.delete('/cart/clear', async (req, res) => {
  const userId = Number(req.query.userId);
  await pool.query('DELETE FROM cart_items WHERE user_id=$1', [userId]);
  res.json({ ok: true });
});

app.get('/cart/total', async (req, res) => {
  const userId = Number(req.query.userId);
  const r = await one(
    `SELECT COALESCE(SUM(ci.quantity * COALESCE(v.price, p.cost_per_unit)),0) as total
     FROM cart_items ci 
     JOIN products p ON ci.product_id = p.id 
     LEFT JOIN product_variants v ON ci.variant_id = v.id
     WHERE ci.user_id = $1`, [userId]
  );
  res.json(r || { total: 0 });
});

// Orders
app.post('/orders', async (req, res) => {
  const { userId, paymentMethod, bookingAddress, deliveryAddress, note } = req.body || {};
  const cartItems = await all(
    `SELECT ci.product_id, ci.variant_id, ci.quantity, p.name,
            COALESCE(v.price, p.cost_per_unit) as price,
            v.label as variant_label
     FROM cart_items ci 
     JOIN products p ON ci.product_id = p.id 
     LEFT JOIN product_variants v ON ci.variant_id = v.id
     WHERE ci.user_id = $1`, [userId]
  );
  if (!cartItems.length) return res.status(400).json({ error: 'Cart is empty' });
  const total = (await one(
    `SELECT COALESCE(SUM(ci.quantity * COALESCE(v.price, p.cost_per_unit)),0) as total
     FROM cart_items ci 
     JOIN products p ON ci.product_id = p.id 
     LEFT JOIN product_variants v ON ci.variant_id = v.id
     WHERE ci.user_id = $1`, [userId]
  )).total || 0;
  const o = await one(
    'INSERT INTO orders (user_id, total_amount, payment_method, booking_address, delivery_address, status, status_note, payment_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
    [userId, total, paymentMethod, bookingAddress || null, deliveryAddress || null, 'pending', note || null, 'unpaid']
  );
  // Record initial timeline status as "pending" at order creation
  try {
    await pool.query(
      'INSERT INTO order_status_history (order_id, status, note) VALUES ($1,$2,$3)',
      [o.id, 'pending', note || null]
    );
  } catch {}
  for (const it of cartItems) {
    await pool.query(
      'INSERT INTO order_items (order_id, product_id, product_name, quantity, price_per_unit, variant_id, variant_label) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [o.id, it.product_id, it.name, it.quantity, it.price, it.variant_id || null, it.variant_label || null]
    );
  }
  await pool.query('DELETE FROM cart_items WHERE user_id=$1', [userId]);
  res.json({ id: o.id });
});

// Razorpay: create Payment Link for online payment (test/production based on keys)
app.post('/payments/razorpay/link', async (req, res) => {
  try {
    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) {
      return res.status(500).json({ error: 'razorpay_not_configured' });
    }
    const { userId, bookingAddress, deliveryAddress, note } = req.body || {};
    const uid = Number(userId);
    if (!uid) return res.status(400).json({ error: 'invalid_userId' });

    // Reuse cart + total logic from order creation to avoid trusting client amount
    const cartItems = await all(
      `SELECT ci.product_id, ci.variant_id, ci.quantity, p.name,
              COALESCE(v.price, p.cost_per_unit) as price,
              v.label as variant_label
       FROM cart_items ci 
       JOIN products p ON ci.product_id = p.id 
       LEFT JOIN product_variants v ON ci.variant_id = v.id
       WHERE ci.user_id = $1`, [uid]
    );
    if (!cartItems.length) return res.status(400).json({ error: 'Cart is empty' });

    const totalRow = await one(
      `SELECT COALESCE(SUM(ci.quantity * COALESCE(v.price, p.cost_per_unit)),0) as total
       FROM cart_items ci 
       JOIN products p ON ci.product_id = p.id 
       LEFT JOIN product_variants v ON ci.variant_id = v.id
       WHERE ci.user_id = $1`, [uid]
    );
    const totalAmount = Number(totalRow?.total || 0);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return res.status(400).json({ error: 'invalid_amount' });
    }

    // Create a pending order locally with payment_method = 'razorpay'
    const order = await one(
      'INSERT INTO orders (user_id, total_amount, payment_method, booking_address, delivery_address, status, status_note, payment_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id',
      [uid, totalAmount, 'razorpay', bookingAddress || null, deliveryAddress || null, 'pending', note || null, 'unpaid']
    );

    // Record initial pending status in timeline for Razorpay orders as well
    try {
      await pool.query(
        'INSERT INTO order_status_history (order_id, status, note) VALUES ($1,$2,$3)',
        [order.id, 'pending', note || null]
      );
    } catch {}

    // Snapshot current cart into order_items (do NOT clear cart yet; clear only on successful payment)
    for (const it of cartItems) {
      await pool.query(
        'INSERT INTO order_items (order_id, product_id, product_name, quantity, price_per_unit, variant_id, variant_label) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [order.id, it.product_id, it.name, it.quantity, it.price, it.variant_id || null, it.variant_label || null]
      );
    }

    // Optional: fetch basic user info for Razorpay customer contact
    let customer = null;
    try {
      customer = await one('SELECT number, full_name FROM users WHERE id=$1', [uid]);
    } catch {}

    const authHeader = 'Basic ' + Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString('base64');

    const payload = {
      amount: Math.round(totalAmount * 100), // in paise
      currency: 'INR',
      description: `Order #${order.id}`,
      reference_id: String(order.id),
      callback_url: RAZORPAY_CALLBACK_URL || undefined,
      callback_method: RAZORPAY_CALLBACK_URL ? 'get' : undefined,
      notes: {
        app_order_id: String(order.id),
        user_id: String(uid),
      },
      customer: customer
        ? {
            name: customer.full_name || undefined,
            contact: customer.number || undefined,
          }
        : undefined,
      upi_link: true, // Only show UPI payment options
    };

    const resp = await fetch(`${RAZORPAY_BASE_URL}/payment_links`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify(payload),
    });

    const json = await resp.json().catch(() => null);
    if (!resp.ok || !json?.short_url) {
      console.error('Razorpay link error:', json || resp.statusText);
      return res.status(400).json({ error: 'razorpay_failed', details: json || resp.statusText });
    }

    return res.json({
      orderId: order.id,
      amount: totalAmount.toFixed(2),
      payment_link_id: json.id,
      payment_link_url: json.short_url,
      status: json.status,
    });
  } catch (e) {
    console.error('Razorpay link error:', e);
    return res.status(500).json({ error: 'razorpay_link_failed' });
  }
});

app.get('/orders', async (req, res) => {
  const userId = Number(req.query.userId);
  res.json(await all('SELECT * FROM orders WHERE user_id=$1 ORDER BY created_at DESC', [userId]));
});

// Single order by id (used by mobile app to poll payment status)
app.get('/order/:id', async (req, res) => {
  const row = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!row) return res.status(404).json({ error: 'not_found' });
  res.json(row);
});

app.get('/orders/:id/items', async (req, res) => {
  res.json(await all('SELECT * FROM order_items WHERE order_id=$1 ORDER BY id', [req.params.id]));
});

// Rate a specific order item (per-product rating within an order)
app.patch('/order-items/:id/rating', async (req, res) => {
  const { rating, review } = req.body || {};
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) {
    return res.status(400).json({ error: 'invalid rating' });
  }
  let reviewText = typeof review === 'string' ? review.trim() : '';
  // Enforce ~100 word limit server-side as a safeguard
  if (reviewText) {
    const words = reviewText.split(/\s+/).filter(Boolean);
    if (words.length > 100) {
      return res.status(400).json({ error: 'review too long (max 100 words)' });
    }
  }
  try {
    // Explicitly cast id to bigint to match the database column type
    await pool.query('UPDATE order_items SET rating=$1, review=$2 WHERE id=$3::bigint', [r, reviewText || null, req.params.id]);
    res.json({ ok: true });
  } catch (e) {
    console.error('Error updating rating:', e);
    res.status(500).json({ error: 'failed', details: e.message });
  }
});

app.get('/orders/:id/status-history', async (req, res) => {
  const rows = await all('SELECT status, note, created_at FROM order_status_history WHERE order_id=$1 ORDER BY created_at ASC, id ASC', [req.params.id]);
  res.json(rows);
});

app.get('/orders/all', async (req, res) => {
  res.json(await all('SELECT o.*, u.full_name, u.number FROM orders o JOIN users u ON o.user_id=u.id ORDER BY o.created_at DESC'));
});

// Razorpay callback to mark orders as paid (for Payment Links)
app.get('/payments/razorpay/callback', async (req, res) => {
  try {
    const refId = typeof req.query.razorpay_payment_link_reference_id === 'string'
      ? req.query.razorpay_payment_link_reference_id
      : undefined;
    const status = typeof req.query.razorpay_payment_link_status === 'string'
      ? req.query.razorpay_payment_link_status
      : undefined;
    const paymentId = typeof req.query.razorpay_payment_id === 'string'
      ? req.query.razorpay_payment_id
      : undefined;
    if (!refId) {
      return res.status(400).send('Missing reference id');
    }
    const orderId = Number(refId);
    if (!Number.isFinite(orderId)) {
      return res.status(400).send('Invalid reference id');
    }

    // For demo/testing: trust Razorpay callback status; in production also
    // verify via Razorpay Orders/Payments API or webhook signature.
    if (status) {
      const st = status.toLowerCase();
      if (st === 'paid') {
        // Mark Razorpay payment as paid and auto-confirm the order.
        // This "confirmed" timestamp is used for the Confirmed step in the order timeline.
        await pool.query(
          `UPDATE orders
           SET payment_status = 'paid',
               status = CASE WHEN status IN ('pending') THEN 'confirmed' ELSE status END,
               status_note = COALESCE(status_note, 'Paid via Razorpay')
           WHERE id = $1`,
          [orderId]
        );
        try {
          // Record the confirmation time based on Razorpay payment completion.
          await pool.query(
            'INSERT INTO order_status_history (order_id, status, note) VALUES ($1,$2,$3)',
            [orderId, 'confirmed', paymentId || null]
          );
          // Deduct stock now that it's confirmed/paid
          await deductStockForOrder(orderId);
        } catch {}

        // On successful payment, clear cart for this user
        try {
          const o = await one('SELECT user_id FROM orders WHERE id=$1', [orderId]);
          if (o && o.user_id) {
            await pool.query('DELETE FROM cart_items WHERE user_id=$1', [o.user_id]);
          }
        } catch (ce) {
          console.warn('Failed to clear cart after Razorpay payment:', ce.message);
        }
      } else if (st === 'cancelled' || st === 'failed' || st === 'expired') {
        await pool.query(
          `UPDATE orders
           SET payment_status = 'failed',
               status_note = COALESCE(status_note, 'Payment failed or cancelled via Razorpay')
           WHERE id = $1`,
          [orderId]
        );
        try {
          await pool.query(
            'INSERT INTO order_status_history (order_id, status, note) VALUES ($1,$2,$3)',
            [orderId, 'payment_failed', paymentId || null]
          );
        } catch {}
      }
    }

    res.status(200).send(
      '<html><body><h2>Payment status recorded.</h2><p>You can now return to the app.</p></body></html>'
    );
  } catch (e) {
    console.error('Razorpay callback error:', e);
    res.status(500).send('Error processing payment callback');
  }
});

// Users basic export (name, number, role)
app.get('/users-basic', async (req, res) => {
  // Include is_admin so clients can filter by role (e.g., Vendor/Master/User)
  res.json(await all('SELECT id, full_name, number, is_admin FROM users ORDER BY created_at ASC'));
});

app.get('/admin/export-orders-detailed', async (req, res) => {
  const { start, end } = req.query;
  if (!start || !end) return res.status(400).json({ error: 'start and end dates required' });
  
  // start and end should be in a format Postgres can parse, e.g. '2024-04-01'
  const query = `
    SELECT 
      oi.created_at as date,
      o.id as bill_no,
      p.seller_name,
      p.keywords as category,
      oi.product_name,
      u.full_name as buyer_name,
      oi.quantity,
      oi.price_per_unit as price
    FROM order_items oi
    JOIN orders o ON oi.order_id = o.id
    JOIN products p ON oi.product_id = p.id
    JOIN users u ON o.user_id = u.id
    WHERE oi.created_at >= $1 AND oi.created_at <= $2 AND o.status != 'cancelled'
    ORDER BY oi.created_at DESC
  `;
  
  try {
    const rows = await all(query, [start, end]);
    res.json(rows);
  } catch (e) {
    console.error('Export error:', e);
    res.status(500).json({ error: 'failed' });
  }
});

// Notifications APIs
app.get('/notifications', async (req, res) => {
  const userId = req.query.userId ? Number(req.query.userId) : null;
  
  // Auto-cleanup expired notifications
  try {
  } catch (e) {
    console.error('Notification cleanup error:', e);
  }

  if (userId) {
    res.json(await all('SELECT * FROM notifications WHERE user_id IS NULL OR user_id=$1 ORDER BY created_at DESC', [userId]));
  } else {
    res.json(await all('SELECT * FROM notifications WHERE user_id IS NULL ORDER BY created_at DESC'));
  }
});
app.post('/notifications', async (req, res) => {
  const { title, message, title_ta, message_ta, timeout_days } = req.body || {};
  if (!title || !message) return res.status(400).json({ error: 'title and message required' });
  
  let expires_at = null;
  if (timeout_days && Number(timeout_days) > 0) {
    expires_at = new Date();
    expires_at.setDate(expires_at.getDate() + Number(timeout_days));
  }

  const r = await one(
    'INSERT INTO notifications (title, message, title_ta, message_ta, expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id',
    [title, message, title_ta || null, message_ta || null, expires_at]
  );
app.delete('/notifications', async (req, res) => {
  try {
    await pool.query('DELETE FROM notifications');
    res.json({ ok: true });
  } catch (e) {
    console.error('Clear notifications error:', e);
    res.status(500).json({ error: 'failed' });
  }
});

// Broadcast push via Expo to all tokens (combine EN/TA for clarity)
  try {
    const rows = await all('SELECT token FROM push_tokens');
    if (rows.length) {
      const pushTitle = title_ta ? `${title} / ${title_ta}` : title;
      const pushBody = message_ta ? `${message}\n\n${message_ta}` : message;
      const msgs = rows.map(t => ({ to: t.token, sound: 'default', title: pushTitle, body: pushBody }));
      await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(msgs)
      }).catch(()=>{});
    }
  } catch {}
  res.json(r);
});

// Logistics APIs
app.get('/logistics', async (req, res) => {
  const rows = await all('SELECT * FROM logistics ORDER BY name ASC');
  res.json(rows);
});
app.post('/logistics', async (req, res) => {
  const { name, tracking_url } = req.body || {};
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'name required' });
  try {
    const r = await one('INSERT INTO logistics (name, tracking_url) VALUES ($1,$2) RETURNING id', [String(name).trim(), tracking_url || null]);
    res.json(r);
  } catch (e) {
    if (String(e.message).toLowerCase().includes('unique')) return res.status(400).json({ error: 'exists' });
    console.error(e); res.status(500).json({ error: 'failed' });
  }
});
app.delete('/logistics/:id', async (req, res) => {
  await pool.query('DELETE FROM logistics WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

app.patch('/orders/:id', async (req, res) => {
  const { status, statusNote, deliveryDate, logisticsName, trackingNumber, trackingUrl } = req.body || {};
  const set = []; const vals=[]; let i=1;
  const statusLower = typeof status === 'string' ? status.toLowerCase() : undefined;
  if (statusLower !== undefined) { set.push(`status=$${i++}`); vals.push(statusLower); }
  set.push(`updated_at=now()`);
  if (statusNote !== undefined) { set.push(`status_note=$${i++}`); vals.push(statusNote); }
  if (deliveryDate !== undefined) { set.push(`delivery_date=$${i++}`); vals.push(deliveryDate); }
  if (logisticsName !== undefined) { set.push(`logistics_name=$${i++}`); vals.push(logisticsName); }
  if (trackingNumber !== undefined) { set.push(`tracking_number=$${i++}`); vals.push(trackingNumber); }
  if (trackingUrl !== undefined) { set.push(`tracking_url=$${i++}`); vals.push(trackingUrl); }
  vals.push(req.params.id);
  await pool.query(`UPDATE orders SET ${set.join(', ')} WHERE id=$${i}`, vals);
  // Append to status history timeline if status changed
  try {
    if (statusLower !== undefined) {
      await pool.query('INSERT INTO order_status_history (order_id, status, note) VALUES ($1,$2,$3)', [req.params.id, statusLower, statusNote || null]);
    }
  } catch {}
  // On confirm or dispatch, deduct stock once (idempotent via status check in deductStockForOrder)
  try {
    if (['confirmed', 'dispatched', 'shipped', 'delivered'].includes(statusLower)) {
      await deductStockForOrder(req.params.id);
    }
  } catch (e) {
    console.warn('Stock deduction trigger failed:', e.message);
  }
  // Send notification to the order owner (user-specific)
  try {
    const o = await one('SELECT user_id FROM orders WHERE id=$1', [req.params.id]);
    if (o && o.user_id) {
      const s = (status || '').toString();
      const taMap = { pending:'நிலுவையில்', confirmed:'உறுதிப்படுத்தப்பட்டது', processing:'செயலாக்கம்', processed:'செயலாக்கப்பட்டது', dispatched:'அனுப்பப்பட்டது', shipped:'அனுப்பப்பட்டது', delivered:'அனுப்பப்பட்டது', cancelled:'ரத்து செய்யப்பட்டது', updated:'புதுப்பிக்கப்பட்டது' };
      const statusTa = taMap[(s || 'updated').toLowerCase()] || 'புதுப்பிக்கப்பட்டது';
      const title = `Order Status:${(s || 'updated').toString()}`;
      const title_ta = `ஆர்டர் நிலை:${statusTa}`;
      const msg = statusNote ? statusNote : `Your order #${req.params.id} status updated to ${s || 'updated'}`;
      const msg_ta = statusNote ? statusNote : `உங்கள் ஆர்டர் #${req.params.id} நிலை ${statusTa} ஆக புதுப்பிக்கப்பட்டது`;
      await pool.query('INSERT INTO notifications (title, message, title_ta, message_ta, user_id) VALUES ($1,$2,$3,$4,$5)', [title, msg, title_ta, msg_ta, o.user_id]);
      // Push to that user's tokens (combined)
      try {
        const toks = await all('SELECT token FROM push_tokens WHERE user_id=$1', [o.user_id]);
        if (toks.length) {
          const pushTitle = `${title} / ${title_ta}`;
          const pushBody = `${msg}\n\n${msg_ta}`;
          const msgs = toks.map(t => ({ to: t.token, sound: 'default', title: pushTitle, body: pushBody }));
          await fetch('https://exp.host/--/api/v2/push/send', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(msgs) }).catch(()=>{});
        }
      } catch {}
    }
  } catch {}
  // If order is rejected/cancelled, keep it for history but mark it as such.
  // We no longer delete the order here to preserve historical data.
  if (statusLower === 'rejected' || statusLower === 'cancelled') {
    // Already updated above in the generic patch logic
  }
  res.json({ ok: true });
});

app.delete('/orders/:id', async (req, res) => {
  await pool.query('DELETE FROM orders WHERE id=$1', [req.params.id]);
  res.json({ ok: true });
});

// Messaging APIs
app.post('/conversations', async (req, res) => {
  const { userIds, initialText, senderId } = req.body || {};
  const ids = Array.isArray(userIds) ? userIds.map(Number).filter(Boolean) : [];
  if (ids.length < 2) return res.status(400).json({ error: 'need at least two participants' });
  const conv = await one('INSERT INTO conversations DEFAULT VALUES RETURNING id', []);
  for (const uid of ids) await pool.query('INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1,$2)', [conv.id, uid]);
  if (initialText && senderId) await pool.query('INSERT INTO messages (conversation_id, sender_id, text) VALUES ($1,$2,$3)', [conv.id, Number(senderId), String(initialText)]);
  res.json({ id: conv.id });
});
app.get('/conversations', async (req, res) => {
  const userId = Number(req.query.userId);
  const rows = await all(`
    SELECT c.id,
           (SELECT text FROM messages m WHERE m.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) AS last_text,
           (SELECT created_at FROM messages m2 WHERE m2.conversation_id=c.id ORDER BY created_at DESC LIMIT 1) AS last_at,
           ARRAY(SELECT user_id FROM conversation_participants cp WHERE cp.conversation_id=c.id) AS participant_ids
    FROM conversations c
    WHERE EXISTS (SELECT 1 FROM conversation_participants cp WHERE cp.conversation_id=c.id AND cp.user_id=$1)
    ORDER BY last_at DESC NULLS LAST, c.id DESC`, [userId]);
  res.json(rows);
});
app.get('/conversations/:id/messages', async (req, res) => {
  const rows = await all('SELECT id, conversation_id, sender_id, text, created_at FROM messages WHERE conversation_id=$1 ORDER BY created_at ASC', [req.params.id]);
  res.json(rows);
});
app.post('/conversations/:id/messages', async (req, res) => {
  const { senderId, text } = req.body || {};
  if (!text || !senderId) return res.status(400).json({ error: 'text and senderId required' });
  const m = await one('INSERT INTO messages (conversation_id, sender_id, text) VALUES ($1,$2,$3) RETURNING id, created_at', [req.params.id, Number(senderId), String(text)]);
  // Notify other participants
  try {
    const parts = await all('SELECT user_id FROM conversation_participants WHERE conversation_id=$1 AND user_id<>$2', [req.params.id, Number(senderId)]);
    for (const p of parts) {
      await pool.query('INSERT INTO notifications (title, message, user_id) VALUES ($1,$2,$3)', ['New Message', text.slice(0,140), p.user_id]);
      try {
        const toks = await all('SELECT token FROM push_tokens WHERE user_id=$1', [p.user_id]);
        if (toks.length) {
          const msgs = toks.map(t => ({ to: t.token, sound: 'default', title: 'New Message', body: text.slice(0,140) }));
          await fetch('https://exp.host/--/api/v2/push/send', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(msgs) }).catch(()=>{});
        }
      } catch {}
    }
  } catch {}
  res.json({ id: m.id, created_at: m.created_at });
});

// ============ Plant Disease Analysis (Groq Vision) ============
app.post('/analyze-plant', async (req, res) => {
  try {
    const { base64Image, plantName, language } = req.body || {};

    if (!base64Image || !plantName) {
      return res.status(400).json({ error: 'base64Image and plantName required' });
    }

    if (!AI_API_KEY) {
      console.error('GEMINI_API_KEY / GROQ_API_KEY not configured');
      return res.status(500).json({
        plant: plantName,
        disease_or_pest: 'Service unavailable',
        description: 'AI service not configured on server',
        keywords: [],
      });
    }

    let mimeType = 'image/jpeg';
    if (base64Image.startsWith('data:image/png')) {
      mimeType = 'image/png';
    } else if (base64Image.startsWith('data:image/webp')) {
      mimeType = 'image/webp';
    }
    const base64Raw = base64Image.includes(',') ? base64Image.split(',')[1] : base64Image;
    const lang = language === 'ta' ? 'ta' : 'en';

    const prompts = {
      en: `You are a plant disease and pest identification assistant.
The plant is: ${plantName}.
Analyze the image and return:
1) Disease or pest
2) Short description
3) 3–5 keywords
Respond strictly in JSON:
{ "plant": "${plantName}", "disease_or_pest": "...", "description": "...", "keywords": ["..."] }`,
      ta: `நீங்கள் ஒரு தாவர நோய் மற்றும் பூச்சி அடையாள உதவியாளர்.
தாவரம்: ${plantName}.
படத்தை ஆய்வு செய்து பின்வருவனவற்றை வழங்கவும்:
1) நோய் அல்லது பூச்சி
2) சுருக்கமான விளக்கம்
3) 3-5 முக்கிய வார்த்தைகள்

முக்கிய குறிப்பு: தாவர பெயர்களை நேரடியாக மொழிபெயர்க்காமல் சரியான தமிழ் பெயர்களை பயன்படுத்தவும். 
உதாரணமாக: "Ladies Finger" என்பது "வெண்டைக்காய்" (Vendakkai) என இருக்க வேண்டும் ("பெண்கள் விரல்" அல்ல).

கண்டிப்பாக JSON வடிவத்தில் பதிலளிக்கவும் (தமிழில்):
{ "plant": "${plantName}", "disease_or_pest": "...", "description": "...", "keywords": ["..."] }
அனைத்து மதிப்புகளும் தமிழில் இருக்க வேண்டும்.`,
    };

    // Groq uses an OpenAI-compatible Chat Completions API.
    // For vision models, send a text+image message.
    const modelsToTry = Array.from(new Set([AI_VISION_MODEL, 'gemini-3.5-flash-lite']));

    let lastErr = null;
    for (const modelCandidate of modelsToTry) {
      const payload = {
        model: modelCandidate,
        temperature: 0.2,
        max_tokens: 500,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompts[lang] },
              {
                type: 'image_url',
                image_url: {
                  url: `data:${mimeType};base64,${base64Raw}`,
                },
              },
            ],
          },
        ],
      };

      const url = `${AI_BASE_URL}/chat/completions`;

      // Retry logic
      const maxRetries = 2;
      let attempt = 0;

      while (attempt < maxRetries) {
        try {
          const response = await fetch(url, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${AI_API_KEY}`,
            },
            body: JSON.stringify(payload),
          });

          if (!response.ok) {
            const errData = await response.json().catch(() => ({}));
            const msg = errData?.error?.message || errData?.message || response.statusText;
            throw new Error(`${response.status} ${msg}`);
          }

          const data = await response.json();
          const textOutput = data?.choices?.[0]?.message?.content;

          if (!textOutput) {
            throw new Error('No response from Groq API');
          }

          const cleanedOutput = String(textOutput).replace(/<think>[\s\S]*?<\/think>/g, '');
          const jsonMatch = cleanedOutput.match(/\{[\s\S]*\}/);
          if (!jsonMatch) {
            console.warn('No JSON found in Groq response:', textOutput);
            return res.json({ plant: plantName, disease_or_pest: 'Unknown', description: String(cleanedOutput).trim(), keywords: [] });
          }

          try {
            return res.json(JSON.parse(jsonMatch[0]));
          } catch {
            console.warn('Failed to parse extracted JSON:', jsonMatch[0]);
            return res.json({ plant: plantName, disease_or_pest: 'Unknown', description: String(cleanedOutput).trim(), keywords: [] });
          }
        } catch (err) {
          lastErr = err;
          const msg = String(err?.message || err);
          const retriable = msg.includes('429') || msg.includes('503') || msg.toLowerCase().includes('timeout') || msg.toLowerCase().includes('network');
          if (!retriable) {
            console.error(`Groq API model ${modelCandidate} error:`, msg);
            break; // Try next model candidate if non-retriable error (e.g. 404/400 decommissioned)
          }
          if (attempt === maxRetries - 1) break;
          const backoff = 1000 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, backoff));
          attempt++;
        }
      }
    }

    console.error('All Groq API models failed:', lastErr?.message);
    return res.json({
      plant: plantName,
      disease_or_pest: 'Service unavailable',
      description: 'AI service temporarily unavailable (try again later)',
      keywords: [],
    });
  } catch (e) {
    console.error('analyze-plant error:', e);
    res.status(500).json({ error: 'Analysis failed' });
  }
});

// Register push token
app.post('/push/register', async (req, res) => {
  const { userId, token } = req.body || {};
  if (!token) return res.status(400).json({ error: 'token required' });
  try {
    await pool.query('INSERT INTO push_tokens (user_id, token) VALUES ($1,$2) ON CONFLICT (token) DO UPDATE SET user_id=EXCLUDED.user_id', [userId || null, token]);
    res.json({ ok: true });
  } catch (e) {
    console.error(e); res.status(500).json({ error: 'failed' });
  }
});

// Global Error Handler for better visibility in logs
app.use((err, req, res, next) => {
  console.error('--- Global Server Error ---');
  console.error(`Method: ${req.method} URL: ${req.url}`);
  console.error(err.stack || err);
  console.error('---------------------------');
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Internal Server Error', message: err.message });
});

app.listen(PORT, () => console.log(`API listening on :${PORT}`));
