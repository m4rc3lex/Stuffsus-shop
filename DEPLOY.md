# Despliegue de Stuffsus

Guía práctica para publicar la tienda fuera de `localhost`. La aplicación es una sola imagen: sirve la API (`/api/...`) y los estáticos de `wwwroot/` desde el mismo origen.

## 1. Docker Compose

```bash
git clone https://github.com/tu-usuario/stuffsus-shop.git
cd stuffsus-shop
docker compose up -d --build
docker compose logs -f stuffsus
```

- Tienda: `http://<servidor>:5080/`
- Admin: `http://<servidor>:5080/admin.html`
- Health: `http://<servidor>:5080/api/health`

Los datos persisten en dos volúmenes: `stuffsus-data` (SQLite + backups) y `stuffsus-uploads` (imágenes subidas). Para usar rutas del host, sustituye los volúmenes por bind mounts:

```yaml
volumes:
  - ./data:/app/data
  - ./wwwroot/uploads:/app/wwwroot/uploads
```

El contenedor corre como usuario `app`; si usas bind mounts, dale permisos de escritura (por ejemplo `chown -R 1654:1654 data wwwroot/uploads`).

## 2. Variables de entorno

| Variable | Uso |
| --- | --- |
| `ASPNETCORE_URLS` | Dirección de escucha (por defecto `http://+:5080` en la imagen). |
| `STUFFSUS_ROOT` | Raíz de la app dentro del contenedor (`/app`). |
| `STUFFSUS_WEBROOT` | Carpeta de estáticos (`/app/wwwroot`). |
| `STUFFSUS_DATA_DIR` | Carpeta de SQLite y backups (`/app/data`). |
| `STUFFSUS_DB` | Ruta alternativa del archivo SQLite. |
| `STUFFSUS_ADMIN_EMAIL` | Email del administrador inicial (solo al crear la BD). |
| `STUFFSUS_ADMIN_PASSWORD` | Contraseña del administrador inicial (cámbiala en producción). |
| `STUFFSUS_SEED_DEMO` | `1` crea un cliente demo (`demo@example.com` / `Demo1234!`). |
| `STUFFSUS_ORIGINS` | Orígenes permitidos por CORS, separados por coma. En producción usa tu dominio real. |
| `STUFFSUS_PUBLIC_URL` | URL pública (p. ej. `https://stuffsus.example.com`) usada en los enlaces de los emails. |
| `STUFFSUS_SMTP_HOST` | Servidor SMTP. Sin esta variable los emails van a `data/outbox/` (solo desarrollo). |
| `STUFFSUS_SMTP_PORT` | Puerto SMTP (587 por defecto, STARTTLS). |
| `STUFFSUS_SMTP_USER` | Usuario SMTP. |
| `STUFFSUS_SMTP_PASSWORD` | Contraseña o API key del proveedor. |
| `STUFFSUS_SMTP_FROM` | Remitente verificado (por defecto el usuario SMTP). |
| `STUFFSUS_SMTP_SECURE` | `false` para desactivar STARTTLS (no recomendado). |

Ejemplo:

```yaml
environment:
  STUFFSUS_ORIGINS: "https://stuffsus.example.com,https://www.stuffsus.example.com"
  STUFFSUS_PUBLIC_URL: "https://stuffsus.example.com"
  STUFFSUS_SMTP_HOST: "smtp.resend.com"
  STUFFSUS_SMTP_PORT: "587"
  STUFFSUS_SMTP_USER: "resend"
  STUFFSUS_SMTP_PASSWORD: "${SMTP_PASSWORD}"
  STUFFSUS_SMTP_FROM: "Stuffsus <no-reply@stuffsus.example.com>"
```

No publiques el puerto 5080 directamente en Internet: ponlo detrás de un proxy con HTTPS.

## 3. Reverse proxy con Caddy (HTTPS automático)

```caddyfile
stuffsus.example.com {
    encode zstd gzip
    reverse_proxy 127.0.0.1:5080
}
```

Con Nginx:

```nginx
server {
    listen 443 ssl http2;
    server_name stuffsus.example.com;

    ssl_certificate     /etc/letsencrypt/live/stuffsus.example.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/stuffsus.example.com/privkey.pem;

    client_max_body_size 120m;   # subidas y restauración de backups

    location / {
        proxy_pass http://127.0.0.1:5080;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

La app detecta HTTPS a través de `X-Forwarded-Proto` y aplica HSTS. Si añades un proxy delante, configura también `ForwardedHeaders` en ASP.NET o asegúrate de que el proxy envía las cabeceras anteriores.

## 4. Backups

- El admin puede descargar un backup consistente con `GET /api/admin/backup` y restaurarlo con confirmación `RESTORE`.
- Los backups automáticos de una restauración se guardan en `STUFFSUS_DATA_DIR/backups/`.
- Copia periódicamente el volumen de datos fuera del servidor. Ejemplo de cron:

```bash
0 3 * * * docker run --rm -v stuffsus-data:/data -v /srv/backups:/out alpine \
  sh -c 'tar czf /out/stuffsus-$(date +\%F).tgz -C /data .'
```

- Conserva también `wwwroot/uploads` si quieres mantener las imágenes subidas.
- Prueba una restauración real al menos una vez al mes en un entorno de staging.

## 5. CDN y caché

Reglas recomendadas si pones Cloudflare, Bunny u otro CDN delante:

- **No cachear** `/api/*` (datos privados y mutaciones) ni `/admin.html`.
- **No cachear** `/sw.js` durante mucho tiempo: usa `Cache-Control: no-cache` para que las actualizaciones del service worker lleguen pronto.
- HTML (`/`, `/legal.html`, `/login.html`, `/404.html`): TTL corto (5–15 min) o `no-cache` si cambias contenido con frecuencia.
- Estáticos versionados (`/js/*`, `/style.css`, `/img/*`): TTL largo (7–30 días). Si cambias un archivo, cambia el nombre o invalida la caché.
- `/uploads/*`: `Cache-Control: public, max-age=31536000, immutable` es seguro porque los nombres son aleatorios; al borrar una imagen, invalida esa URL.
- Respeta la cabecera `Vary` y no cachees respuestas con `Authorization`.
- El service worker ya evita cachear `/api/` y `/uploads/`; el CDN debe aplicar la misma regla.

## 6. PostgreSQL y escalado

La versión incluida usa **SQLite** (un archivo, backups con `VACUUM INTO`, ideal para una tienda pequeña o media y para despliegues sencillos). Para pasar a PostgreSQL haría falta:

1. Añadir `Microsoft.EntityFrameworkCore.PostgreSql` y seleccionar el proveedor por configuración.
2. Sustituir las migraciones manuales de `EnsureExtraSchema` (que usan `pragma_table_info`) por migraciones de EF Core.
3. Adaptar backup/restore: en Postgres se usan `pg_dump`/`pg_restore`, no `VACUUM INTO`.
4. Revisar los tipos `TEXT` usados en SQL crudo y las collation de búsquedas.

Mientras no se haga esa migración, no arranques varias instancias de la API contra el mismo archivo SQLite en red; usa una sola instancia con volumen local y backups frecuentes.

## 7. Checklist de producción

- [ ] Definir `STUFFSUS_ADMIN_EMAIL` y `STUFFSUS_ADMIN_PASSWORD` antes del primer arranque (o cambiar la contraseña desde el admin) y no dejar la cuenta demo en producción.
- [ ] Configurar `STUFFSUS_ORIGINS` con el dominio real.
- [ ] Configurar SMTP y `STUFFSUS_PUBLIC_URL`, y probar “Forgot your password?” y un pedido real (el email debe llegar, no solo a `data/outbox`).
- [ ] Publicar solo detrás de HTTPS y con el puerto 5080 cerrado al exterior.
- [ ] Revisar las páginas legales (`/legal.html`) y añadir datos fiscales reales.
- [ ] Configurar backups automáticos y probar la restauración.
- [ ] Revisar las tasas de cambio y el umbral de envío en el admin.
- [ ] Comprobar `/api/health`, `/robots.txt`, `/sitemap.xml`, `/manifest.webmanifest`.
- [ ] Ejecutar `docker compose pull && docker compose up -d --build` para actualizar.
