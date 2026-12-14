DROP TABLE IF EXISTS payments, transactions, bids, items, sessions, users;
CREATE TABLE users(id SERIAL PRIMARY KEY, name TEXT UNIQUE NOT NULL, pass TEXT NOT NULL,
  balance INT NOT NULL DEFAULT 1000 CHECK(balance>=0),
  bonus INT NOT NULL DEFAULT 1000 CHECK(bonus>=0 AND bonus<=balance), held INT NOT NULL DEFAULT 0 CHECK(held>=0));
CREATE TABLE sessions(token TEXT PRIMARY KEY, user_id INT NOT NULL REFERENCES users);
CREATE TABLE items(id SERIAL PRIMARY KEY, seller_id INT NOT NULL REFERENCES users, title TEXT NOT NULL,
  artist TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, image TEXT,
  price INT NOT NULL CHECK(price>0), leader_id INT REFERENCES users, leader_bonus INT NOT NULL DEFAULT 0, ends_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'open');
CREATE TABLE bids(id SERIAL PRIMARY KEY, item_id INT NOT NULL REFERENCES items, user_id INT NOT NULL REFERENCES users,
  amount INT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE transactions(id SERIAL PRIMARY KEY, user_id INT NOT NULL REFERENCES users, item_id INT REFERENCES items,
  type TEXT NOT NULL, amount INT NOT NULL, created_at TIMESTAMPTZ DEFAULT now());
CREATE TABLE payments(id UUID PRIMARY KEY, user_id INT NOT NULL REFERENCES users, amount INT NOT NULL CHECK(amount>0),
  status TEXT NOT NULL DEFAULT 'pending', created_at TIMESTAMPTZ DEFAULT now());
