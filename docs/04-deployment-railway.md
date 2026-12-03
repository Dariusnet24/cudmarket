# Despliegue en Railway — CUDMarket

Esta guía deja CUDMarket operativo en **un servicio Docker + PostgreSQL** con dominio `cudmarket.com`.

> El repositorio incluye `Dockerfile` multi-stage y `railway.json`. El contenedor compila React, lo sirve desde la API (mismo origen), ejecuta migraciones y seed idempotente al arrancar.

---

## 0. Requisitos

- Cuenta de Railway con plan que permita volúmenes/dominios personalizados.
- Repositorio GitHub con el proyecto.
- Dominio `cudmarket.com` con acceso a DNS.
- Bucket S3 compatible (Cloudflare R2 recomendado) para KYC/videos/evidencias.
- API key de DeepSeek (opcional; sin ella hay fallback local).

---

## 1. Crear el proyecto y PostgreSQL

### Opción A — Panel web

1. Railway → **New Project** → **Deploy from GitHub repo** → selecciona `cudmarket`.
2. En el proyecto: **Create** → **Database** → **PostgreSQL**.
3. El servicio de Postgres expone `DATABASE_URL` y `DATABASE_PUBLIC_URL`.
4. En el servicio de la app, referencia la variable:
   ```
   DATABASE_URL=${{Postgres.DATABASE_URL}}
   ```
5. Railway detecta `railway.json` y construye con el `Dockerfile`.

### Opción B — CLI

```bash
npm i -g @railway/cli
railway login
railway init
railway add --database postgres
railway up
```

Con **Project Token**:

```bash
export RAILWAY_TOKEN="rlwy_proj_..."   # token válido del proyecto
railway link                           # si el token es de proyecto, selecciona el proyecto
railway up
```

> El token debe ser válido y pertenecer al proyecto. Si `railway whoami` responde `Unauthorized`, genera un token nuevo en **Project Settings → Tokens** o usa `railway login`.

---

## 2. Variables de entorno

Copia desde `.env.production.example` y completa en **Service → Variables**.

### Obligatorias

| Variable | Descripción |
|---|---|
| `DATABASE_URL` | Referencia al PostgreSQL de Railway |
| `JWT_ACCESS_SECRET` | ≥ 32 caracteres aleatorios |
| `JWT_REFRESH_SECRET` | ≥ 32 caracteres aleatorios, distinto |
| `QR_ENCRYPTION_KEY` | 32 bytes en base64 (AES-256) |
| `QR_HMAC_SECRET` | ≥ 32 caracteres aleatorios |
| `PII_ENCRYPTION_KEY` | 32 bytes en base64 |
| `SEED_MASTER_EMAIL` | Correo del Master |
| `SEED_MASTER_PASSWORD` | Contraseña fuerte; solo se usa si el Master no existe |
| `APP_URL` | `https://cudmarket.com` |
| `API_URL` | `https://cudmarket.com` |
| `PUBLIC_WEB_URL` | `https://cudmarket.com` |
| `NODE_ENV` | `production` |
| `COOKIE_SECURE` | `true` (Railway ya es HTTPS) |

Genera los secretos:

```bash
node scripts/generate-secrets.mjs
```

Copia el bloque a Railway. **No subas `.env` al repositorio.**

### Tasa BCV

La integración usa el endpoint público de Cotizave y no necesita API key para la tasa oficial. Al arrancar, el job de mantenimiento consulta la tasa y la guarda; luego se actualiza cada 6 horas (o cuando la última lectura supera 12 horas). En **Configuración → Tasa BCV**, el Master puede forzar una consulta o fijar una tasa manual auditada.

No configures `EXCHANGE_RATE_FALLBACK` en producción: si Cotizave falla, la plataforma usa la última tasa persistida y la marca como `stale`. Solo si no existe ninguna tasa previa, el checkout en Bs responde `503` y debe corregirse manualmente desde el panel.

### Recomendadas

| Variable | Valor |
|---|---|
| `ALLOWED_ORIGINS` | `https://cudmarket.com,https://www.cudmarket.com` |
| `TRUST_PROXY` | `1` |
| `DEEPSEEK_API_KEY` | tu key |
| `DEEPSEEK_MODEL` | `deepseek-chat` |
| `COTIZAVE_API_URL` | `https://api.cotizave.com/v1/fx/public/rates` |
| `COTIZAVE_API_KEY` | opcional; el endpoint público de BCV no la requiere |
| `EXCHANGE_RATE_CACHE_MINUTES` | `10` |
| `STORAGE_DRIVER` | `s3` |
| `S3_ENDPOINT` | endpoint R2 (`https://<account>.r2.cloudflarestorage.com`) |
| `S3_REGION` | `auto` |
| `S3_BUCKET` | nombre del bucket |
| `S3_ACCESS_KEY_ID` | access key |
| `S3_SECRET_ACCESS_KEY` | secret key |
| `S3_PUBLIC_URL` | opcional; si el bucket es privado, no lo uses |
| `LOG_LEVEL` | `info` |
| `RAILWAY_PUBLIC_DOMAIN` | Railway la inyecta automáticamente |

### Operación

| Variable | Default |
|---|---|
| `MIN_DEPOSIT_CENTS` | `500` ($5) |
| `MIN_WITHDRAWAL_CENTS` | `1000` ($10) |
| `DEPOSIT_FEE_MIN_BPS` | `15` |
| `DEPOSIT_FEE_MAX_BPS` | `30` |
| `DEFAULT_SELLER_COMMISSION_BPS` | `800` |
| `ESCROW_QR_TTL_HOURS` | `168` |
| `MAX_UPLOAD_MB` | `25` |

> `SEED_MASTER_PASSWORD` solo crea el usuario si no existe. Cámbialo después desde la UI si es necesario; el seed no sobrescribe contraseñas existentes.

---

## 3. Almacenamiento de archivos

### Producción: S3 / Cloudflare R2 (recomendado)

1. Crea un bucket privado.
2. Genera credenciales S3.
3. Configura `STORAGE_DRIVER=s3` y las variables `S3_*`.
4. No marques el bucket como público: las imágenes de producto se sirven por `/api/v1/files/:id/public`; KYC, videos y evidencias se sirven por endpoints autenticados.

Los archivos se guardan con key `kind/año/mes/uuid.ext` y cifrado del lado del servidor (`AES256`) cuando el proveedor lo soporta.

### Alternativa: volumen de Railway

1. Crea un volumen y móntalo en `/app/uploads`.
2. `STORAGE_DRIVER=local`, `UPLOAD_DIR=/app/uploads`.
3. Verifica que el usuario `node` pueda escribir (en algunos montajes el volumen es root). Si hay `EACCES`, usa S3 o ajusta permisos del volumen.

**Advertencia:** el filesystem sin volumen es efímero y perderá documentos en cada deploy.

---

## 4. Dominio y HTTPS

1. Servicio → **Settings → Networking → Custom Domain**.
2. Añade `cudmarket.com` y `www.cudmarket.com`.
3. En tu DNS:
   - `CNAME @ → <target>.up.railway.app` (o `ALIAS`/`A` según tu proveedor).
   - `CNAME www → <target>.up.railway.app`.
4. Railway emite TLS automáticamente.
5. Actualiza:
   ```
   APP_URL=https://cudmarket.com
   API_URL=https://cudmarket.com
   PUBLIC_WEB_URL=https://cudmarket.com
   ALLOWED_ORIGINS=https://cudmarket.com,https://www.cudmarket.com
   ```
6. Redeploy.

### CORS/CORP automático

La API permite dinámicamente:
- `https://cudmarket.com` y cualquier subdominio `*.cudmarket.com`.
- Los valores de `ALLOWED_ORIGINS`.
- `https://<RAILWAY_PUBLIC_DOMAIN>`.
- Variables `*_URL`, `*_DOMAIN` de Railway.
- `https://*.up.railway.app` (se puede desactivar con `ALLOW_RAILWAY_DYNAMIC_ORIGINS=false`).

No necesitas agregar cada preview de Railway manualmente.

---

## 5. Build, migraciones y seed

El `Dockerfile`:

1. Instala dependencias.
2. Genera Prisma Client.
3. Compila web y API.
4. Copia `apps/web/dist` a `apps/api/public`.
5. Poda dependencias de desarrollo.

El comando de arranque de `railway.json`:

```bash
npx --no-install prisma migrate deploy --schema apps/api/prisma/schema.prisma \
  && npx --no-install tsx apps/api/prisma/seed.ts \
  && node apps/api/dist/server.js
```

Healthcheck: `/health/ready` (valida DB). Railway espera hasta 300 s.

### Primer deploy

1. Configura todas las variables **antes** del primer deploy.
2. Verifica que `SEED_MASTER_PASSWORD` exista; si no, el seed falla y el contenedor reinicia.
3. Deploy.
4. Revisa logs: migración, seed, `CUDMarket API iniciada`.
5. Abre `https://cudmarket.com/health/ready`.
6. Inicia sesión con el Master.
7. Configura:
   - Cuentas bancarias oficiales.
   - Bandas de fee.
   - Niveles de comisión.
   - Aliados + sucursales.
   - Transportadoras.

---

## 6. Configuración inicial del negocio

1. **Master** inicia sesión.
2. **Configuración → Bancos:** agrega cuentas oficiales (solo Master).
3. **Configuración → Fees:** revisa bandas 0.15%–0.30%.
4. **Configuración → Niveles:** ajusta comisiones.
5. **Aliados:** crea el primer aliado y su sucursal; entrega credenciales temporales.
6. **Transportadoras:** crea/asocia carriers a sucursales.
7. **Sub-admins:** crea con permisos mínimos necesarios.
8. **DeepSeek:** configura key y prueba el buscador/foro.
9. **KYC:** prueba con una cuenta real y aprueba manualmente.
10. **Wallet:** prueba depósito, compra, inspección, retiro y auditoría.

---

## 7. DeepSeek

```env
DEEPSEEK_API_KEY=sk-...
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
```

- El backend usa `POST /chat/completions` con `response_format: json_object`.
- Timeout 20 s.
- Si falla, la búsqueda usa fallback local; el foro usa clustering local.
- Nunca expongas la key al frontend.

Prueba:

```bash
curl -X POST https://cudmarket.com/api/v1/admin/config/forum/analyze \
  -H "Authorization: Bearer $MASTER_TOKEN"
```

---

## 8. Verificación post-deploy

```bash
curl -fsS https://cudmarket.com/health/ready
curl -fsS https://cudmarket.com/api/v1/public/config
curl -I https://cudmarket.com
```

Debe observarse:
- `200` en health.
- `content-security-policy`.
- `cross-origin-resource-policy`.
- `strict-transport-security`.
- HTML de la SPA con assets.

Checklist de humo:
- [ ] Registro de comprador.
- [ ] KYC + aprobación admin.
- [ ] Solicitud de vendedor + aprobación.
- [ ] Producto con imagen/video + moderación.
- [ ] Crédito/depósito y compra con escrow.
- [ ] QR vendedor, inspección, QR comprador, liberación.
- [ ] Retiro manual pagado.
- [ ] Apelación y resolución.
- [ ] Foro + análisis IA.
- [ ] Logs de auditoría presentes.

---

## 9. Operación

### Logs

Railway → Deployments → Logs. Los logs incluyen `requestId`; nunca contienen tokens ni contraseñas (redacción Pino).

### Backups

- Activa backups de PostgreSQL con retención ≥ 7 días.
- Respalda el bucket S3 con versioning.
- Prueba una restauración trimestral.

### Rotación de secretos

| Secreto | Efecto |
|---|---|
| `JWT_ACCESS_SECRET` | Cierra sesiones de acceso (15 min) |
| `JWT_REFRESH_SECRET` | Cierra todas las sesiones |
| `QR_ENCRYPTION_KEY` / `QR_HMAC_SECRET` | Invalida QR pendientes; los usuarios deben regenerarlos |
| `PII_ENCRYPTION_KEY` | **No rotar sin migración**: los datos cifrados dejan de descifrarse |

### Escalado

- El rate limiting es distribuido (PostgreSQL).
- El escrow usa transacciones serializables.
- Si usas más de una réplica:
  - Migra a S3 (no filesystem local).
  - Mantén una sola ejecución de migración/seed o usa un paso de release separado.
  - Considera un pooler de PostgreSQL si aumentas conexiones.

---

## 10. Troubleshooting

| Síntoma | Causa / solución |
|---|---|
| Contenedor reinicia tras deploy | Seed sin `SEED_MASTER_PASSWORD` y sin Master existente; revisa logs |
| `P1001` / DB down | `DATABASE_URL` no referencia Postgres o credenciales incorrectas |
| `CORS_FORBIDDEN` | Agrega el origen a `ALLOWED_ORIGINS` o usa dominio Railway/cudmarket |
| Cookie no persiste | `COOKIE_SECURE=true` requiere HTTPS; en local usa `false` |
| QR “demasiado grande” | No debería ocurrir: payload comprimido; revisa personalizaciones |
| Archivos 404 tras deploy | Filesystem efímero: configura S3 o volumen |
| `EACCES` en uploads | Volumen root: usa S3 o ajusta permisos |
| IA no responde | Revisa `DEEPSEEK_API_KEY`; el fallback local sigue operativo |
| Firma QR inválida | Claves rotadas; el usuario debe regenerar el QR |
| 429 en login | Rate limit 20/15 min; espera o limpia `RateLimitBucket` en dev |

### Limpiar rate limits (solo dev)

```sql
DELETE FROM "RateLimitBucket";
```

---

## 11. Checklist de Go-Live

Consulta [`05-security-checklist.md`](./05-security-checklist.md). Como mínimo:

- [ ] Secretos fuertes y fuera de Git.
- [ ] `COOKIE_SECURE=true`.
- [ ] S3/R2 configurado.
- [ ] Backups de DB activos.
- [ ] Cuentas bancarias verificadas.
- [ ] Fees revisados con finanzas.
- [ ] KYC y video probados.
- [ ] Flujo de retiro firmado por operaciones.
- [ ] Sub-admins con permisos mínimos.
- [ ] Alertas/logs monitoreados.
- [ ] Términos y privacidad revisados por legal.
- [ ] Prueba E2E completa en producción con montos pequeños.
