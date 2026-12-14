# HunarBid
1. Install Node.js 20+ and PostgreSQL.
2. Create the database: `createdb -U postgres hunarbid`
3. Create the tables: `psql -U postgres -d hunarbid -f schema.sql` (this erases existing HunarBid tables)
4. If your postgres password is not `postgres`, set DATABASE_URL.
5. `npm install` then `npm start`, and open http://localhost:3000

Demo: use two different browser tabs as two users. A third account should be the seller.
Stress test: `node stress.js 1 20000` (item id 1, an amount above its current price).

Flow: browser -> Express route -> BEGIN -> lock item and wallets -> move money -> COMMIT -> Socket.IO tells all tabs to reload.

## Deploy (Render + hosted PostgreSQL)
1. Push this project to a GitHub repository.
2. Create a PostgreSQL database with your hosting provider. Use its connection URL as the `DATABASE_URL` environment variable on the web service.
3. Create a Render Web Service connected to the repository. Use `npm install` as the build command and `npm start` as the start command.
4. On a new, empty production database, run `schema.sql` once to create the tables. **It drops existing HunarBid tables**, so never run it again on a database with data you want to keep.
5. Commit `public/art/` so fetched artwork images are included in deployments. The server uses Render's `PORT` environment variable automatically.
