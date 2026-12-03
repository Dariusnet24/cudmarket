# CUDMarket

**Marketplace híbrido con custodia de fondos (escrow), inspección física en sucursal y entrega mediante QR cifrado.**

`cudmarket.com` · Compra y vende con la tranquilidad de que el dinero y el producto están protegidos hasta la entrega.

---

## Vista previa

| Home | Marketplace |
|---|---|
| ![Home CUDMarket](./docs/screenshots/01-home.png) | ![Marketplace CUDMarket](./docs/screenshots/03-marketplace.png) |

| Detalle de producto | Panel Master |
|---|---|
| ![Detalle de producto](./docs/screenshots/04-product-detail.png) | ![Panel Master](./docs/screenshots/02-admin-dashboard.png) |

| Escáner del aliado | Mobile |
|---|---|
| ![Escáner QR](./docs/screenshots/13-partner-scanner.png) | ![CUDMarket mobile](./docs/screenshots/09-mobile-home.png) |

---

## ¿Qué incluye?

- **Marketplace** de artículos nuevos y usados con buscador IA, filtros avanzados, categorías, tiendas y reseñas.
- **Escrow real:** el comprador paga, el dinero queda retenido y solo se libera cuando retira con su QR.
- **Doble QR cifrado:** QR de despacho del vendedor (datos de envío cifrados) y QR único de retiro del comprador. AES-256-GCM + HMAC-SHA256, expiración y un solo uso.
- **Aliado comercial:** escáner con cámara, formulario de inspección física, certificación nuevo/usado, daños, coincidencia con imágenes, tracking y transporte.
- **Wallet multimoneda USD/VES:** saldos separados en dólares y bolívares, con equivalencia BCV del día y tasa congelada por orden o depósito.
- **Tasa BCV automática:** integración con Cotizave (`/v1/fx/public/rates`), histórico auditable, actualización periódica y override manual del Master.
- **Wallet con ledger inmutable:** saldo disponible, en custodia, pendiente y retirable para USD y VES.
- **Depósitos y retiros manuales:** validación administrativa, fee escalonado 0.15%–0.30%, cuentas oficiales configurables.
- **KYC avanzado:** cédula/RIF, documentos, selfie, cifrado de PII y revisión administrativa.
- **Video obligatorio para persona natural:** producto físico + fecha + nombre CUDMarket.
- **Niveles de vendedor:** Bronce → Diamante con comisiones decrecientes.
- **Apelaciones:** por pedido o reputación, con evidencias y resolución auditada.
- **Foro con IA:** sugerencias, votos, clustering y priorización con DeepSeek.
- **RBAC granular:** Master, sub-administradores con permisos explícitos, aliados, vendedores y compradores.
- **Seguridad:** Argon2id, JWT + refresh rotativo, CSRF, CORS/CORP dinámicos, Helmet/CSP, rate limiting distribuido, validación Zod, archivos validados, auditoría total.
- **Listo para Railway:** Docker multi-stage, migraciones, seed idempotente, healthchecks, variables de entorno.

---

## Stack

| Capa | Tecnología |
|---|---|
| Frontend | React 19 + TypeScript + Vite + React Router + CSS design system |
| Backend | Node 22 + Express 5 + TypeScript + Zod |
| Base de datos | PostgreSQL + Prisma 6.19 |
| Seguridad | Argon2id, JWT, AES-256-GCM, HMAC-SHA256, Helmet, CORS/CORP, rate limit |
| IA | DeepSeek API con fallback local |
| Storage | Local (dev) / S3 compatible (Cloudflare R2) |
| Deploy | Docker + Railway |
| Tests | Vitest |

---

## Estructura

```
apps/
├── api/          API REST, Prisma, wallet/escrow, QR, seguridad, IA
└── web/          SPA React con marketplace y paneles por rol
docs/             arquitectura, base de datos, API, deploy, seguridad
Dockerfile        imagen de producción (API + SPA same-origin)
railway.json      configuración de despliegue
docker-compose.yml
```

Documentación detallada:

- [Arquitectura y flujos](./docs/01-architecture.md)
- [Esquema de base de datos](./docs/02-database.md)
- [Referencia de API](./docs/03-api.md)
- [Despliegue en Railway](./docs/04-deployment-railway.md)
- [Checklist de seguridad y Go-Live](./docs/05-security-checklist.md)

---

## Inicio rápido (local)

### Requisitos

- Node.js 22+
- PostgreSQL 16+ (local o Docker)
- npm 10/11

### 1. Instalar

```bash
npm install
cp .env.example .env
```

Completa `.env`. Genera secretos:

```bash
node scripts/generate-secrets.mjs
```

### 2. Base de datos

Con Docker:

```bash
docker compose up -d db
```

O usa un PostgreSQL existente y ajusta `DATABASE_URL`.

### 3. Migrar y sembrar

```bash
npm run prisma:generate
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
SEED_MASTER_EMAIL=admin@cudmarket.com \
SEED_MASTER_PASSWORD='TuPasswordSegura2026!' \
npm run db:seed
```

### 4. Desarrollo

Terminal 1 (API en `:4000`):

```bash
npm run dev
```

Terminal 2 (SPA en `:5173`, proxy a la API):

```bash
npm run dev:web
```

Abre `http://localhost:5173`.

### 5. Producción local

```bash
npm run build
mkdir -p apps/api/public
cp -R apps/web/dist/. apps/api/public/
NODE_ENV=production npm start
```

Abre `http://localhost:4000`.

---

## Variables de entorno

Todas las variables están documentadas en [`.env.example`](./.env.example) y [`.env.production.example`](./.env.production.example).

Mínimas:

```env
DATABASE_URL=postgresql://...
JWT_ACCESS_SECRET=...
JWT_REFRESH_SECRET=...
QR_ENCRYPTION_KEY=...   # 32 bytes base64
QR_HMAC_SECRET=...
PII_ENCRYPTION_KEY=...  # 32 bytes base64
SEED_MASTER_EMAIL=admin@cudmarket.com
SEED_MASTER_PASSWORD=...
```

Opcionales relevantes: `DEEPSEEK_API_KEY`, `S3_*`, `ALLOWED_ORIGINS`, `SMTP_URL`, `MIN_DEPOSIT_CENTS`, `DEPOSIT_FEE_MIN_BPS`, `DEPOSIT_FEE_MAX_BPS`.

**Nunca subas `.env` al repositorio.** `.gitignore` lo excluye.

---

## Cuentas y roles

| Rol | Acceso |
|---|---|
| Cliente (`BUYER`) | Compras, wallet, agencias, KYC, apelaciones, foro |
| Vendedor (`SELLER`) | Productos, video, ventas, wallet/retiros, niveles |
| Aliado (`PARTNER`) | Escáner QR, inspección, tracking, sucursales |
| Sub-admin (`SUBADMIN`) | Solo módulos asignados por el Master |
| Master (`MASTER`) | Control total; único que cambia configuración crítica |

El Master inicial se crea con `SEED_MASTER_EMAIL` + `SEED_MASTER_PASSWORD`.

Para crear un aliado: **Admin → Aliados → Nuevo aliado**. La contraseña temporal se muestra una sola vez.

---

## Flujo de negocio en 5 pasos

1. El comprador paga: el total se retiene en su wallet escrow.
2. El vendedor genera su **QR de despacho** y lleva el producto a una sucursal aliada.
3. El aliado escanea el QR, inspecciona y certifica el estado.
4. El comprador retira con su **QR único**; el aliado lo escanea.
5. El escrow se libera: neto al vendedor, comisión a la plataforma, todo registrado en el ledger.

Estados: `ESCROW_HELD → AWAITING_DROPOFF → IN_INSPECTION → READY_FOR_PICKUP/IN_TRANSIT → COMPLETED`, con `DISPUTED`, `REFUNDED`, `INSPECTION_REJECTED` como ramas controladas.

---

## Reglas de dinero

- **Doble moneda:** los precios se publican en USD; la tienda muestra el equivalente en Bs a la tasa BCV vigente. El comprador puede pagar con saldo USD o saldo VES.
- **Tasa congelada:** al crear una orden en Bs se guarda `exchangeRate` y el total en `totalVesCents`. Si la tasa cambia después, la orden conserva su equivalencia. Los depósitos en Bs también congelan la tasa al registrarse.
- **Sin riesgo FX para la plataforma:** los saldos VES son bolívares reales y los saldos USD son dólares reales. La comisión y el neto del vendedor se liquidan en la misma moneda del pago; no hay reconversión oculta.
- **Depósitos:** solo a cuentas oficiales; aprobación manual; fee escalonado 0.15%–0.30% calculado por equivalente USD y cobrado en la moneda del depósito.
- **Retiros:** únicamente desde ventas completadas o crédito verificado por un administrador, en la moneda de la cuenta destino.
- **Compras:** descuentan saldo disponible; el escrow queda bloqueado en la moneda elegida.
- **Ventas:** el neto se acredita como retirable al completar la entrega, en USD o VES según la orden.
- **Ledger:** cada movimiento tiene `idempotencyKey` único y snapshot de saldos; los asientos VES viven en `VesLedgerEntry`.
- **Niveles:** cuanto mayor el volumen/reputación, menor la comisión (8% → 2.5%).

---

## IA

Configura:

```env
DEEPSEEK_API_KEY=...
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-chat
```

- **Buscador:** interpreta errores, sinónimos y frases naturales; devuelve filtros estructurados validados.
- **Foro:** agrupa sugerencias, prioriza 1–5 y guarda el análisis.
- **Fallback:** si la API falla o no hay key, se usa normalización local + sinónimos y clustering local. La plataforma sigue operativa.

---

## Seguridad

- Contraseñas **Argon2id**.
- Access token 15 min + refresh rotativo con detección de reutilización.
- Cookies HttpOnly/Secure, CSRF double-submit, validación de Origin.
- **CORS** dinámico para `cudmarket.com`, subdominios, Railway y `*.up.railway.app`.
- **CORP** dinámico (`cross-origin` para orígenes permitidos).
- Helmet + CSP, `frame-ancestors 'none'`.
- Rate limiting respaldado en PostgreSQL.
- Archivos con validación MIME/firma; acceso privado por rol.
- Auditoría de acciones financieras y administrativas.
- PII y cuentas bancarias cifradas con AES-256-GCM.

Checklist completo: [`docs/05-security-checklist.md`](./docs/05-security-checklist.md).

---

## Tests

```bash
npm test
npm run lint
```

Cobertura actual de tests unitarios:

- Cálculo de fees de depósito (0.15%–0.30%, redondeo, validaciones).
- Cálculo de comisiones y neto del vendedor.
- Cifrado/descifrado de QR y PII, detección de manipulación y expiración.
- Máquina de estados de órdenes y cancelaciones.
- Fallback de búsqueda IA local.

Verificación E2E local realizada: registro → KYC → aprobación → vendedor → producto con video → compra → QR vendedor → inspección → QR comprador → liberación → retiro → reseña → auditoría. Ver resultados en el checklist.

---

## Deploy en Railway

1. Sube el repositorio a GitHub.
2. Railway → New Project → Deploy from GitHub.
3. Agrega PostgreSQL.
4. Configura variables (`DATABASE_URL` referenciando Postgres, secretos, `SEED_MASTER_*`, S3, DeepSeek).
5. Railway usa `Dockerfile` + `railway.json`.
6. Añade `cudmarket.com` y `www.cudmarket.com`.
7. Verifica `/health/ready`.
8. Inicia sesión como Master y configura bancos, fees, niveles, aliados y transportadoras.

Guía paso a paso: [`docs/04-deployment-railway.md`](./docs/04-deployment-railway.md).

---

## Scripts útiles

```bash
npm run dev            # API en modo watch
npm run dev:web        # SPA Vite
npm run build          # build web + api
npm run start          # API de producción
npm test               # tests
npm run lint           # typecheck API + web
npm run db:seed        # seed idempotente
npm run prisma:migrate # migraciones en desarrollo
```

---

## Estado del proyecto

- Backend, frontend, base de datos, migración, seed y configuración de Railway: **completos**.
- Flujo E2E de escrow/QR/inspección/retiro: **probado**.
- Build de producción y typecheck: **pasando**.
- **Despliegue activo en Railway:** https://cudmarket-production.up.railway.app
- Dominio `cudmarket.com`: registros CNAME creados en Railway, pendiente de actualización DNS por el propietario.
- Detalle del despliegue: [`docs/06-produccion.md`](./docs/06-produccion.md).

---

## Licencia

Software propietario de CUDMarket. Todos los derechos reservados.
