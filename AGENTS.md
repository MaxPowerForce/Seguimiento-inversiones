# Guía de mantenimiento

## Objetivo

Mantener un monitor de inversiones privado para un único propietario. Conservar la interfaz sin compilación y el despliegue en Cloudflare Workers.

## Seguridad

- Mantener la validación de Access antes de servir cualquier archivo o API. Denegar acceso si falta configuración.
- No introducir excepciones de autenticación en producción ni guardar tokens, correos reales o secretos en el repositorio.
- Mantener el proxy limitado al catálogo y a ventanas conocidas. Revisar costes y límites de uso al añadir proveedores.
- No desplegar ni cambiar políticas o dominios sin autorización explícita.

## Datos

- Verificar identidad, clase y divisa de fondos. Rechazar resultados sin confirmación suficiente.
- Mostrar fuente, fecha y advertencias de datos antiguos, aproximados o incompletos.
- No convertir históricos con el cambio actual de forma silenciosa.
- No activar avisos con datos marcados como antiguos o aproximados.

## Plan actualizado

1. Implementado en esta rama. Validación de instrumentos, metadatos de cotización, avisos de calidad y acceso privado con Access.
2. Implementado en esta rama. Listas permitidas, límite de consultas, cabeceras de seguridad y pruebas unitarias básicas.
3. Pendiente de configuración del propietario. Crear la aplicación Access, asignar variables y probar acceso permitido y denegado en el dominio real.
4. Pendiente de validación con proveedores reales. Confirmar fondos y clases, fechas, divisas, cambios históricos y respaldo del oro. Revisar si FT y Yahoo entregan los metadatos exigidos.
5. Ampliar pruebas de integración con respuestas grabadas de proveedores y comprobar la interfaz en móvil y escritorio.
6. Evaluar avisos push con la app cerrada y gestión de operaciones como proyectos separados.

## Verificación

Ejecutar `node --test tests/*.test.js` y comprobar sintaxis de los scripts modificados. Antes de publicar, ejecutar `npx wrangler deploy --dry-run` y revisar la cuenta y las variables. Las pruebas locales no sustituyen la comprobación de Access en Cloudflare.
