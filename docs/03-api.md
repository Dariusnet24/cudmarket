# CUDMarket — Referencia de API

**Base URL:** `https://cudmarket.com/api/v1` (o `http://localhost:4000/api/v1` en desarrollo)  
**Formato:** JSON UTF-8. Montos en centavos (`priceCents`, `amountCents`, `totalCents`, etc.).  
**Autenticación:** `Authorization: Bearer <accessToken>`.

Respuesta exitosa:

```json
{ "data": {}, "meta": {} }
```

Respuesta de error:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Datos inválidos",
    "details": [{ "path": "email", "message": "Correo inválido" }],
    "requestId": "uuid"
  }
}
```

Códigos relevantes: `VALIDATION_ERROR` (422), `UNAUTHORIZED` (401), `FORBIDDEN` (403), `NOT_FOUND` (404), `CONFLICT` (409), `INVALID_ORDER_TRANSITION` (409), `RATE_LIMITED` (429), `CSRF_INVALID` (403), `FILE_TOO_LARGE` (413).

---

## 1. Salud y metadatos

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/health` | — | Liveness |
| GET | `/health/ready` | — | Readiness + chequeo DB |
| GET | `/api/v1/public` | — | Info de la plataforma |
| GET | `/api/v1/public/config` | — | Settings públicos (montos mínimos, fee range) |
| GET | `/api/v1/public/sellers/:slug` | — | Tienda pública, productos y reseñas |
| GET | `/api/v1/public/origin-check` | — | Diagnóstico CORS (dev/ops) |
| GET | `/api/v1/rates/current` | — | Tasa BCV vigente (USD→VES) |
| GET | `/api/v1/rates/history?limit=30` | — | Histórico de tasas BCV |

```json
{
  "data": {
    "base": "USD",
    "quote": "VES",
    "market": "bcv",
    "rate": 934.2954,
    "effectiveDate": "2026-12-03",
    "fetchedAt": "2026-12-03T04:00:00.000Z",
    "source": "cotizave",
    "isManual": false,
    "stale": false
  }
}
```

La tasa se consulta en Cotizave (`https://api.cotizave.com/v1/fx/public/rates`, mercado `reference`). Si el proveedor falla, se devuelve la última tasa conocida con `stale=true`. Si no existe ninguna, la API responde `503 EXCHANGE_RATE_UNAVAILABLE`.

---

## 2. Autenticación

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/auth/register` | — | Crea BUYER + wallet. Rate limit 6/h |
| POST | `/auth/login` | — | Login; set-cookie refresh + CSRF. Rate limit 12/15min |
| POST | `/auth/refresh` | cookie + CSRF | Rotación de refresh token |
| POST | `/auth/logout` | cookie + CSRF | Revoca sesión actual |
| GET | `/auth/csrf` | — | Emite cookie/token CSRF |
| GET | `/auth/me` | Bearer | Perfil, wallet, seller/partner, permisos |
| POST | `/auth/change-password` | Bearer | Cambia contraseña y revoca sesiones |
| POST | `/auth/logout-all` | Bearer | Revoca todas las sesiones |

### Registro

```http
POST /api/v1/auth/register
Content-Type: application/json

{
  "email": "maria@example.com",
  "password": "Segura2026!Demo",
  "fullName": "María Pérez",
  "phone": "+58 412 000 0000",
  "acceptTerms": true
}
```

Respuesta incluye `accessToken`, `csrfToken`, `user` y cookies `cud_refresh` (HttpOnly) y `cud_csrf`.

### Refresh

```http
POST /api/v1/auth/refresh
X-CSRF-Token: <csrf>
Cookie: cud_refresh=<...>
```

El refresh rota y detecta reutilización: si un token revocado se reutiliza, se revoca toda la familia.

---

## 3. Usuarios, KYC y agencias

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/users/profile` | Bearer | Perfil completo |
| PATCH | `/users/profile` | Bearer | Datos personales/jurídicos |
| GET | `/users/agencies` | Bearer | Agencias guardadas |
| POST | `/users/agencies` | Bearer | Agrega agencia |
| DELETE | `/users/agencies/:branchId` | Bearer | Quita agencia |
| GET | `/users/bank-accounts` | Bearer | Cuentas enmascaradas |
| POST | `/users/bank-accounts` | Bearer | Agrega cuenta cifrada |
| DELETE | `/users/bank-accounts/:id` | Bearer | Elimina cuenta |
| GET | `/users/kyc` | Bearer | Estado y última postulación |
| POST | `/users/kyc` | Bearer | Envía KYC (archivos ya subidos) |
| POST | `/users/seller-application` | Bearer + KYC | Solicita ser vendedor |
| GET | `/users/notifications` | Bearer | Bandeja paginada |
| POST | `/users/notifications/read` | Bearer | Marca leídas |

KYC body:

```json
{
  "fullName": "María Pérez",
  "documentType": "CEDULA",
  "documentNumber": "V-12345678",
  "rif": "V-12345678-9",
  "address": "Caracas",
  "documentFrontFileId": "uuid",
  "documentBackFileId": "uuid",
  "selfieFileId": "uuid"
}
```

---

## 4. Archivos

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/files` | Bearer | `multipart/form-data`: `file`, `kind` |
| GET | `/files/:id` | Bearer | Archivo privado; permisos por rol/kind |
| GET | `/files/:id/public` | — | Solo imágenes de producto/avatar |

`kind` permitidos: `KYC_DOCUMENT`, `SELFIE`, `PRODUCT_IMAGE`, `PRODUCT_VIDEO`, `DEPOSIT_PROOF`, `APPEAL_EVIDENCE`, `AVATAR`, `INSPECTION_PHOTO`.

- Límite por defecto: 25 MB.
- Validación MIME + firma binaria.
- Producto: JPG/PNG/WEBP. Video: MP4/MOV/WEBM. KYC: imagen o PDF.

---

## 5. Catálogo público y búsqueda IA

| Método | Ruta | Descripción |
|---|---|---|
| GET | `/catalog/home` | Categorías, destacados, recientes, stats |
| GET | `/catalog/categories` | Árbol de categorías |
| GET | `/catalog/branches` | Sucursales activas + transportadoras |
| GET | `/catalog/carriers` | Transportadoras activas |
| GET | `/catalog/products` | Búsqueda/filtros con IA opcional |
| GET | `/catalog/products/:slug` | Detalle + relacionados |

### Filtros de `/catalog/products`

`q`, `ai=true|false`, `category` (slug o nombre), `condition=NEW|USED`, `minPrice`, `maxPrice` (USD), `city`, `state`, `branchId`, `minRating`, `level`, `sort=recent|price_asc|price_desc|rating`, `page`, `pageSize`.

```http
GET /api/v1/catalog/products?q=laptop+usada+hasta+500&ai=true&condition=USED
```

`meta.ai` devuelve explicación, keywords y filtros aplicados. Si DeepSeek falla, hay fallback local.

---

## 6. Productos del vendedor

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/seller/products` | SELLER | Mis productos (`?status=`) |
| GET | `/seller/products/:id` | SELLER | Detalle propio |
| POST | `/seller/products` | SELLER + KYC | Crear y enviar a revisión |
| PATCH | `/seller/products/:id` | SELLER | Editar (vuelve a revisión) |
| POST | `/seller/products/:id/pause` | SELLER | Pausar activo |
| POST | `/seller/products/:id/resume` | SELLER | Reenviar pausado a revisión |
| DELETE | `/seller/products/:id` | SELLER | Archivar sin órdenes |

Crear producto:

```json
{
  "title": "MacBook Air M2 13”",
  "description": "Descripción detallada de al menos 30 caracteres...",
  "categoryId": "uuid",
  "condition": "USED",
  "priceCents": 85000,
  "stock": 1,
  "brand": "Apple",
  "model": "M2",
  "city": "Caracas",
  "state": "Distrito Capital",
  "weightGrams": 1240,
  "imageFileIds": ["uuid"],
  "videoVerificationFileId": "uuid",
  "acceptedRules": true
}
```

Regla: vendedor `NATURAL` debe incluir video. `LEGAL` puede omitirlo. Todo producto nace `PENDING_REVIEW`.

---

## 7. Órdenes

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/orders` | BUYER/SELLER + KYC | Crea orden y retiene escrow |
| GET | `/orders?role=buyer|seller&status=` | Bearer | Lista propias |
| GET | `/orders/:id` | Participante/admin | Detalle |
| GET | `/orders/:id/qr?purpose=...` | Participante | Emite QR de despacho/retiro |
| POST | `/orders/:id/cancel` | Participante | Cancela y reembolsa |
| POST | `/orders/:id/review` | Comprador | Califica orden completada |
| POST | `/orders/:id/review/reply` | Vendedor | Responde reseña |

Crear orden (enviar `Idempotency-Key` ayuda a evitar duplicados):

```http
POST /api/v1/orders
Authorization: Bearer ...
Idempotency-Key: 7e2d...

{
  "productId": "uuid",
  "quantity": 1,
  "deliveryMethod": "PICKUP",
  "pickupBranchId": "uuid",
  "carrierId": "uuid",
  "buyerNotes": "Retiro el sábado",
  "paymentCurrency": "VES"
}
```

`paymentCurrency`: `USD` (default) o `VES`.

- En `VES`, el backend congela la tasa BCV del momento y devuelve `exchangeRate`, `totalVesCents`, `subtotalVesCents`, `shippingVesCents`, `platformFeeVesCents` y `sellerNetVesCents`.
- El comprador debe tener saldo suficiente en `VesWallet`; el escrow se retiene en Bs.
- En `USD`, los campos `*Cents` y el escrow son en dólares.
- `PICKUP`: `shippingCents = 0`.
- `SHIPPING`: requiere `carrierId` activo y asociado a la sucursal.
- La orden se crea y retiene escrow en la misma transacción serializable.
- La tasa de una orden **no se recalcula** aunque Cotizave publique otra tasa después.

QR:

```http
GET /api/v1/orders/:id/qr?purpose=SELLER_DROP_OFF&branchId=uuid
GET /api/v1/orders/:id/qr?purpose=BUYER_PICKUP
```

Respuesta: `image` (data URL PNG), `token` (cadena cifrada), `expiresAt`, `branch`.

---

## 8. Wallet

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/wallet` | Bearer | Saldos USD y VES + últimos movimientos + tasa |
| GET | `/wallet/ledger` | Bearer | Ledger USD paginado (`?type=`) |
| GET | `/wallet/ves-ledger` | Bearer | Ledger VES paginado (`?type=`) |
| GET | `/wallet/deposit-info` | Bearer | Cuentas oficiales, mínimos, bandas, tasa |
| POST | `/wallet/deposit-quote` | Bearer | Fee/neto para un monto (`currency` USD/VES) |
| POST | `/wallet/deposits` | Bearer | Registra depósito manual en la moneda de la cuenta |
| GET | `/wallet/deposits` | Bearer | Historial (incluye `currency`) |
| POST | `/wallet/withdrawals` | BEARER + KYC | Solicita retiro en la moneda de la cuenta destino |
| GET | `/wallet/withdrawals` | Bearer | Historial (incluye `currency`) |
| POST | `/wallet/withdrawals/:id/cancel` | Bearer | Cancela retiro pendiente |

Depósito USD o VES:

```json
{
  "amountCents": 50000000,
  "bankAccountId": "uuid",
  "senderName": "María Pérez",
  "senderBank": "Banesco",
  "senderAccount": "01340000000000000000",
  "bankReference": "REF-123456",
  "proofFileId": "uuid"
}
```

- La moneda se deriva de `PlatformBankAccount.currency`; para VES `amountCents` está en centavos de bolívar.
- El depósito VES congela `exchangeRate` y guarda `usdEquivalentCents`; la aprobación acredita `VesWallet` y el fee se registra en `PlatformLedgerEntry` con `currency=VES`.
- `deposit-quote` acepta `{ "amountCents": 50000000, "currency": "VES" }`.
- Retiros: la moneda se deriva de `UserBankAccount.currency`; solo se usa el `withdrawableCents` de esa wallet. No hay conversión al pagar.

Regla de retiro: `withdrawableCents` proviene solo de ventas completadas o crédito verificado de admin. Los depósitos no son retirables, en ninguna moneda.

---

## 9. Aliado comercial

| Método | Ruta | Rol | Descripción |
|---|---|---|---|
| GET | `/partner/dashboard` | PARTNER | Métricas y recientes |
| GET | `/partner/branches` | PARTNER | Mis sucursales + carriers |
| PATCH | `/partner/branches/:id` | PARTNER | Horario/teléfono/acepta retiro |
| GET | `/partner/carriers` | PARTNER | Catálogo de transportadoras |
| POST | `/partner/branches/:id/carriers` | PARTNER | Asocia carrier |
| DELETE | `/partner/branches/:id/carriers/:carrierId` | PARTNER | Desasocia |
| GET | `/partner/orders` | PARTNER | Órdenes de mis sucursales |
| GET | `/partner/orders/:id` | PARTNER | Detalle operativo |
| POST | `/partner/scan` | PARTNER | Valida QR y pasa a inspección |
| POST | `/partner/inspections` | PARTNER | Registra inspección y despacha |
| POST | `/partner/tracking` | PARTNER | Agrega evento de tracking |
| POST | `/partner/pickup` | PARTNER | Entrega con QR comprador y libera escrow |

Escaneo:

```json
{ "token": "<qr>", "expectedPurpose": "SELLER_DROP_OFF", "branchId": "uuid" }
```

Inspección:

```json
{
  "token": "<qr>",
  "branchId": "uuid",
  "matchesImages": true,
  "hasDamage": false,
  "isNew": true,
  "conditionNotes": "Producto nuevo, sellado, coincide con fotos.",
  "accepted": true,
  "photoFileIds": ["uuid"],
  "carrierId": "uuid",
  "trackingNumber": "MRW-123"
}
```

`accepted=false` requiere `rejectionReason`; la orden pasa a `INSPECTION_REJECTED`.

---

## 10. Apelaciones y foro

### Apelaciones

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| POST | `/appeals` | Bearer | Crea apelación ORDER/REPUTATION |
| GET | `/appeals` | Bearer | Propias/contra mí |
| GET | `/appeals/:id` | Participante | Detalle |
| POST | `/appeals/:id/messages` | Participante | Mensaje |
| POST | `/appeals/:id/withdraw` | Apertura | Retira apelación |

### Foro

| Método | Ruta | Auth | Descripción |
|---|---|---|---|
| GET | `/forum` | opcional | Sugerencias paginadas |
| GET | `/forum/insights/latest` | — | Último análisis IA |
| GET | `/forum/:id` | opcional | Detalle + comentarios |
| POST | `/forum` | Bearer | Crear sugerencia |
| POST | `/forum/:id/vote` | Bearer | Toggle voto |
| POST | `/forum/:id/comments` | Bearer | Comentar |

---

## 11. Administración

Todas las rutas requieren `SUBADMIN` o `MASTER`; los permisos se indican entre corchetes.

### Operación

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/admin/dashboard` | cualquiera (finanzas requiere `finance.view`) |
| GET | `/admin/users` | `user.manage` o `kyc.review` |
| GET | `/admin/users/:id` | `user.manage` o `kyc.review` |
| PATCH | `/admin/users/:id/status` | `user.manage` |
| POST | `/admin/users/:id/credit` | `wallet.adjust` |
| GET | `/admin/kyc` | `kyc.review` |
| POST | `/admin/kyc/:id/review` | `kyc.review` |
| GET | `/admin/sellers` | `seller.manage` |
| POST | `/admin/sellers/:id/review` | `seller.manage` |
| GET | `/admin/products` | `product.moderate` |
| POST | `/admin/products/:id/review` | `product.moderate` |
| GET | `/admin/orders` | `order.view_all` |
| GET | `/admin/orders/:id` | `order.view_all` |
| POST | `/admin/orders/:id/refund` | `appeal.resolve` |
| POST | `/admin/orders/:id/release` | `appeal.resolve` |
| GET | `/admin/appeals` | `appeal.resolve` |
| POST | `/admin/appeals/:id/resolve` | `appeal.resolve` |
| GET | `/admin/deposits` | `deposit.review` o `finance.view` |
| POST | `/admin/deposits/:id/review` | `deposit.review` |
| GET | `/admin/withdrawals` | `withdrawal.review` o `finance.view` |
| POST | `/admin/withdrawals/:id/review` | `withdrawal.review` |

### Configuración (`/admin/config`)

| Método | Ruta | Permiso |
|---|---|---|
| GET | `/settings` | `settings.manage` |
| PATCH | `/settings` | **MASTER** |
| GET | `/fee-tiers` | `settings.manage` o `finance.view` |
| POST/PATCH/DELETE | `/fee-tiers` | **MASTER** |
| GET | `/bank-accounts` | `settings.manage` o `deposit.review` |
| POST/PATCH/DELETE | `/bank-accounts` | **MASTER** |
| GET | `/seller-levels` | admin |
| POST/PATCH | `/seller-levels` | **MASTER** |
| GET | `/permissions` | **MASTER** |
| GET/POST | `/subadmins` | **MASTER** |
| PATCH | `/subadmins/:id/permissions` | **MASTER** |
| DELETE | `/subadmins/:id` | **MASTER** |
| GET | `/partners` | `partner.manage` |
| POST | `/partners` | `partner.manage` |
| PATCH | `/partners/:id` | `partner.manage` |
| POST | `/partners/:id/branches` | `partner.manage` |
| GET/POST/PATCH | `/carriers` | `partner.manage` |
| GET/POST/PATCH | `/categories` | `product.moderate` |
| GET | `/forum` | `forum.moderate` |
| PATCH | `/forum/:id` | `forum.moderate` |
| POST | `/forum/analyze` | `forum.moderate` |
| GET | `/audit-logs` | `audit.view` |
| GET | `/finance/summary` | `finance.view` |
| GET | `/exchange-rate` | `settings.manage` o `finance.view` |
| POST | `/exchange-rate/refresh` | **MASTER** |
| POST | `/exchange-rate/manual` | **MASTER** |

Tasa manual:

```json
{
  "rate": 934.2954,
  "effectiveDate": "2026-12-03",
  "reason": "Corrección verificada contra publicación del BCV"
}
```

La tasa manual se guarda con `isManual=true`, fuente `manual` y auditoría. Solo afecta nuevas operaciones; las órdenes y depósitos ya creados conservan su tasa congelada.

---

## 12. Rate limiting

| Prefijo | Ventana | Máximo |
|---|---|---|
| global | 5 min | 600 |
| auth (login) | 15 min | 20 |
| refresh / csrf | 15 min | 120 |
| register | 60 min | 6 |
| sensitive | 1 min | 30 |
| financial | 10 min | 20 |
| upload | 10 min | 40 |
| scanner | 5 min | 120 |
| ai | 10 min | 25 |

Respuesta 429:

```json
{ "error": { "code": "RATE_LIMITED", "message": "Demasiadas solicitudes..." } }
```

---

## 13. Cabeceras y CORS

- `Authorization`, `Content-Type`, `X-CSRF-Token`, `Idempotency-Key`, `X-Request-Id`.
- Orígenes permitidos: `cudmarket.com`, subdominios, `ALLOWED_ORIGINS`, dominios Railway y `*.up.railway.app`.
- `Access-Control-Allow-Credentials: true`.
- `Cross-Origin-Resource-Policy: cross-origin` para orígenes permitidos.
- Respuestas API con `Cache-Control: no-store`.

---

## 14. Ejemplo de flujo completo

```bash
# 1. Login
curl -c cookies.txt -X POST https://cudmarket.com/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"comprador@example.com","password":"..."}'

# 2. Crear orden
curl -X POST https://cudmarket.com/api/v1/orders \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Idempotency-Key: mi-orden-001' \
  -H 'Content-Type: application/json' \
  -d '{"productId":"...","quantity":1,"deliveryMethod":"PICKUP","pickupBranchId":"..."}'

# 3. Vendedor genera QR de despacho
curl "https://cudmarket.com/api/v1/orders/$ORDER/qr?purpose=SELLER_DROP_OFF&branchId=$BRANCH" \
  -H "Authorization: Bearer $SELLER_TOKEN"

# 4. Aliado escanea e inspecciona
curl -X POST https://cudmarket.com/api/v1/partner/inspections \
  -H "Authorization: Bearer $PARTNER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"token":"...","branchId":"...","matchesImages":true,"hasDamage":false,"isNew":true,"conditionNotes":"...","accepted":true}'

# 5. Comprador retira; aliado confirma
curl -X POST https://cudmarket.com/api/v1/partner/pickup \
  -H "Authorization: Bearer $PARTNER_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"token":"...","branchId":"..."}'
```
