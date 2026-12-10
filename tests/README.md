# Tests de Stuffsus

Suites de integración que arrancan la API real y ejercitan la tienda, el panel de administración y la API. No usan mocks: hablan HTTP contra una instancia real y, cuando hace falta, cargan el HTML con jsdom.

## Requisitos

- .NET SDK 11
- Node.js 20 o superior

## Uso

```bash
npm install          # solo la primera vez
npm test             # compila en Release y ejecuta las 17 suites
```

`npm test` es autocontenido:

1. Compila `backend/Stuffsus.Api` en Release.
2. Elige un puerto libre y arranca la API con **una base de datos temporal**.
3. Copia `wwwroot/` a una carpeta temporal, de modo que las subidas de los tests no ensucian `wwwroot/uploads/`.
4. Ejecuta las suites en orden y apaga el servidor.
5. Borra los datos temporales si todo pasa; si algo falla, los conserva y deja el log en `tests/.tmp/server.log`.

## Opciones

| Comando / variable | Efecto |
| --- | --- |
| `npm test -- --only api` | Ejecuta solo las suites cuyo nombre contiene `api` (admite comas: `--only frontend,ui-features`). |
| `npm run test:api` | Atajo para `--only api`. |
| `npm run test:store` | Atajo para las suites de tienda (`--only frontend,ui-features`). |
| `npm run test:admin` | Atajo para las suites de administración (`--only admin`). |
| `npm run test:keep` | Conserva la BD y el `wwwroot` temporales al terminar. |
| `TEST_BASE=http://localhost:5080 npm test` | Usa un servidor ya arrancado en vez de crear uno. |
| `TEST_DATA_DIR=/ruta/a/data npm test` | Con `TEST_BASE`, indica la carpeta de datos para poder leer `outbox/` en las suites de email. |
| `SKIP_BUILD=1 npm test` | No recompila (usa el binario Release existente). |
| `KEEP_TMP=1 npm test` | Igual que `test:keep`. |

## Suites

| Archivo | Cubre |
| --- | --- |
| `test-api.mjs` | Autenticación, productos, categorías, carrito, checkout, pedidos, usuarios, newsletter y ajustes. |
| `test-features.mjs` | Filtros, búsqueda, cupones, fusión de carrito y cálculo de totales. |
| `test-ui-features.mjs` | Flujo de compra en jsdom: carrito, cupón, checkout y historial. |
| `test-frontend.mjs` | Render de la tienda, tarjetas, badges y drawer del carrito. |
| `test-frontend2.mjs` | Selector de idioma, moneda y persistencia. |
| `test-upload.mjs` | Subida de imágenes, validación por firma y borrado. |
| `test-bulk.mjs` | Acciones masivas de productos. |
| `test-admin-sidebar.mjs` | Navegación y menú lateral del admin. |
| `test-admin-v12.mjs` | Seguridad, CSV, auditoría, backup, newsletter y usuarios. |
| `test-admin-ui-v12.mjs` | Panel de administración en jsdom. |
| `test-v13.mjs` | Slugs SEO, tasas de cambio, i18n, deep links, página legal y editor de categorías. |
| `test-v14.mjs` | Reset de contraseña (token de un solo uso, caducidad y cierre de sesiones), emails de bienvenida/pedido/envío/entrega/newsletter y formularios del login. |
| `test-v15.mjs` | Seguimiento y cancelación de pedidos, productos relacionados, baja de newsletter, aviso de cookies y páginas nuevas. |
| `test-v16.mjs` | Direcciones guardadas, datos de entrega y notas del pedido, línea de tiempo, avisos de reposición, formulario de contacto, sugerencias de búsqueda y exportación/borrado de cuenta. |
| `test-v17.mjs` | Filtros y paginación de pedidos/usuarios, detalle de cliente con gasto histórico, cambio de email/contraseña, cupones de envío gratis, respuestas a mensajes, campañas de newsletter, métricas de soporte, factura y “volver a comprar”. |
| `test-v18.mjs` | Devoluciones (validación, solicitud, cancelación, aprobación, reembolso y reposición de stock, también sin cuenta desde el seguimiento público), seguimiento por número + email, filtros y paginación de productos, métricas de devoluciones, emails y UI de tienda/admin. |
| `test-reviews.mjs` | Reseñas: validación, moderación, media combinada, edición, borrado, acciones masivas, ficha de producto y panel de admin. |

## Añadir una suite

1. Crea `tests/suites/mi-suite.mjs`.
2. Lee la URL base de `process.env.TEST_BASE` (el runner la inyecta).
3. Si usas jsdom, importa `{ JSDOM, VirtualConsole } from 'jsdom'`.
4. Importa la versión esperada desde `tests/lib/version.mjs` en vez de escribirla a mano.
5. Añade el archivo a la lista `suites` de `tests/run.mjs`.

Cada suite debe terminar con código de salida distinto de cero si hay fallos: el runner lo usa para el resumen y para el CI.

## CI

El job `Integration tests` de `.github/workflows/ci.yml` ejecuta `npm ci` y `npm test` en cada push y pull request, y sube `tests/.tmp/` como artefacto si algo falla.
