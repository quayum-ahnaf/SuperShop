# SmartBazar: Vercel + Supabase

One Vercel website/API connects to one Supabase PostgreSQL database. The desktop loads that same website. A future mobile WebView can load it too; a native mobile app can use the documented HTTP API. Products, recipes, reviews, orders and inventory live on the server. Open pages refresh every five seconds and on return to the app. This is polling, not offline replication. Internet is required to read or change shared data.

The code is ready to configure; no Supabase project or Vercel deployment has been created for you. Never put a database connection string in the desktop or mobile app.

## 1. Create your free database

Create a Supabase account and a **Free** project at https://supabase.com. Choose a strong database password. In the project's **Connect** dialog, copy the **Transaction pooler** PostgreSQL connection string (port 6543). Replace its password placeholder with your database password, URL-encoding special characters. This is `DATABASE_URL`, not a Supabase API key.

The backend uses the private `smartbazar` schema over a server-side PostgreSQL connection. You do not need to expose it through Supabase's Data API or put anon/service-role keys in the client. Tables have row-level security enabled; clients access business operations through the backend's existing role checks.

## 2. Upload the backend project

Extract `SmartBazar-Vercel-Supabase.zip` and upload the contents to a GitHub repository. Include the hidden `.github` directory. `package.json`, `vercel.json`, `api`, `cloud` and `public` must be at the repository root. Do not upload `.env` files or `.db` backups.

## 3. Initialize the database — choose one path

### New demo, without installing anything locally

In GitHub → repository **Settings → Secrets and variables → Actions**, add:

- `DATABASE_URL`: the Supabase transaction pooler URI.
- For a clean real-store database: `ADMIN_EMAIL` and `ADMIN_PASSWORD` (8–128 characters).
- `DATABASE_CA`, only if your Supabase connection requires its downloaded CA certificate.

Open **Actions → Initialize Supabase → Run workflow**. Set `demo` to **true** for the same sample catalog, 50 recipes and demo accounts. Leave it **false** for a clean store with your administrator account and no sample stock/orders. The workflow runs schema creation and initialization, without resetting existing records. Keep the same DEMO choice in Vercel.

Demo accounts: `customer@demo.local`, `picker@demo.local`, `cashier@demo.local`, `admin@demo.local`, all with `Smart1234!`. Demo accounts are for evaluation.

### Preserve your current website data

Use this before initializing a fresh demo: the importer refuses a Supabase database that already contains users or products.

1. Create a consistent backup of your current SQLite database. Keep the original safe.
2. On a machine with Node.js 24, extract the backend project and run `npm ci`.
3. Copy `.env.cloud.example` to `.env.cloud` and set `DATABASE_URL`.
4. Run `npm run cloud:import -- "C:\path\to\backup.db"`.

The importer preserves product IDs, quantities, prices, recipes, recipe reviews, users/passwords, orders, payments and history in one transaction. It never edits the source. Login sessions are intentionally excluded: sign in again. The existing demo database remains a demo; use `DEMO=true` when importing that database. Keep backups out of GitHub.

Local initialization instead of Actions is also available: configure `.env.cloud`, then `npm run cloud:setup`. `npm run cloud:start` runs the Supabase-backed site locally.

## 4. Deploy the website on Vercel

Import this GitHub repository into Vercel. Choose **Other** if a framework is requested. Keep the repository root and supplied `vercel.json`; it routes the app to the Node function. Use Node.js **24.x**. Do not override it with a static-only output directory.

Set these server environment variables in Vercel:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Same Supabase transaction pooler URI |
| `DATABASE_CA` | Optional Supabase CA certificate, if needed |
| `DEMO` | Same `true`/`false` choice as initialization |
| `ORIGIN` | Exact public website origin, e.g. `https://your-shop.vercel.app`, no trailing slash |
| `MEALDB_API_KEY` | `1` for development, or your provider key |
| `CURRENCY` | `BDT` |
| `TZ` | `Asia/Dhaka` |

Deploy. If Vercel assigns the domain after your first deployment, update `ORIGIN` and redeploy. Use your stable production domain on every client, not a changing preview URL. Supabase credentials never appear in the bundled browser or desktop code. The backend checks TLS certificates; if a certificate error occurs, use the Supabase CA rather than disabling verification.

Visit `/health` on your website. It should return `service: "smartbazar"` and `apiVersion: 1`. This identifies the app; sign in and open Products to verify database setup. If a deployment is protected by a Vercel login, make the intended production site accessible before connecting the desktop. Private preview URLs are not suitable as the store URL.

## 5. Connect the desktop

Open the repository's **Actions → Build Windows desktop app** workflow and download the `SmartBazar-Windows-x64` artifact from a successful run. Extract it, start either EXE and enter `https://super-shop-dxpr.vercel.app`. It checks `/health`, saves the address and opens the same UI. **Connection → Change server** changes it later.

No SQLite database is used during normal desktop operation. An older offline desktop database is not automatically uploaded: migrate the authoritative copy using the importer if needed. Login sessions and language preferences are per device. A signed-in user's saved records are server-side; an in-progress cart screen is a local editing draft until saved/refreshed.

## 6. Future mobile app

The simplest mobile client loads the same HTTPS website in a WebView, with persistent cookies, camera permission for barcode scanning, and appropriate download/print support. A native client uses the API in `MOBILE-API.md`. It must never connect directly using the Supabase password. No mobile binary has been built as part of this change.

## Costs and limits

Supabase's Free tier currently includes a 500 MB database and may pause after one week of inactivity. Vercel Hobby is for personal/noncommercial projects; running a commercial shop may require a paid Vercel plan. Free database access does not guarantee unlimited hosting or production availability. See [Supabase pricing](https://supabase.com/pricing) and [Vercel Hobby terms](https://vercel.com/legal/terms).

## Checks and backups

- `npm run cloud:test`: application workflows against PostgreSQL via PGlite locally. The **Test Supabase backend** GitHub workflow runs the same suite against PostgreSQL 17.
- `npm run cloud:browser`: three independent browser contexts exercise shared updates, online recipe approval, pricing, orders and stock.
- `npm run cloud:import-test`: verifies migration and protection against overwriting existing data.
- Use PostgreSQL/Supabase backup tooling for ongoing backups. Free-plan automatic backup availability differs from paid plans. A local desktop backup is not a backup of the hosted store.

The original SQLite edition remains available through `npm start`; it is a separate local development database and does not sync with Supabase. Use the deployed URL or `npm run cloud:start` when testing shared data.
