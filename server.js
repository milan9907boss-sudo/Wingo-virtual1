const express = require('express');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

const JWT_SECRET = process.env.JWT_SECRET || 'wingo_secret_2026';

// ডেটাবেজ টেবিল অটোমেটিক তৈরি করা
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username VARCHAR(50) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      balance NUMERIC(12, 2) DEFAULT 1000.00,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS rounds (
      id SERIAL PRIMARY KEY,
      period_id VARCHAR(30) UNIQUE NOT NULL,
      result_number INT,
      result_color VARCHAR(15),
      status VARCHAR(20) DEFAULT 'open',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS bets (
      id SERIAL PRIMARY KEY,
      user_id INT REFERENCES users(id),
      period_id VARCHAR(30) NOT NULL,
      choice VARCHAR(20) NOT NULL,
      amount NUMERIC(10, 2) NOT NULL,
      payout NUMERIC(10, 2) DEFAULT 0.00,
      status VARCHAR(20) DEFAULT 'pending',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `);
  console.log('Database tables ready!');
}
initDB().catch(console.error);

// গেম লুপ (প্রতি ৬০ সেকেন্ডে নতুন রাউন্ড)
let currentPeriod = String(Date.now()).slice(-8);
let timeLeft = 60;

setInterval(async () => {
  timeLeft--;
  if (timeLeft <= 0) {
    const finishedPeriod = currentPeriod;
    const resultNum = Math.floor(Math.random() * 10);
    let resultColor = 'red';
    if ([1, 3, 7, 9].includes(resultNum)) resultColor = 'green';
    else if ([0, 5].includes(resultNum)) resultColor = 'violet';

    try {
      await pool.query(
        'INSERT INTO rounds (period_id, result_number, result_color, status) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING',
        [finishedPeriod, resultNum, resultColor, 'closed']
      );

      // পেন্ডিং বেটগুলোর রেজাল্ট সেটেল করা
      const pendingBets = await pool.query('SELECT * FROM bets WHERE period_id = $1 AND status = $2', [finishedPeriod, 'pending']);
      for (const bet of pendingBets.rows) {
        if (bet.choice === resultColor) {
          const multiplier = resultColor === 'violet' ? 4.5 : 1.9;
          const payout = Number(bet.amount) * multiplier;
          await pool.query('UPDATE bets SET status = $1, payout = $2 WHERE id = $3', ['won', payout, bet.id]);
          await pool.query('UPDATE users SET balance = balance + $1 WHERE id = $2', [payout, bet.user_id]);
        } else {
          await pool.query('UPDATE bets SET status = $1 WHERE id = $2', ['lost', bet.id]);
        }
      }
    } catch (err) {
      console.error('Round settlement error:', err);
    }

    currentPeriod = String(Date.now()).slice(-8);
    timeLeft = 60;
  }
}, 1000);

// অথেন্টিকেশন মিডলওয়্যার
function auth(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'লগইন করুন' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'টোকেন সঠিক নয়' });
  }
}

// ১. রেজিস্টার API
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'ইউজারনেম ও পাসওয়ার্ড দিন' });
  try {
    const hash = await bcrypt.hash(password, 10);
    const result = await pool.query(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) RETURNING id, username, balance',
      [username, hash]
    );
    const token = jwt.sign({ id: result.rows[0].id, username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: result.rows[0] });
  } catch (err) {
    res.status(400).json({ error: 'এই ইউজারনেম ইতিমধ্যে ব্যবহৃত হয়েছে' });
  }
});

// ২. লগইন API
app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  try {
    const result = await pool.query('SELECT * FROM users WHERE username = $1', [username]);
    const user = result.rows[0];
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(400).json({ error: 'ভুল ইউজারনেম বা পাসওয়ার্ড' });
    }
    const token = jwt.sign({ id: user.id, username: user.username }, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user.id, username: user.username, balance: user.balance } });
  } catch (err) {
    res.status(500).json({ error: 'সার্ভার এরর' });
  }
});

// ৩. গেম স্ট্যাটাস ও ব্যালেন্স API
app.get('/api/state', auth, async (req, res) => {
  try {
    const user = await pool.query('SELECT username, balance FROM users WHERE id = $1', [req.user.id]);
    const history = await pool.query('SELECT period_id, result_number, result_color FROM rounds ORDER BY id DESC LIMIT 10');
    res.json({
      period: currentPeriod,
      timeLeft,
      user: user.rows[0],
      history: history.rows
    });
  } catch (err) {
    res.status(500).json({ error: 'ডেটা লোড করা যায়নি' });
  }
});

// ৪. বেট প্লেস করার API
app.post('/api/bet', auth, async (req, res) => {
  const { choice, amount } = req.body;
  const betAmount = Number(amount);
  if (!['green', 'violet', 'red'].includes(choice) || betAmount <= 0) {
    return res.status(400).json({ error: 'সঠিক কালার ও অ্যামাউন্ট দিন' });
  }
  if (timeLeft <= 5) {
    return res.status(400).json({ error: 'শেষ ৫ সেকেন্ডে বেট করা যাবে না' });
  }
  try {
    const user = await pool.query('SELECT balance FROM users WHERE id = $1', [req.user.id]);
    if (Number(user.rows[0].balance) < betAmount) {
      return res.status(400).json({ error: 'পর্যাপ্ত ভার্চুয়াল ব্যালেন্স নেই' });
    }
    await pool.query('UPDATE users SET balance = balance - $1 WHERE id = $2', [betAmount, req.user.id]);
    await pool.query(
      'INSERT INTO bets (user_id, period_id, choice, amount) VALUES ($1, $2, $3, $4)',
      [req.user.id, currentPeriod, choice, betAmount]
    );
    res.json({ ok: true, message: `${choice.toUpperCase()} এ ${betAmount} পয়েন্ট বেট সফল হয়েছে!` });
  } catch (err) {
    res.status(500).json({ error: 'বেট প্লেস করতে সমস্যা হয়েছে' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
