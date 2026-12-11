# Stuffsus Shop

Tienda online completa: **frontend HTML/CSS/JS** + **backend ASP.NET Core (C#)** con SQLite y panel de administración.

## Requisitos

- .NET SDK 11.0 (o superior)

## Ejecutar

Desde la raíz del proyecto:

```bash
chmod +x start.sh
./start.sh
```

O manualmente:

```bash
cd backend/Stuffsus.Api
dotnet run --urls http://localhost:5080
```

Abre **http://localhost:5080** para la tienda y **http://localhost:5080/admin.html** para el panel de administración.
El backend sirve simultáneamente la API (`/api/...`) y los archivos estáticos de `wwwroot/`.
La base de datos SQLite se crea automáticamente en `backend/Stuffsus.Api/data/stuffsus.db` con 33 productos, 6 categorías y la cuenta de administrador inicial.

## Cuentas de prueba

| Rol | Email | Contraseña |
| --- | --- | --- |
| Administrador | `admin@example.com` | `Admin123!` |

La cuenta de administrador se puede personalizar con `STUFFSUS_ADMIN_EMAIL` y `STUFFSUS_ADMIN_PASSWORD` antes del primer arranque. Para crear además un cliente de demostración (`demo@example.com` / `Demo1234!`), arranca con `STUFFSUS_SEED_DEMO=1`.

También existe **Continue as Guest** para entrar sin registrarse.

## Panel de administración

`http://localhost:5080/admin.html` (solo usuarios con rol `Admin`):

- **Dashboard**: KPIs (productos, pedidos, usuarios, ingresos, valor medio del pedido, suscriptores, stock bajo y **métricas de soporte**: mensajes sin leer, avisos de reposición y reseñas pendientes), gráfica de ventas de los últimos 7/14/30/90 días, pedidos por estado, productos más vendidos, pedidos recientes y alertas de stock.
- **Products**: crear, editar, eliminar (individual o **varios a la vez** marcando checkboxes y pulsando “Eliminar seleccionados”), cambiar stock, visibilidad y destacados; **búsqueda y filtros por categoría, estado y stock (en stock, stock bajo, agotado)** con paginación y contadores. Se pueden **subir imágenes** desde el equipo (PNG/JPG/WEBP/GIF, máx. 5 MB), con vista previa. Los archivos se guardan en `wwwroot/uploads/` y se sirven como `/uploads/<archivo>`. Cada producto recibe un **slug SEO único** generado a partir del nombre y actualizado si el nombre cambia. Exportación CSV incluida.
- **Categories**: crear, editar, eliminar (bloquea si tienen productos), ordenar y asignar una **imagen de portada** además del icono. Exportación CSV incluida.
- **Orders**: listado con **búsqueda, filtros por estado y rango de fechas, paginación** y contadores por estado. Ver detalles con **línea de tiempo** (creación, cambios de estado, seguimiento y cancelación), cambiar estado (Pending / Paid / Shipped / Delivered / Cancelled), guardar **transportista y número de seguimiento** y una **nota interna** por pedido, eliminar y **acciones masivas** (cambiar estado o borrar varios pedidos). Al cancelar se devuelve el stock y se ajusta el uso del cupón. Cada pedido tiene **factura imprimible** (`/api/orders/{id}/invoice`). Exportación CSV incluida.
- **Returns**: solicitudes de devolución con filtro por estado y búsqueda por pedido, cliente, email o producto, paginación y contadores. Cada solicitud muestra los artículos, el motivo, el importe estimado y permite **aprobar, rechazar, marcar como reembolsada** (con nota interna opcional). Al reembolsar se **devuelve el stock** al catálogo y se avisa al cliente por email; las devoluciones reembolsadas o canceladas quedan cerradas. Exportación CSV incluida.
- **Messages**: bandeja del formulario de contacto con filtro leídos/no leídos, búsqueda, marcado como leído, **respuesta por email** desde el panel y borrado individual o masivo.
- **Stock alerts**: clientes que pidieron aviso cuando un producto agotado vuelva; se envían automáticamente al reponer stock y se pueden filtrar y borrar.
- **Users**: listado con **búsqueda, filtros por rol y estado, paginación** y **detalle de cliente** (pedidos, gasto histórico, última compra y direcciones). Crear usuarios, cambiar roles, activar/desactivar, eliminar y **acciones masivas** (activar, desactivar, borrar). Exportación CSV incluida.
- **Site content**: editar textos que aparecen en la tienda (marca, tagline, CTA, copyright...), el umbral de envío gratis, la tarifa de envío, el porcentaje de impuestos y las **tasas de cambio** de EUR, GBP, JPY, CAD y AUD respecto al USD.
- **Coupons**: crear y editar cupones de porcentaje, importe fijo o **envío gratis**, con subtotal mínimo, caducidad, estado y límite de usos. Se aplican en el checkout.
- **Reviews**: moderar las reseñas de los clientes (pendientes, aprobadas y rechazadas), ver el texto completo, aprobar/rechazar y eliminar de forma individual o masiva. Solo las aprobadas se publican y cuentan para la valoración media.
- **Newsletter**: ver y eliminar suscriptores (individual o en bloque), y **enviar campañas** por email a todos los suscriptores con enlace de baja único. Exportación CSV incluida.
- **Audit log**: historial de cambios con administrador, acción, entidad, detalles y fecha; filtros por entidad y email.
- **Backup**: descarga una copia consistente de SQLite (`VACUUM INTO`), restauración con confirmación `RESTORE` (crea antes una copia de seguridad automática) y estado del health check.

## Compras y cuenta

- **Filtros**: categoría, búsqueda, orden (relevancia, precio, valoración, novedades), rango de precio y chips para quitar filtros; el estado se sincroniza con la URL para poder compartir enlaces. La barra de búsqueda muestra **sugerencias** con imagen, categoría y precio.
- **Enlaces SEO**: cada ficha se abre como `/?product=<slug>` con URL canónica y datos estructurados `Product` (precio, stock, valoración); se puede enlazar directamente a un producto y se abre al cargar la página.
- **Idiomas**: inglés, español, francés, alemán, portugués y japonés, con selector en el panel de cuenta. Se traducen navegación, filtros, ficha, carrito, checkout, cuenta, estados de pedido y pie de página; el atributo `lang` del documento se actualiza.
- **Monedas**: USD, EUR, GBP, JPY, CAD y AUD con formato localizado (`Intl.NumberFormat`) y tasas configurables desde el admin; el importe real del pedido siempre se calcula en USD.
- **Wishlist**: favoritos por usuario o invitado, con botón en tarjetas y ficha de producto, y listado en el panel de cuenta.
- **Checkout**: desglose de subtotal, envío (gratis a partir del umbral configurado), impuestos y cupón; admite **teléfono, país y nota de entrega**, y permite elegir o guardar una **dirección** de la cuenta.
- **Direcciones**: hasta 10 direcciones guardadas por cliente, con etiqueta, destinatario, teléfono, dirección, ciudad, código postal y país; una es la predeterminada y se puede cambiar o eliminar.
- **Historial**: cada cliente ve sus pedidos y puede abrir el detalle con productos, totales, transportista, número de seguimiento, datos de entrega, nota y **línea de tiempo** de estados. Mientras esté *Pending* o *Paid* puede **cancelar el pedido** desde el detalle; el stock vuelve al catálogo y se ajusta el cupón. Desde el detalle puede **descargar la factura imprimible** y **volver a comprar** los mismos artículos (respetando el stock disponible).
- **Devoluciones**: desde un pedido *Delivered* se puede **solicitar una devolución** (hasta 30 días desde la entrega) seleccionando artículos y cantidades, indicando el motivo y viendo el reembolso estimado. El cliente sigue el estado en el panel de cuenta y puede **cancelar** la solicitud mientras esté pendiente. La sección *Returns* muestra todas sus devoluciones y los reembolsos emitidos.
- **Seguimiento público**: página `/track.html` donde cualquier cliente consulta un pedido con **número + email de compra**, sin iniciar sesión, y ve estado, transportista, artículos, total, datos de entrega, línea de tiempo y devoluciones. Los pedidos entregados permiten además **solicitar la devolución sin cuenta** con esos mismos datos. También se enlaza desde el pie y desde los emails.
- **Descubrimiento**: cada ficha muestra una sección de **productos relacionados** de la misma categoría y la portada recuerda los **vistos recientemente** en este navegador.
- **Sin stock**: en productos agotados se puede dejar el email para recibir un **aviso automático** cuando el admin reponga unidades.
- **Cookies**: aviso de consentimiento con opciones “Aceptar todo” o “Solo esenciales”, enlazado a la política de cookies.
- **Newsletter**: la bienvenida incluye un enlace de baja de un solo uso (`/unsubscribe.html?token=...`); al darse de baja el suscriptor desaparece del panel.
- **Contacto**: página `/contact.html` con formulario (protección antispam) que guarda el mensaje y avisa por email a la tienda.
- **Privacidad**: desde el panel de cuenta se pueden **exportar todos los datos** en JSON y **eliminar la cuenta** confirmando la contraseña (los pedidos se conservan para contabilidad).
- **Cuenta**: edición de **nombre y email** con validación de duplicados, **verificación de email** con enlace firmado (token hasheado, caduca en 3 días) y **cambio de contraseña** verificando la actual (mínimo 8 caracteres y cierre del resto de sesiones).
- **Contraseñas**: enlace “Forgot your password?” en el login; enviar un enlace de un solo uso (caduca en 60 minutos) que invalida las sesiones abiertas al cambiar la contraseña. La respuesta es siempre la misma para no revelar qué emails están registrados.
- **Emails**: bienvenida al crear la cuenta, confirmación de pedido, aviso al pasar a *Shipped* (con transportista y seguimiento si están definidos), correo de entrega (con invitación a dejar reseña) al pasar a *Delivered* y aviso de cancelación. Las devoluciones envían email al cliente al solicitarlas, aprobarlas, rechazarlas y reembolsarlas, y avisan a la tienda de cada nueva solicitud. La newsletter envía una bienvenida solo la primera vez, con enlace de baja. Todo sale por SMTP; sin SMTP configurado se guarda en `data/outbox/` para desarrollo.
- **Reseñas**: cada cliente puede puntuar (1–5) y escribir una reseña por producto desde la ficha; queda pendiente de moderación y se puede editar o borrar. La media y el número de valoraciones del producto combinan la base histórica con las reseñas aprobadas, y la ficha muestra el desglose por estrellas.
- **Fusión de carrito**: al iniciar sesión, el carrito y la wishlist de invitado se combinan con los de la cuenta.

## API principal

Pública:

- `GET /api/products?category=&search=&page=&pageSize=&sort=&minPrice=&maxPrice=` (`sort`: `price-asc`, `price-desc`, `rating`, `newest`)
- `GET /api/products/featured?limit=6`, `GET /api/products/{id}`, `GET /api/products/slug/{slug}`, `GET /api/products/{id}/related?limit=4`, `GET /api/products/suggest?q=&limit=6`, `POST /api/products/{id}/notify` (`{ email }`)
- `GET /api/categories` (incluye `image`), `GET /api/site` (incluye `rates`)
- `POST /api/newsletter`, `GET /api/newsletter/unsubscribe?token=`, `POST /api/contact` (`{ name, email, subject, body }`)
- `POST /api/auth/register|login|guest`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`, `POST /api/auth/change-password` (`{ currentPassword, newPassword }`), `POST /api/auth/verify-email` (`{ token }`), `POST /api/auth/verify-email/resend`, `GET|PUT /api/auth/me`, `DELETE /api/auth/me` (`{ password }`), `GET /api/account/export`
- `GET|POST /api/addresses`, `PUT|DELETE /api/addresses/{id}`, `POST /api/addresses/{id}/default`
- `GET /api/cart`, `POST /api/cart/items`, `PUT|DELETE /api/cart/items/{id}`, `DELETE /api/cart`, `POST /api/cart/merge` (fusiona carrito y wishlist y reclama los pedidos de invitado del mismo email)
- `GET /api/wishlist`, `POST|DELETE /api/wishlist/{productId}`
- `GET /api/products/{id}/reviews`, `POST /api/products/{id}/reviews` (`{ rating, title, body }`), `DELETE /api/products/{id}/reviews/mine`
- `POST /api/checkout/quote` (`{ couponCode }`), `POST /api/checkout`, `GET /api/orders`, `POST /api/orders/{id}/cancel`, `POST /api/orders/{id}/reorder`, `GET /api/orders/{id}/invoice` (factura HTML imprimible)
- `POST /api/orders/lookup` (`{ number, email }`, seguimiento público), `POST /api/orders/lookup/returns` (`{ number, email, reason, items }`, devolución sin cuenta), `GET /api/returns`, `POST /api/orders/{id}/returns` (`{ reason, items: [{ orderItemId, quantity }] }`), `POST /api/returns/{id}/cancel`

Administración (requiere `Authorization: Bearer <token>` de un admin):

- `GET /api/admin/summary?days=14` (KPIs + `salesByDay`, `ordersByStatus`, `topProducts`, métricas de soporte)
- `POST /api/admin/upload` (multipart, campo `file`), `DELETE /api/admin/upload/{fileName}`
- `GET|POST /api/admin/products` (filtros `search`, `category`, `status`, `stock`; paginación con `paged=true&page=&pageSize=`), `PUT|DELETE /api/admin/products/{id}`, `PATCH /api/admin/products/{id}/stock`, `POST /api/admin/products/bulk-delete` (`{ ids: [...] }`)
- `GET|POST /api/admin/categories`, `PUT|DELETE /api/admin/categories/{id}`
- `GET /api/admin/orders` (filtros `status`, `search`, `from`, `to`; paginación con `paged=true&page=&pageSize=`) y `GET /api/admin/orders/{id}`, `PATCH /api/admin/orders/{id}/status`, `PATCH /api/admin/orders/{id}/tracking` (`{ carrier, trackingNumber }`), `PATCH /api/admin/orders/{id}/notes` (`{ adminNote }`), `DELETE /api/admin/orders/{id}`, `POST /api/admin/orders/bulk-status` (`{ ids, status }`), `POST /api/admin/orders/bulk-delete` (`{ ids }`)
- `GET /api/admin/returns?status=&search=&paged=true&page=&pageSize=` (contadores por estado e importe reembolsado), `GET /api/admin/returns/{id}`, `PATCH /api/admin/returns/{id}` (`{ status, adminNote }`; estados `Approved`, `Rejected`, `Refunded`, `Cancelled`)
- `GET /api/admin/messages?status=unread|read&search=`, `PATCH|DELETE /api/admin/messages/{id}` (`{ isRead }`), `POST /api/admin/messages/{id}/reply` (`{ body }`), `POST /api/admin/messages/bulk-delete` (`{ ids }`)
- `GET /api/admin/stock-notifications?status=pending|notified`, `DELETE /api/admin/stock-notifications/{id}`, `POST /api/admin/stock-notifications/bulk-delete` (`{ ids }`)
- `GET|POST /api/admin/users`, `GET /api/admin/users/{id}` (pedidos, gasto histórico, última compra y direcciones), `PATCH /api/admin/users/{id}/role|active`, `DELETE /api/admin/users/{id}`, `POST /api/admin/users/bulk-active` (`{ ids, status }`), `POST /api/admin/users/bulk-delete` (`{ ids }`)
- `GET|PUT /api/admin/site`, `GET /api/admin/newsletter`, `DELETE /api/admin/newsletter/{id}`, `POST /api/admin/newsletter/bulk-delete` (`{ ids }`), `POST /api/admin/newsletter/campaign` (`{ subject, body }`)
- `GET|POST /api/admin/coupons`, `PUT|DELETE /api/admin/coupons/{id}`
- `GET /api/admin/reviews?status=pending|approved|rejected&search=`, `PATCH|DELETE /api/admin/reviews/{id}`, `POST /api/admin/reviews/bulk-moderate` (`{ ids, isApproved }`), `POST /api/admin/reviews/bulk-delete` (`{ ids }`)
- `GET /api/admin/export/{products|orders|returns|users|subscribers}` (CSV UTF-8 con BOM)
- `GET /api/admin/audit?limit=&entity=&actor=`
- `GET /api/admin/backup`, `POST /api/admin/restore?confirm=RESTORE` (multipart, campo `file`; máx. 100 MB)

Sistema:

- `GET /api/health` (estado de la API y de la base de datos)
- `GET /robots.txt`, `GET /sitemap.xml` (home, página legal, seguimiento, categorías activas y productos con slug)

## Seguridad y calidad

- Validación de subidas por **cabecera mágica** (PNG/JPG/GIF/WEBP); el nombre y la extensión enviados por el cliente no se usan para decidir el tipo.
- **Rate limiting** por IP en login/registro (`auth`), checkout y subidas (`upload`), con respuesta JSON 429; además, bloqueo temporal de 15 minutos por cuenta tras 5 intentos fallidos de login.
- **Contraseñas**: mínimo 8 caracteres y rechazo de las más comunes, tanto al registrarse como al restablecer o cambiar la contraseña.
- **Sesiones**: los tokens de sesión se guardan como hash SHA-256; una copia de la base de datos no se puede reutilizar para autenticarse. Cambiar la contraseña cierra las demás sesiones.
- **Checkout atómico**: stock y cupones se descuentan con actualizaciones condicionales dentro de una transacción, así que dos compras simultáneas no pueden vender la misma unidad ni superar el límite de usos de un cupón.
- **Compresión** Brotli/Gzip en respuestas JSON, XML, CSV y SVG.
- **CORS restringido** a orígenes conocidos (configurable con `STUFFSUS_ORIGINS`).
- Cabeceras de seguridad: `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy` y HSTS en HTTPS.
- Log de auditoría de las mutaciones del panel (productos, categorías, pedidos, usuarios, cupones, reseñas, newsletter, mensajes, avisos de stock, site, backups y subidas).
- Reset de contraseña con tokens aleatorios de 32 bytes (solo se guarda su hash SHA-256), caducidad de 60 minutos, un solo uso y cierre de sesiones al cambiar la contraseña.
- Copias de seguridad y restauración de SQLite sin detener la aplicación; la restauración valida la cabecera SQLite y las tablas antes de reemplazar la base de datos.
- El esquema se actualiza sobre bases de datos existentes (`EnsureExtraSchema`) sin borrar datos.

## PWA, SEO y accesibilidad

- `manifest.webmanifest` con iconos, modo standalone y shortcuts; service worker (`/sw.js`) que cachea el shell y los estáticos (las rutas `/api/` y `/uploads/` nunca se cachean).
- Metadatos Open Graph/Twitter, `theme-color`, favicon e imagen de icono; JSON-LD de `Organization` y `WebSite` con `SearchAction`, más JSON-LD `Product` al abrir una ficha.
- `robots.txt` y `sitemap.xml` dinámicos (home, página legal, categorías activas y productos con slug). Cada producto tiene además una página server-rendered en `/p/<slug>` con título, descripción, imagen Open Graph, canonical, JSON-LD y resumen sin JavaScript, pensada para buscadores y previsualizaciones de enlaces.
- Enlace “Skip to products” y foco visible para navegación por teclado; los modales de la tienda y del panel usan `role="dialog"`, `aria-modal`, etiqueta accesible, trampa de foco y cierre con `Escape` devolviendo el foco al origen.
- Aviso de cookies con consentimiento persistente, página de contacto y baja de newsletter `noindex`.
- Página 404 personalizada (`/404.html`).
- Páginas legales y de soporte en `/legal.html`: términos, privacidad, devoluciones, envíos, cookies y FAQ, enlazadas desde el pie.

## Docker y CI

Construcción y ejecución con Docker (la base de datos y las subidas quedan en volúmenes):

```bash
docker compose up -d --build
# tienda:  http://localhost:5080
# admin:   http://localhost:5080/admin.html
docker compose logs -f stuffsus
```

El `Dockerfile` es multi-stage (SDK 11 → runtime ASP.NET 11), ejecuta la app como usuario sin privilegios y usa `STUFFSUS_ROOT`, `STUFFSUS_WEBROOT` y `STUFFSUS_DATA_DIR` para localizar los estáticos y los datos. El flujo de GitHub Actions (`.github/workflows/ci.yml`) compila en Release, arranca la API, comprueba `health`, `site`, `products`, `robots.txt`, `sitemap.xml`, `legal.html`, `manifest.webmanifest` y construye la imagen Docker.

Para HTTPS, reverse proxy, backups automáticos, reglas de CDN y la ruta de migración a PostgreSQL, consulta [`DEPLOY.md`](DEPLOY.md).

## Entorno

Variables opcionales:

| Variable | Descripción |
| --- | --- |
| `STUFFSUS_ROOT` | Raíz del proyecto (por defecto se calcula desde el binario). |
| `STUFFSUS_WEBROOT` | Carpeta de estáticos (por defecto `wwwroot`). |
| `STUFFSUS_DATA_DIR` | Carpeta de datos y backups (por defecto `backend/Stuffsus.Api/data`). |
| `STUFFSUS_DB` | Ruta alterna del archivo SQLite. |
| `STUFFSUS_ADMIN_EMAIL` | Email del administrador inicial (por defecto `admin@example.com`). Solo se usa al crear la BD. |
| `STUFFSUS_ADMIN_PASSWORD` | Contraseña del administrador inicial (por defecto `Admin123!`). Cámbiala en producción. |
| `STUFFSUS_SEED_DEMO` | `1` crea un cliente de demostración `demo@example.com` / `Demo1234!`. |
| `STUFFSUS_ORIGINS` | Orígenes CORS separados por coma (por defecto `http://localhost:5080,http://127.0.0.1:5080`). |
| `STUFFSUS_PUBLIC_URL` | URL pública usada en los enlaces de los emails (por defecto, el origen de la petición). |
| `STUFFSUS_SMTP_HOST` | Servidor SMTP. Si no se define, los emails se escriben en `data/outbox/`. |
| `STUFFSUS_SMTP_PORT` | Puerto SMTP (por defecto `587`). |
| `STUFFSUS_SMTP_USER` | Usuario SMTP. |
| `STUFFSUS_SMTP_PASSWORD` | Contraseña SMTP. |
| `STUFFSUS_SMTP_FROM` | Remitente (por defecto el usuario SMTP o `no-reply@stuffsus.local`). |
| `STUFFSUS_SMTP_SECURE` | `false` desactiva STARTTLS (por defecto activado). |
| `STUFFSUS_RATE_AUTH` | Peticiones por minuto y por IP en endpoints sensibles (por defecto `120`). |
| `STUFFSUS_RATE_CHECKOUT` | Checkouts por minuto y por IP (por defecto `60`). |
| `STUFFSUS_RATE_UPLOAD` | Subidas por minuto y por IP (por defecto `30`). |

## Estructura

```
backend/Stuffsus.Api/   # API C# (Program.cs, Models, Data, Services)
wwwroot/                # index.html, login.html, admin.html, legal.html, track.html, 404.html, style.css, js/, img/
wwwroot/manifest.webmanifest, sw.js   # PWA
backend/Stuffsus.Api/data/backups/    # copias de seguridad SQLite
tests/                                # suites de integración (API, tienda y admin)
Dockerfile, docker-compose.yml        # despliegue con Docker
.github/workflows/ci.yml              # build + smoke tests + tests + imagen Docker
```

## Pruebas

Las suites de integración están en `tests/` y se ejecutan contra una instancia real de la API. `npm test` compila en Release, arranca la app en un puerto libre con **base de datos temporal** y un `wwwroot` copiado (para no tocar `wwwroot/uploads/`), ejecuta las 21 suites y limpia todo al terminar. No hace falta arrancar el servidor a mano.

```bash
npm install     # solo la primera vez
npm test
```


