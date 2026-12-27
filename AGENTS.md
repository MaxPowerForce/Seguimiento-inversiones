# Guía del proyecto

## Objetivo

Cartera es una web app personal en español para seguir inversiones. Debe funcionar en escritorio y móvil. La prioridad es mantener el coste operativo en **0 €**.

## Restricciones

- Usar React para la interfaz y Vite para desarrollo y compilación.
- Mantener Cloudflare Workers Free como destino de despliegue. No contratar servicios, dominios ni APIs de pago. Si se agota una cuota, mostrar el error y esperar al reinicio.
- Guardar preferencias y avisos en el navegador. No añadir autenticación, bases de datos remotas ni sincronización sin una petición explícita.
- Conservar compatibilidad con las claves existentes de localStorage cuando sea posible.
- No prometer avisos con la aplicación cerrada. Los navegadores pueden suspender las pestañas.
- Mantener la atribución de TradingView y revisar las licencias y condiciones de los proveedores de datos.

## Organización

- `src/App.jsx` coordina selección, cotizaciones, gráficos y avisos.
- `src/components/` contiene componentes React reutilizables.
- `src/data/catalog.js` define activos y la lista inicial. El Worker usa el catálogo para validar solicitudes.
- `src/services/market.js` normaliza barras, convierte divisas y consulta datos con caché en memoria.
- `src/services/storage.js` valida y persiste preferencias locales.
- `src/services/alerts.js` evalúa umbrales y cambios porcentuales.
- `src/worker/` implementa el proxy de datos y el enrutamiento de Cloudflare.
- `src/pwa/sw.js` es la plantilla del service worker. Vite genera la versión de producción con los archivos compilados.
- `public/` contiene iconos y manifiesto. `tests/` contiene pruebas con el ejecutor de Node.

## Comportamiento

- La lista permite añadir, quitar y ordenar activos. Debe quedar al menos uno.
- Los gráficos admiten área y velas, con periodos 1D, 1S, 1M, 6M, 1A y TODO. Los fondos usan área y valores liquidativos diarios.
- Las cotizaciones se muestran en EUR o USD salvo pares con unidades propias. La conversión histórica usa el último tipo disponible anterior a la fecha.
- Los avisos por precio o porcentaje se disparan una vez y pueden reactivarse. Consultar también activos con avisos activos fuera de la lista.
- Los datos nuevos requieren conexión. La PWA almacena la interfaz para abrirla sin red.

## Datos y seguridad

- Validar los parámetros del proxy contra el catálogo. No aceptar URLs arbitrarias.
- Tratar respuestas vacías, errores, límites de cuota y datos incompletos de forma visible. No inventar precios ni convertir con un tipo de cambio ficticio.
- Verificar identidad y moneda de fondos por ISIN. La búsqueda de Yahoo puede devolver resultados ambiguos. Revisar los datos del catálogo con la gestora.
- Distinguir spot, futuros, ETF y cruces sintéticos. Mostrar sustituciones y fechas relevantes.
- Evitar que respuestas antiguas sobrescriban una selección nueva. Mantener los efectos de React con limpieza de recursos.
- Respetar límites y condiciones de las fuentes. No eludir controles de acceso. Nunca guardar secretos en el cliente.
- No publicar la raíz del repositorio como archivos estáticos. El Worker debe servir `dist/`.

## Verificación

Ejecutar `npm run check` después de cambios. Usar `npm run dev` para desarrollo y `npm run dev:worker` para probar la compilación con Wrangler. Los comandos de despliegue requieren una cuenta y autorización del usuario.

Añadir pruebas para conversiones, normalización, alertas y validación de rutas. Revisar también selección rápida, fallos de red, preferencias persistidas, móvil, teclado y actualización de la PWA cuando cambien esas áreas.

## Limitaciones conocidas

- Yahoo y Financial Times pueden cambiar o restringir sus interfaces. El histórico de Kraken tiene límites de disponibilidad.
- La identidad de los fondos resueltos mediante búsqueda necesita verificación adicional. Algunos elementos del catálogo original estaban pendientes de comprobar.
- Las cuotas y condiciones de Cloudflare pueden cambiar. Consultar la documentación oficial antes de desplegar y mantener el plan gratuito.
