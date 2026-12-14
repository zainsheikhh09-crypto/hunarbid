const express = require('express'), crypto = require('crypto'), path = require('path');
const { Pool } = require('pg');
const db = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://postgres:postgres@localhost:5432/hunarbid',
  max: 3,                       // serverless: keep few connections per instance
  idleTimeoutMillis: 10000,
  ssl: process.env.DATABASE_URL && !process.env.DATABASE_URL.includes('localhost') ? { rejectUnauthorized: false } : undefined,
});
const app = express();
const pub = path.join(__dirname, 'public');
app.use(express.json({ limit: '2mb' }), express.static(pub));
app.get('/', (req, res) => res.sendFile(path.join(pub, 'index.html')));

class Fail extends Error {}
const check = (ok, msg) => { if (!ok) throw new Fail(msg); };
const hash = (pw, salt) => salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');

// Every money operation goes through here: all of it commits, or none of it does.
async function tx(work) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const result = await work(c);
    await c.query('COMMIT');
    return result;
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally { c.release(); }
}
// Lock wallets in id order so two transactions cannot deadlock on each other.
const lockUsers = (c, ids) => c.query('SELECT id FROM users WHERE id = ANY($1) ORDER BY id FOR NO KEY UPDATE', [ids]);
const record = (c, user, item, type, amount) =>
  c.query('INSERT INTO transactions(user_id,item_id,type,amount) VALUES($1,$2,$3,$4)', [user, item, type, amount]);

async function login(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  await db.query('INSERT INTO sessions VALUES($1,$2)', [token, userId]);
  return { token };
}
app.post('/api/register', async (req, res) => {
  const { name, password } = req.body;
  check(name && password && password.length >= 6, 'Enter a name and a password of at least 6 characters');
  const r = await db.query('INSERT INTO users(name,pass) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING id',
    [name, hash(password, crypto.randomBytes(8).toString('hex'))]);
  check(r.rowCount, 'That name is taken');
  await db.query("INSERT INTO transactions(user_id,type,amount) VALUES($1,'welcome bonus',1000)", [r.rows[0].id]);
  res.status(201).json({});
});
app.post('/api/login', async (req, res) => {
  const { name, password } = req.body;
  const u = (await db.query('SELECT * FROM users WHERE name=$1', [name])).rows[0];
  check(u && password && hash(password, u.pass.split(':')[0]) === u.pass, 'Wrong name or password');
  res.json(await login(u.id));
});

app.get('/api/items', async (req, res) => {
  await closeAllExpired();   // no background timer on Vercel, so close finished auctions on demand
  res.json((await db.query(`SELECT i.*, s.name AS seller, l.name AS leader FROM items i
    JOIN users s ON s.id=i.seller_id LEFT JOIN users l ON l.id=i.leader_id ORDER BY i.id DESC`)).rows);
});

app.get('/api/items/:id/bids', async (req, res) => {
  res.json((await db.query(`SELECT u.name, b.amount FROM bids b JOIN users u ON u.id=b.user_id
    WHERE b.item_id=$1 ORDER BY b.id DESC LIMIT 5`, [req.params.id])).rows);
});

// Vercel Cron backup (see vercel.json); the on-demand call above does the real-time work.
app.get('/api/cron/close', async (req, res) => {
  await closeAllExpired();
  res.json({});
});
app.use('/api', async (req, res, next) => {
  const r = await db.query('SELECT user_id FROM sessions WHERE token=$1', [req.headers.authorization]);
  if (!r.rowCount) return res.status(401).json({ error: 'Please log in' });
  req.userId = r.rows[0].user_id;
  next();
});
app.get('/api/mybids', async (req, res) => {
  res.json((await db.query('SELECT DISTINCT item_id FROM bids WHERE user_id=$1', [req.userId])).rows.map(r => r.item_id));
});
app.post('/api/logout', async (req, res) => {
  await db.query('DELETE FROM sessions WHERE token=$1', [req.headers.authorization]);
  res.json({});
});
const validAmount = a => check(Number.isInteger(a) && a >= 100 && a <= 1000000, 'Enter an amount from 100 to 1,000,000');

// Simulated payment gateway: no real money moves.
app.post('/api/payments', async (req, res) => {
  validAmount(req.body.amount);
  const id = crypto.randomUUID();
  await db.query('INSERT INTO payments(id,user_id,amount) VALUES($1,$2,$3)', [id, req.userId, req.body.amount]);
  res.json({ id });
});
app.post('/api/payments/:id/confirm', async (req, res) => {
  const status = await tx(async c => {
    const p = (await c.query('SELECT * FROM payments WHERE id::text=$1 AND user_id=$2 FOR UPDATE', [req.params.id, req.userId])).rows[0];
    check(p, 'Payment not found');
    if (p.status !== 'pending') return p.status;   // a repeated confirmation never credits twice
    const result = req.body.success === true ? 'success' : 'failed';
    await c.query('UPDATE payments SET status=$1 WHERE id=$2', [result, p.id]);
    if (result === 'success') {
      await c.query('UPDATE users SET balance=balance+$1 WHERE id=$2', [p.amount, req.userId]);
      await record(c, req.userId, null, 'deposit', p.amount);
    }
    return result;
  });
  res.json({ status });
});
app.post('/api/withdraw', async (req, res) => {
  const { amount } = req.body;
  validAmount(amount);
  await tx(async c => {
    const r = await c.query('UPDATE users SET balance=balance-$1 WHERE id=$2 AND balance-bonus>=$1', [amount, req.userId]);
    check(r.rowCount, 'You can only withdraw coins that are not bonus');
    await record(c, req.userId, null, 'withdrawal', amount);
  });
  res.json({});
});
app.get('/api/history', async (req, res) => {
  res.json((await db.query(`SELECT t.type, t.amount, t.created_at, i.title FROM transactions t
    LEFT JOIN items i ON i.id=t.item_id WHERE t.user_id=$1 ORDER BY t.id DESC LIMIT 30`, [req.userId])).rows);
});
app.get('/api/me', async (req, res) => {
  res.json((await db.query('SELECT name,balance,bonus,held FROM users WHERE id=$1', [req.userId])).rows[0]);
});
app.post('/api/items', async (req, res) => {
  const { title, artist, category, description, image, price, minutes } = req.body;
  check(title && artist && category && description, 'Fill in all artwork details');
  check(Number.isInteger(price) && price > 0 && minutes > 0, 'Enter a valid price and duration');
  check(!image || /^\/art\/\d+\.jpg$/.test(image) || /^data:image\/(png|jpeg|webp);base64,/.test(image), 'Use a PNG, JPG or WebP image');
  await db.query(`INSERT INTO items(seller_id,title,artist,category,description,image,price,ends_at)
    VALUES($1,$2,$3,$4,$5,$6,$7, now() + $8 * interval '1 minute')`,
    [req.userId, title, artist, category, description, image || null, price, minutes]);
  res.json({});
});

app.post('/api/items/:id/bid', async (req, res) => {
  const { amount } = req.body, me = req.userId;
  check(Number.isInteger(amount), 'Enter a whole number');
  await closeAllExpired();
  await tx(async c => {
    // FOR UPDATE: other bids on this item wait here until we finish (Isolation)
    const item = (await c.query('SELECT *, ends_at > clock_timestamp() AS live FROM items WHERE id=$1 FOR UPDATE', [req.params.id])).rows[0];
    check(item && item.status === 'open' && item.live, 'Auction is closed');
    check(item.seller_id !== me, 'You cannot bid on your own item');
    check(amount > item.price, 'Bid must be higher than ' + item.price);
    await lockUsers(c, [me, item.leader_id].filter(Boolean));
    if (item.leader_id) {   // release the previous leader's money
      await c.query('UPDATE users SET balance=balance+$1, bonus=bonus+$3, held=held-$1 WHERE id=$2', [item.price, item.leader_id, item.leader_bonus]);
      await record(c, item.leader_id, item.id, 'refund', item.price);
    }
    const wallet = (await c.query('SELECT balance, bonus FROM users WHERE id=$1', [me])).rows[0];
    check(wallet.balance >= amount, 'Not enough Hunar Coin');
    const bonusUsed = Math.min(wallet.bonus, amount);   // bonus coins are spent first
    await c.query('UPDATE users SET balance=balance-$1, bonus=bonus-$3, held=held+$1 WHERE id=$2', [amount, me, bonusUsed]);   // this also rolls back the refund above
    await record(c, me, item.id, 'hold', amount);
    await c.query('UPDATE items SET price=$1, leader_id=$2, leader_bonus=$4 WHERE id=$3', [amount, me, item.id, bonusUsed]);
    await c.query('INSERT INTO bids(item_id,user_id,amount) VALUES($1,$2,$3)', [item.id, me, amount]);
  });
  res.json({});
});

async function closeExpired() {
  const closed = await tx(async c => {
    const item = (await c.query(`SELECT * FROM items WHERE status='open' AND ends_at<=now()
      LIMIT 1 FOR UPDATE SKIP LOCKED`)).rows[0];
    if (!item) return false;
    if (item.leader_id) {
      await lockUsers(c, [item.leader_id, item.seller_id]);
      await c.query('UPDATE users SET held=held-$1 WHERE id=$2', [item.price, item.leader_id]);
      await c.query('UPDATE users SET balance=balance+$1, bonus=bonus+LEAST($3::int,$1::int) WHERE id=$2', [item.price - Math.floor(item.price * 0.05), item.seller_id, item.leader_bonus]);
      await record(c, item.seller_id, item.id, 'sale', item.price);
      await record(c, item.seller_id, item.id, 'platform fee (5%)', Math.floor(item.price * 0.05));
    }
    await c.query('UPDATE items SET status=$1 WHERE id=$2', [item.leader_id ? 'sold' : 'unsold', item.id]);
    return true;
  });
  return closed;
}
async function closeAllExpired() {
  for (let i = 0; i < 20 && await closeExpired(); i++);
}

app.use((err, req, res, next) => {
  if (!(err instanceof Fail)) console.error(err);
  res.status(400).json({ error: err instanceof Fail ? err.message : 'Something went wrong' });
});
module.exports = app;   // Vercel runs the exported app as a serverless function
if (require.main === module) {   // local development: node server.js
  const port = process.env.PORT || 3000;
  app.listen(port, () => console.log(`HunarBid listening on port ${port}`));
}