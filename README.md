# Cartera · seguimiento privado de inversiones

Aplicación web instalable con HTML, CSS y JavaScript, gráficos Lightweight Charts y un Worker de Cloudflare. Permite consultar fondos, cripto, índices, materias primas y divisas. Es un monitor de precios y avisos, sin registro de operaciones ni conexión a un bróker.

## Acceso privado

El Worker exige un token firmado de Cloudflare Access para **cada archivo y consulta**. Comprueba firma, emisor, audiencia, caducidad y correo del propietario. Sin configuración válida deniega el acceso. El proxy admite únicamente instrumentos y periodos del catálogo y aplica un límite de consultas ponderado.

1. En Cloudflare Zero Trust configura un proveedor de identidad, por ejemplo el PIN por correo. Crea una aplicación Access para el dominio donde publicarás el Worker y una política Allow que incluya únicamente tu correo. No añadas reglas Bypass ni accesos públicos.
2. Copia el dominio del equipo y el identificador de audiencia (AUD) de esa aplicación. Configura estas variables en el Worker desde el panel de Cloudflare.

| Variable | Valor |
|---|---|
| ACCESS_TEAM_DOMAIN | `https://<equipo>.cloudflareaccess.com` |
| ACCESS_AUD | AUD de la aplicación Access |
| OWNER_EMAIL | Tu correo exacto de acceso |

3. Publica el Worker con Wrangler y comprueba que Access cubre la dirección utilizada. Desactiva las rutas y vistas previas innecesarias. El código exige un token válido incluso si queda otra dirección habilitada.
4. Prueba en una ventana privada que un visitante sin sesión y otro correo no acceden a la web, a `/app.js` ni a `/api/asset`. Comprueba después el acceso con tu correo.
5. Si existe una publicación anterior en Pages u otro Worker, protégela o desactívala por separado. Esta rama no cambia despliegues existentes. Si el repositorio es público, su código seguirá siendo público. Para mantenerlo privado cambia su visibilidad en GitHub según corresponda.

No guardes credenciales ni datos de cartera en el repositorio. Usa MFA en tu proveedor de identidad y en Cloudflare y GitHub. El control de acceso reduce el riesgo de uso no autorizado, pero no elimina ataques, costes ni el riesgo de una cuenta comprometida. Configura alertas de uso en Cloudflare. El límite del Worker es aproximado y por ubicación de Cloudflare.

## Desarrollo y despliegue

Requiere Node.js y Wrangler. El proyecto no necesita compilación de frontend.

```sh
node --test tests/*.test.js
npx wrangler deploy --dry-run
npx wrangler deploy
```

El último comando publica el Worker en la cuenta autenticada. Verifica la cuenta y la configuración antes de ejecutarlo. `keep_vars` conserva las variables configuradas en el panel. El entorno local con `npx wrangler dev` no permite entrar sin un token Access válido y no incluye un acceso alternativo. Las pruebas unitarias no requieren Cloudflare.

## Datos y limitaciones

- Yahoo Finance proporciona series de mercados. Se comprueban símbolo y divisa. Un futuro utilizado como respaldo del oro se señala como aproximado.
- Los fondos requieren coincidencia de ISIN y divisa EUR. Yahoo se acepta solo si confirma el ISIN exacto. Financial Times se usa como respaldo si confirma ISIN y divisa. Si las fuentes no permiten confirmarlos, el fondo queda sin datos.
- Kraken proporciona cripto. Los cruces calculados se identifican como aproximados y sus máximos y mínimos son estimaciones. El histórico de Kraken tiene límites de profundidad.
- Frankfurter proporciona tipos históricos EUR/USD. Para gráficos intradía se utiliza el cambio actual y se indica la aproximación. Si falta el cambio histórico necesario, el gráfico convertido no se muestra.
- La lista muestra fuente y fecha cuando la fuente la facilita. En Kraken se muestra la hora de consulta si no hay hora de mercado confirmada. Se advierte si un dato supera diez minutos para cripto o cinco días para otros activos. Estos umbrales son orientativos y pueden incluir fines de semana o festivos.
- La caché de cotizaciones se mantiene en memoria. Si falla la red, los datos recuperados de caché se marcan como antiguos. Las preferencias y los avisos se guardan en el navegador. Los avisos se comprueban mientras la app está abierta y omiten cotizaciones marcadas como antiguas o aproximadas.
- La aplicación requiere conexión. No almacena respuestas privadas en la caché del service worker. Si utilizaste una versión anterior, revisa los datos del sitio en el navegador y elimina los que ya no necesites.

Las fuentes externas pueden cambiar, limitar solicitudes o dejar de responder. Los datos no garantizan precios ejecutables. Revisa los términos de uso de cada proveedor antes de ampliar el uso.

## Catálogo

Para añadir instrumentos, actualiza el catálogo de `app.js` y las listas permitidas de `src/asset.js`. Verifica ISIN, clase, divisa y fuente. Añade pruebas y comprueba los datos con el proveedor. El proxy rechaza instrumentos que no estén en su lista.

## Estructura

- `app.js`, `index.html`, `style.css` contienen la interfaz.
- `src/worker.js` protege archivos y API y aplica límites.
- `src/auth.js` valida los tokens de Access.
- `src/asset.js` consulta y normaliza proveedores.
- `tests/` contiene pruebas locales.
- `AGENTS.md` recoge el plan y las normas de mantenimiento.

Documentación de referencia de Cloudflare

- [Validación de tokens Access](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [Archivos y ejecución previa del Worker](https://developers.cloudflare.com/workers/static-assets/binding/)
- [Límites de uso](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
