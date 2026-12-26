# Shared API for a future mobile client

Base URL: your Vercel production origin, the same address saved in desktop Connection settings. API version 1 is advertised by `GET /health`. Use HTTPS. No mobile client database credentials are needed.

All business endpoints are `POST /api/ACTION`. Send `Content-Type: application/json` and `X-Smart: 1`. Responses are `{ "data": ... }`, or HTTP 400 `{ "error": "message" }`. Login/logout success may return `{}`. Preserve the HttpOnly `sid` cookie in a persistent native cookie jar. WebViews/browser clients use same-origin cookies. Sessions expire after 12 hours; sign in again when required. Do not log passwords or cookies.

Examples:

| Action | JSON request | Purpose |
| --- | --- | --- |
| `login` | `{ "email":"...", "password":"...", "role":"customer" }` | Set session cookie |
| `state` | `{}` | Role-filtered current products, recipes, orders and saved lists |
| `recipeSearch` | `{ "query":"chicken" }` | Provider recipes with original measurements |
| `requestRecipe` | `{ "id":"provider-id" }` | Persist an admin review request |
| `approveRecipe` | `{ "id":"provider-id", "name":"Dish", "serves":4, "mapping":[{"pid":3,"amount":400,"unit":"g"}] }` | Admin-only approval; every ingredient must be mapped |
| `quote` | `{ "items":[{"pid":3,"qty":1}], "code":"" }` | Calculate latest totals before ordering |
| `order` | `{ "items":[{"pid":3,"qty":1}], "preference":"Ask", "request":"unique-attempt-id", "expected":320 }` | Reserve packs atomically; `expected` must equal the latest quote total |
| `cancel` | `{ "oid":27 }` | Cancel an eligible own order and release stock |
| `logout` | `{}` | Revoke the session |

Ingredient `amount` is in the mapped product's base `unit` (g/ml/pcs/pack). Cart/order `qty` is the number of product packs. Scale ingredient amount by requested servings / recipe.serves, then round up to packs using product.size. Never submit raw cups/spoons as grams.

Refresh `state` every five seconds while a screen is visible, and when resuming from background. Handle stock/price conflicts by refreshing, showing the new quote and asking the shopper to confirm again. Reuse the same unique `request` value when retrying an uncertain order submission; do not generate a new ID for every network retry. Requests are not queued offline. All order/inventory mutations are transactional on the shared server.

Admin, picker and cashier actions use the same role checks as the website. Use the website as the canonical interface for additional operations; their current request payloads are in `public/admin.js` and `public/ops.js`. Do not expose a generic SQL endpoint or put Supabase server credentials in the app.

Native apps can use a cookie jar without browser CORS. A separately hosted browser SPA or Capacitor local-origin client is not enabled by this build's same-origin policy; use the shared-site WebView approach or implement an explicit, reviewed cross-origin authentication configuration before building that client.
