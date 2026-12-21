# Cartera · PWA de seguimiento de inversiones

Sitio estático (HTML/JS puro, sin build) + una función serverless de Cloudflare Pages que hace de proxy.
Coste: 0 €. No hace falta tarjeta de crédito (plan gratuito de Cloudflare Pages).

## Desplegar gratis (≈5 min)
1. Sube esta carpeta a un repositorio de GitHub.
2. En https://dash.cloudflare.com → Workers & Pages → Create → Pages → Connect to Git.
3. Build command: (vacío) · Build output directory: `/` · Deploy.
   Cloudflare detecta `functions/api/asset.js` y lo publica en `/api/asset`.
4. Abre la URL `*.pages.dev`. En Android (Chrome/Brave): menú ⋮ → "Instalar aplicación".

Sin Git: `npx wrangler pages deploy . --project-name cartera`

## Probar en local
`npx wrangler pages dev .`  → http://localhost:8788
(Abrir index.html con doble clic NO sirve: faltaría el proxy /api.)

## Fuentes de datos
| Categoría | Fuente | Dónde se llama |
|---|---|---|
| Cripto | Binance API pública (data-api.binance.vision) | navegador (con CORS) |
| EUR/USD actual | Binance EURUSDT (respaldo: Frankfurter) | navegador |
| EUR/USD histórico | Frankfurter (BCE) | navegador |
| Oro, plata, índices, petróleo, EUR/USD (activo) | Yahoo Finance chart | proxy /api/asset?type=yahoo |
| Fondos por ISIN | Yahoo (búsqueda ISIN→ticker) y, si falla, Financial Times | proxy /api/asset?type=fund |

## Caché
- Navegador: localStorage con TTL (3 min cripto/divisas/índices, 6 h fondos y FX histórico), con servido de dato caducado si falla la red.
- Proxy: caché del borde de Cloudflare (2 min intradía, 30 min diario, 6 h fondos, 7 días resolución ISIN→ticker).

## Añadir activos
Edita el array `CATALOG` de `app.js` (una línea por activo).
Si `XAUUSD=X` da problemas en Yahoo, cambia el oro por el futuro `GC=F`.
