# Cartera

Web app personal para seguir fondos, criptomonedas, índices, materias primas y divisas. Incluye gráficos, lista de seguimiento, conversión EUR/USD y avisos locales de precio.

## Desarrollo local

Requisitos: Node.js 22.12 o posterior y npm.

```bash
npm ci
npm run dev
```

Abre la dirección que muestra Vite. El servidor de desarrollo también ejecuta las rutas de datos en local. Las cotizaciones requieren conexión a Internet y dependen de la disponibilidad de los proveedores.

## Comprobaciones

```bash
npm test
npm run build
# Ambas comprobaciones
npm run check
```

Para probar la compilación con el entorno de Cloudflare local, ejecuta `npm run dev:worker`. El comando compila primero la aplicación y después inicia Wrangler. `npm run preview` sirve únicamente la compilación estática y no proporciona la API.

La prueba opcional `npm run test:ui` utiliza Chrome instalado y cotizaciones simuladas. Si Chrome está en otra ubicación, configura la variable `CHROME_PATH` con la ruta del ejecutable.

GitHub Actions ejecuta las comprobaciones en repositorios públicos con un ejecutor Linux estándar. La tarea queda desactivada si el repositorio pasa a ser privado. No publica la aplicación automáticamente.

## Despliegue gratuito

La aplicación está diseñada para el plan **Workers Free** de Cloudflare y su subdominio gratuito `workers.dev`. No necesita dominio propio ni base de datos. El Worker sirve la compilación de `dist/` y las rutas de datos.

1. Crea una cuenta de Cloudflare y mantén el plan gratuito.
2. Ejecuta `npm ci` y `npm run check`.
3. Autentica Wrangler con `npx wrangler login`.
4. Ejecuta `npm run deploy` cuando quieras publicar. Wrangler mostrará la dirección del sitio.

Los archivos estáticos y las invocaciones del Worker tienen condiciones distintas. En el plan gratuito, las invocaciones tienen cuotas diarias y límites de CPU. Si se agotan, las consultas pueden fallar hasta el reinicio. No actives planes de pago ni servicios adicionales. Consulta los [límites de Workers](https://developers.cloudflare.com/workers/platform/limits/) y la [facturación de archivos estáticos](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/) antes de publicar.

## Estructura

```text
src/
  App.jsx                 Estado y pantalla principal
  components/             Gráfico y diálogos
  data/catalog.js         Catálogo de activos
  services/               Cotizaciones, conversión, avisos y almacenamiento
  styles/                 Estilos adaptables
  pwa/sw.js               Plantilla del service worker
  worker/                 API y entrada de Cloudflare
public/                   Iconos y manifiesto
tests/                    Pruebas automatizadas
vite.config.js            Compilación, API local y generación de la PWA
wrangler.jsonc            Configuración de Cloudflare
```

## Datos y limitaciones

- Kraken proporciona cotizaciones e históricos de cripto. Los cruces no disponibles pueden calcularse mediante USD.
- Yahoo Finance proporciona datos de mercado y búsquedas de fondos. Financial Times se usa como respaldo para fondos. Estas fuentes pueden cambiar o restringir el acceso. Los resultados de búsqueda por ISIN deben verificarse con la gestora antes de usarlos para decisiones financieras.
- Frankfurter proporciona tipos de cambio históricos y sirve de respaldo para el tipo actual. Los precios pueden tener retraso.
- Un futuro usado como respaldo del oro puede diferir del precio spot. La interfaz identifica esta sustitución en el gráfico.
- La lista, las preferencias y los avisos se guardan en el navegador. No hay sincronización entre dispositivos. Los avisos se comprueban mientras la aplicación está abierta y pueden retrasarse si el navegador suspende la pestaña.
- La PWA permite abrir la interfaz sin conexión después de su instalación. Las cotizaciones nuevas requieren red.
- Esta aplicación es una herramienta de seguimiento personal. Verifica los datos en sus fuentes antes de tomar decisiones financieras.

## Licencias

Los gráficos utilizan [TradingView Lightweight Charts™](https://www.tradingview.com/), distribuido bajo Apache 2.0. Las licencias de las dependencias se incluyen en sus respectivos paquetes.
