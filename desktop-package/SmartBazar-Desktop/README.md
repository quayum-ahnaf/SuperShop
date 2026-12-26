# SmartBazar desktop 1.1 — shared server edition

Windows 10/11, 64-bit. The same SmartBazar website UI runs in a desktop window, using your Vercel website and shared Supabase backend. Recipes, products, orders and inventory come from that server. A future mobile app can connect to the same API.

## Download an EXE from GitHub

1. Open the existing `quayum-ahnaf/SuperShop` repository on GitHub. The desktop source and build workflow are included there.
2. Open **Actions → Build Windows desktop app**. It starts when the desktop source changes, or use **Run workflow**.
3. When the run finishes successfully, download **SmartBazar-Windows-x64** from **Artifacts**.
4. Extract the artifact ZIP. It contains `SmartBazar-1.1.0-x64-nsis.exe` (installer) and `SmartBazar-1.1.0-x64-portable.exe` (no installation).

You do not need Visual Studio Community or its extensions. This is a source ZIP; GitHub builds and tests the EXE. The unsigned EXE can show an unknown-publisher warning. Artifacts are retained for 30 days and can be regenerated.

## Connect to the shared store

Start the desktop and enter the production website address: `https://super-shop-dxpr.vercel.app`. The desktop checks the server's `/health` endpoint before saving the address.

Use **Connection → Change server** to change the URL. You can also set `SMARTBAZAR_SERVER_URL` as an environment variable. It must be an HTTPS origin, with no credentials or subpath. HTTP localhost is permitted for development only. Use the stable production domain, not a changing preview deployment.

Normal desktop startup does not create or use a local database. No automatic offline fallback or offline mutation queue exists: Internet is required. Connection settings, cookies and language preferences stay under `%APPDATA%\SmartBazar`; business records stay in Supabase. Installed and portable versions share these settings.

The old offline desktop database is left untouched, but is not automatically merged into Supabase. Use the backend project's tested importer before initializing a new database if you want to preserve existing local records. Never upload `.db` files or Supabase credentials to the desktop repository.

Updates to the deployed website UI appear in the desktop after reload; an EXE rebuild is only necessary when changing the desktop shell itself. Online recipe search uses the backend's `MEALDB_API_KEY`, with the same admin review and ingredient matching flow. A future mobile WebView can load the same website; a native client can follow the backend's `MOBILE-API.md`.

## Development and tests

With Node.js 24.16+ in the 24.x series:

```sh
npm ci
npm test
npm start
npm run dist:win
```

`src/` and the compiled `app/` are a local fixture for packaged smoke tests; they are not started during normal use. CI checks the EXE against that fixture twice to verify rendering, dialogs and retained browser settings. Only `--smoke-test` with `SMARTBAZAR_SMOKE_DATA` enables that fixture. The configured live website supplies the production UI and API.

This desktop archive contains no database password and no private website database. The Supabase/Vercel setup is supplied in the separate backend archive.
