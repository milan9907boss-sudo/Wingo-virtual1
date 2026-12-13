const express = require('express');
const { Pool } = require('pg');
const crypto = require('crypto');
const path = require('path');

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// PostgreSQL কানেকশন (Render-এর জন্য SSL সাপোর্টসহ)
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost')
    ? { rejectUnauthorized: false }
    : false,
});

const ROUND_SECONDS = 60;

function getCurrentPeriod() {
  return Math.floor(Date.now() / (ROUND_SECONDS * 1000));
}

function getTimeLeft() {
  return ROUND_SECONDS - (Math.floor(Date.now() / 1000) % ROUND_SECONDS);
}

function hashPassword(password) {
  return crypto.createHash('sha256').update(password).digest('hex');
}

// ডাটাবেজ টেবিল তৈরি (নতুন নামে যাতে পুরোনো টেবিলের সাথে কোনো কনফ্লিক্ট না হয়)
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wingo_users (
      id SERIAL PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      token TEXT,
      balance NUMERIC(12, 2) DEFAULT 1000.00,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS wingo_rounds (
      period BIGINT PRIMARY KEY,
      result_color TEXT NOT NULL,
      created_at TIMESTAMP DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS wingo_bets (
      id SERIAL PRIMARY KEY,
      user_id INT REFERENCES wingo_users(id),
      period BIGINT NOT NULL,
      color TEXT NOT NULL,
      amount NUMERIC(12, 2) NOT NULL,
      status TEXT DEFAULT 'PENDING',
      payout NUMERIC(12, 2) DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);
  console.log('Database connected & tables ready!');
}

// প্রতি রাউন্ড শেষে অটোমেটিক রেজাল্ট ও ব্যালেন্স আপডেট
async function settlePreviousRound() {
  const prevPeriod = getCurrentPeriod() - 1;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const existing = await client.query(
      'SELECT period FROM wingo_rounds WHERE period = $1',
      [prevPeriod]
    );

    if (existing.rows.length === 0) {
      // র‍্যান্ডম কালার নির্বাচন (GREEN: 45%, RED: 45%, VIOLET: 10%)
      const rand = Math.random();
      let winningColor = 'GREEN';
      if (rand < 0.45) winningColor = 'GREEN';
      else if (rand < 0.90) winningColor = 'RED';
      else winningColor = 'VIOLET';

      await client.query(
        'INSERT INTO wingo_rounds (period, result_color) VALUES ($1, $2) ON CONFLICT (period) DO NOTHING',
        [prevPeriod, winningColor]
      );

      // পেন্ডিং বেটগুলো সেটেল করা
      const pendingBets = await client.query(
        "SELECT * FROM wingo_bets WHERE period = $1 AND status = 'PENDING'",
        [prevPeriod]
      );

      for (const bet of pendingBets.rows) {
        if (bet.color === winningColor) {
          const multiplier = winningColor === 'VIOLET' ? 4.5 : 2;
          const payout = Number(bet.amount) * multiplier;

          await client.query(
            'UPDATE wingo_users SET balance = balance + $1 WHERE id = $2',
            [payout, bet.user_id]
          );
          await client.query(
            "UPDATE wingo_bets SET status = 'WON', payout = $1 WHERE id = $2",
            [payout, bet.id]
          );
        } else {
          await client.query(
            "UPDATE wingo_bets SET status = 'LOST', payout = 0 WHERE id = $1",
            [bet.id]
          );
        }
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Settle round error:', err.message);
  } finally {
    client.release();
  }
}

// অথেনটিকেশন মিডলওয়্যার
async function authMiddleware(req, res, next) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.replace('Bearer ', '').trim();
  if (!token) return res.status(401).json({ error: 'আগে লগইন করুন' });

  try {
    const result = await pool.query('SELECT * FROM wingo_users WHERE token = $1', [token]);
    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'সেশন শেষ হয়ে গেছে, আবার লগইন করুন' });
    }
    req.user = result.rows[0];
    next();
  } catch (err) {
    res.status(500).json({ error: 'সার্ভার এরর' });
  }
}

// ১. হেলথ চেক রুট
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server connected' });
});

// ২. রেজিস্টার রুট
app.post('/api/register', async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = (req.body.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' });
  }

  try {
    await pool.query(
      'INSERT INTO wingo_users (username, password_hash, balance) VALUES ($1, $2, 1000.00)',
      [username, hashPassword(password)]
    );
    res.json({ message: 'রেজিস্ট্রেশন সফল হয়েছে! এখন লগইন করুন।' });
  } catch (err) {
    if (err.code === '23505') {
      return res.status(400).json({ error: 'এই ইউজারনেম ইতিমধ্যে ব্যবহৃত হয়েছে' });
    }
    res.status(500).json({ error: 'রেজিস্ট্রেশন করতে সমস্যা হয়েছে' });
  }
});

// ৩. লগইন রুট
app.post('/api/login', async (req, res) => {
  const username = (req.body.username || '').trim();
  const password = (req.body.password || '').trim();

  if (!username || !password) {
    return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' });
  }

  try {
    const result = await pool.query(
      'SELECT * FROM wingo_users WHERE username = $1 AND password_hash = $2',
      [username, hashPassword(password)]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ error: 'ভুল ইউজারনেম বা পাসওয়ার্ড' });
    }

    const token = crypto.randomBytes(24).toString('hex');
    await pool.query('UPDATE wingo_users SET token = $1 WHERE id = $2', [token, result.rows[0].id]);

    res.json({
      message: 'লগইন সফল হয়েছে!',
      token,
      username: result.rows[0].username,
      balance: Number(result.rows[0].balance),
    });
  } catch (err) {
    res.status(500).json({ error: 'লগইন করতে সমস্যা হয়েছে' });
  }
});

// ৪. গেম স্টেট ও রেজাল্ট রুট
app.get('/api/state', authMiddleware, async (req, res) => {
  try {
    const results = await pool.query(
      'SELECT period, result_color FROM wingo_rounds ORDER BY period DESC LIMIT 10'
    );
    res.json({
      balance: Number(req.user.balance),
      period: getCurrentPeriod(),
      timeLeft: getTimeLeft(),
      recentResults: results.rows,
    });
  } catch (err) {
    res.status(500).json({ error: 'ডাটা লোড করতে সমস্যা হয়েছে' });
  }
});

// ৫. বেট প্লেস রুট (color এবং choice দুটোই সাপোর্ট করবে যাতে কখনো এরর না আসে)
app.post('/api/bet', authMiddleware, async (req, res) => {
  const rawColor = req.body.color || req.body.choice || '';
  const color = String(rawColor).trim().toUpperCase();
  const amount = Number(req.body.amount);

  if (!['GREEN', 'RED', 'VIOLET'].includes(color) || !Number.isFinite(amount) || amount <= 0) {
    return res.status(400).json({ error: 'সঠিক কালার ও অ্যামাউন্ট দিন' });
  }

  if (getTimeLeft() <= 3) {
    return res.status(400).json({ error: 'শেষ ৩ সেকেন্ডে বেট করা যাবে না, পরের রাউন্ডে চেষ্টা করুন' });
  }

  const period = getCurrentPeriod();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userRes = await client.query(
      'SELECT balance FROM wingo_users WHERE id = $1 FOR UPDATE',
      [req.user.id]
    );
    const currentBalance = Number(userRes.rows[0].balance);

    if (currentBalance < amount) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'আপনার ব্যালেন্স পর্যাপ্ত নয়' });
    }

    const newBalance = currentBalance - amount;
    await client.query('UPDATE wingo_users SET balance = $1 WHERE id = $2', [newBalance, req.user.id]);
    await client.query(
      'INSERT INTO wingo_bets (user_id, period, color, amount) VALUES ($1, $2, $3, $4)',
      [req.user.id, period, color, amount]
    );

    await client.query('COMMIT');
    res.json({
      message: `${color}-এ ₹${amount} বেট সফল হয়েছে!`,
      balance: newBalance,
      period,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'বেট প্লেস করতে সমস্যা হয়েছে' });
  } finally {
    client.release();
  }
});

const PORT = process.env.PORT || 10000;

initDB()
  .then(() => {
    setInterval(settlePreviousRound, 2000);
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server running on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error('Database init failed:', err);
    process.exit(1);
  });
