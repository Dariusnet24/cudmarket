# CUDMarket — Esquema de Base de Datos

Motor: **PostgreSQL 16+**  
ORM: **Prisma 6.19**  
Migración inicial: `apps/api/prisma/migrations/20261203000000_init/migration.sql`  
Archivo fuente: `apps/api/prisma/schema.prisma`

Todos los montos se almacenan como **enteros en centavos de USD**. Las tablas financieras son append-only desde la aplicación.

---

## 1. Diagrama entidad-relación (resumen)

```mermaid
erDiagram
    User ||--o{ RefreshSession : sessions
    User ||--o{ KycVerification : kyc
    User ||--o| SellerProfile : seller
    User ||--o| PartnerProfile : partner
    User ||--o{ SubAdminPermission : permissions
    User ||--o| Wallet : wallet
    User ||--o{ UserAgency : agencies
    User ||--o{ UserBankAccount : bank_accounts
    User ||--o{ Product : products
    User ||--o{ Order : buys
    User ||--o{ Order : sells
    User ||--o{ DepositRequest : deposits
    User ||--o{ WithdrawalRequest : withdrawals
    User ||--o{ Appeal : appeals
    User ||--o{ ForumSuggestion : suggestions
    User ||--o{ Notification : notifications
    User ||--o{ AuditLog : audits

    SellerProfile ||--o{ Product : catalog
    SellerProfile }o--|| SellerLevel : level
    Category ||--o{ Product : category
    Product ||--o{ ProductImage : images
    Product ||--o{ Order : orders

    PartnerProfile ||--o{ PartnerBranch : branches
    PartnerBranch ||--o{ UserAgency : agencies
    PartnerBranch ||--o{ BranchCarrier : carriers
    Carrier ||--o{ BranchCarrier : branches
    PartnerBranch ||--o{ Order : pickup
    PartnerBranch ||--o{ Order : dropoff

    Order ||--o| Inspection : inspection
    Order ||--o| Shipment : shipment
    Order ||--o{ TrackingEvent : tracking
    Order ||--o{ QrToken : qr
    Order ||--o| Review : review
    Order ||--o| Appeal : appeal
    Order ||--o{ OrderStatusHistory : history

    Wallet ||--o{ LedgerEntry : ledger

    DepositRequest }o--|| PlatformBankAccount : destination
    DepositFeeTier ||--o{ DepositRequest : fee_snapshot

    Appeal ||--o{ AppealEvidence : evidence
    Appeal ||--o{ AppealMessage : messages
    ForumSuggestion ||--o{ ForumVote : votes
    ForumSuggestion ||--o{ ForumComment : comments
```

---

## 2. Enumeraciones

| Enum | Valores |
|---|---|
| `Role` | BUYER, SELLER, PARTNER, SUBADMIN, MASTER |
| `UserStatus` | ACTIVE, PENDING_VERIFICATION, SUSPENDED, BANNED |
| `KycStatus` | NOT_SUBMITTED, PENDING, APPROVED, REJECTED |
| `SellerType` | NATURAL, LEGAL |
| `SellerStatus` | PENDING, ACTIVE, SUSPENDED |
| `ProductCondition` | NEW, USED |
| `ProductStatus` | DRAFT, PENDING_REVIEW, ACTIVE, PAUSED, REJECTED, SOLD, ARCHIVED |
| `OrderStatus` | PENDING_PAYMENT, ESCROW_HELD, AWAITING_DROPOFF, IN_INSPECTION, INSPECTION_REJECTED, IN_TRANSIT, READY_FOR_PICKUP, COMPLETED, DISPUTED, CANCELLED, REFUNDED |
| `EscrowStatus` | NONE, HELD, RELEASED, REFUNDED |
| `DeliveryMethod` | PICKUP, SHIPPING |
| `DepositStatus` / `WithdrawalStatus` | PENDING, APPROVED/PAID, REJECTED, CANCELLED |
| `LedgerType` | DEPOSIT_CREDIT, DEPOSIT_FEE, ESCROW_HOLD, ESCROW_RELEASE, ESCROW_REFUND, SALE_EARNING, PLATFORM_COMMISSION, WITHDRAWAL_DEBIT, WITHDRAWAL_FEE, ADJUSTMENT_CREDIT, ADJUSTMENT_DEBIT, CHARGEBACK |
| `LedgerDirection` | CREDIT, DEBIT |
| `QrPurpose` | SELLER_DROP_OFF, BUYER_PICKUP |
| `AppealType` / `AppealStatus` | ORDER/REPUTATION; OPEN, UNDER_REVIEW, RESOLVED_BUYER, RESOLVED_SELLER, REJECTED, WITHDRAWN |
| `ForumStatus` | OPEN, PLANNED, IN_PROGRESS, COMPLETED, REJECTED |
| `FileKind` | KYC_DOCUMENT, SELFIE, PRODUCT_IMAGE, PRODUCT_VIDEO, DEPOSIT_PROOF, APPEAL_EVIDENCE, AVATAR, INSPECTION_PHOTO |
| `ShippingStatus` | CREATED, PICKED_UP, IN_TRANSIT, OUT_FOR_DELIVERY, DELIVERED, FAILED |

---

## 3. Tablas por dominio

### 3.1 Identidad y sesiones

#### `User`
- PK `id` UUID.
- `email` único (normalizado a minúsculas en la aplicación).
- `passwordHash` Argon2id.
- `role`, `status`, `kycStatus`, `isLegalEntity`, `companyName`, `rif`.
- `failedLoginCount`, `lockedUntil` para bloqueo tras 5 intentos.
- Relaciones 1:1 con `Wallet`, `SellerProfile`, `PartnerProfile`; 1:N con sesiones, KYC, órdenes, etc.
- Índices: `(role,status)`, `kycStatus`, `createdAt`.

#### `RefreshSession`
- `id` = sid del JWT de refresh; `tokenHash` SHA-256 único.
- `familyId` para detección de reutilización; `revokedAt`; `replacedByToken`.
- `expiresAt`, IP y user-agent.
- Índices: `(userId, expiresAt)`, `familyId`.

#### `SubAdminPermission`
- `(userId, permission)` único. `permission` es un string del catálogo RBAC.
- Índice por `permission`.

#### `KycVerification`
- `documentNumberEncrypted` (AES-256-GCM), `documentNumberLast4`.
- `rifEncrypted`, URLs de documentos, `selfieUrl`.
- `status`, `reviewedById`, `reviewNotes`, `submittedAt`, `reviewedAt`.
- Índices: `(userId,status)`, `(status,submittedAt)`.

### 3.2 Aliados y logística

#### `PartnerProfile`
- 1:1 con `User`; `businessName`, `rif`, `status`.
- Un aliado puede tener N `PartnerBranch`.

#### `PartnerBranch`
- `code` único; dirección, ciudad, estado, país, coordenadas, horario.
- `acceptsPickup`, `acceptsDropoff`, `isActive`.
- Índices: `(city,state,isActive)`, `partnerId`.

#### `Carrier`
- `name` y `code` únicos, `baseFeeCents`, teléfono, URL de tracking.
- Seed: MRW, Zoom, DHL Express, Delivery Aliado.

#### `BranchCarrier`
- `(branchId, carrierId)` único; define qué transportadoras opera cada sucursal.
- Un pedido de envío exige que el carrier esté asociado a la sucursal de retiro (checkout) y a la de despacho (inspección).

#### `UserAgency`
- `(userId, branchId)` único; agencias guardadas por el comprador.
- `isDefault`; solo una principal por usuario (la app desmarca las demás).

### 3.3 Catálogo

#### `SellerProfile`
- 1:1 con `User`; `storeName`, `slug` único, `sellerType`, `status`.
- `levelId`, `ratingAvg`, `ratingCount`, `completedOrders`, `salesVolumeCents`, `totalRevenueCents`.
- `reviewNotes` para rechazos.
- Índices: `(status, ratingAvg)`, `levelId`.

#### `SellerLevel`
- Nombre único, insignia, color, umbrales (`minVolumeCents`, `minRating`, `minCompletedOrders`) y `commissionBps`.
- Editable solo por Master. Los niveles se evalúan de mayor a menor `sortOrder`.

#### `Category`
- Jerarquía autorreferenciada (`parentId`), slug único, icono, activo.
- Índices: `(parentId,isActive)`.

#### `Product`
- `sellerId`, `categoryId`, `title`, `slug` único, `description`, `condition`, `priceCents`, `stock`.
- `status` inicia en `PENDING_REVIEW`.
- `videoUrl` privado y `videoVerified`; obligatorio para vendedor persona natural.
- `rejectionReason`, `publishedAt`, `viewCount`.
- Índices: `(status,publishedAt)`, `(categoryId,status)`, `(sellerId,status)`, `priceCents`, `condition`, `title`.

#### `ProductImage`
- `productId`, `url`, `alt`, `sortOrder`; borrado en cascada.

### 3.4 Órdenes, inspección y envío

#### `Order`
- `orderNumber` único (`CUD-YYMMDD-XXXXXX`).
- `clientRequestId` único opcional (idempotencia HTTP).
- `buyerId`, `sellerId`, `productId`.
- Snapshot comercial: `unitPriceCents`, `subtotalCents`, `shippingCents`, `platformFeeCents`, `sellerNetCents`, `totalCents`, `commissionBps`, `productTitle`, `productImageUrl`.
- `status`, `escrowStatus`, `deliveryMethod`, `carrierId`, `dropoffBranchId`, `pickupBranchId`.
- `escrowHeldAt`, `inspectionAt`, `shippedAt`, `readyAt`, `completedAt`, `refundedAt`, `cancelReason`, `refundReason`.
- `buyerWithdrawableSpentCents`: parte retirable consumida por la compra; se restaura en reembolsos y cancelaciones.
- Índices: `(buyerId,createdAt)`, `(sellerId,createdAt)`, `(status,createdAt)`, `escrowStatus`, `productId`, `pickupBranchId`.

#### `OrderStatusHistory`
- Append-only; `fromStatus`, `toStatus`, `note`, `actorId`, `createdAt`.
- Índice `(orderId,createdAt)`.

#### `Inventory` (lógica, no tabla)
- La creación de orden decrementa stock con `UPDATE ... WHERE stock >= qty` y marca `SOLD` al llegar a cero.
- Cancelación/reembolso restaura stock con `restoreProductStock`, reactivando `SOLD → ACTIVE`.

#### `Inspection`
- 1:1 con `Order` (`orderId` único), `partnerId`, `branchId`.
- Certifica `matchesImages`, `hasDamage`, `isNew`, `conditionNotes`, `photos` (JSON), `accepted`, `rejectionReason`.
- Índice `(branchId,createdAt)`.

#### `Shipment`
- 1:1 con `Order`, `carrierId`, `trackingNumber`, `status`, fechas.
- Eventos en `TrackingEvent`.

#### `TrackingEvent`
- `orderId`, `shipmentId?`, `status`, `description`, `location`, `actorId`, `occurredAt`.
- Índice `(orderId,occurredAt)`.

#### `QrToken`
- `jti` UUID único, `orderId`, `purpose`, `issuedToUserId`, `expiresAt`.
- `usedAt`, `usedByUserId`, `revokedAt`.
- Índices `(orderId,purpose)`, `expiresAt`.
- El token crudo **nunca** se almacena; solo el `jti` y metadatos.

### 3.5 Wallet y contabilidad

#### `Wallet`
- 1:1 con `User`, moneda USD.
- `availableCents`, `escrowCents`, `pendingCents`, `withdrawableCents`.
- `totalDepositedCents`, `totalWithdrawnCents`, `version`.
- Índice `updatedAt`.

#### `VesWallet`
- 1:1 con `User`, mismos cuatro buckets y acumulados, pero en centavos de VES.
- Separada de `Wallet` para que una obligación en Bs nunca se mezcle con una en USD.

#### `VesLedgerEntry`
- Append-only espejo de `LedgerEntry` para VES, con snapshot de saldos, `exchangeRate` congelada y referencias.
- `idempotencyKey` único global; prefijos `ves-*`.

#### `ExchangeRate`
- Histórico de tasas: `base=USD`, `quote=VES`, `market=bcv`, `rate DECIMAL(18,4)`, `effectiveDate`, `source`, `fetchedAt`, `isManual`, `raw`.
- La API toma la lectura más reciente por `fetchedAt`. Las tasas manuales quedan auditadas.

#### `LedgerEntry`
- Append-only por usuario, con snapshot de los 4 saldos después del movimiento.
- `type`, `direction`, `amountCents`, referencias polimórficas (`referenceType`, `referenceId`).
- `idempotencyKey` **único global**.
- Índices `(walletId,createdAt)`, `(userId,createdAt)`, `(referenceType,referenceId)`.

#### `PlatformLedgerEntry`
- Contabilidad de la plataforma (comisiones, fees, fletes, retiros, ajustes).
- `currency` USD|VES; `amountCents` está en la moneda indicada.
- `idempotencyKey` único.
- Índices `(type,createdAt)`, `(referenceType,referenceId)`.

#### `DepositFeeTier`
- Bandas editables: `minAmountCents`, `maxAmountCents`, `feeBps`, activa, orden.
- Validación en API: sin solapamiento y dentro del rango global.

#### `PlatformBankAccount`
- Cuentas oficiales; número cifrado AES-256-GCM y últimos 4.
- `currency` USD|VES. El formulario de depósito usa la moneda de la cuenta elegida.
- Solo Master crea/edita/desactiva; se muestran a usuarios autenticados para depositar.
- `isActive`.

#### `DepositRequest`
- `userId`, `currency`, `amountCents`, `feeBps`, `feeCents`, `netCents`.
- Para VES: `exchangeRate` congelada y `usdEquivalentCents` de referencia.
- Datos del remitente: nombre, banco, cuenta cifrada, últimos 4, referencia.
- `proofUrl`, `bankAccountId`, `status`, revisión.
- Único `(userId, bankReference)` para evitar duplicados.
- Índices `(status,createdAt)`, `(userId,createdAt)`.

#### `UserBankAccount`
- Cuentas de retiro del usuario; número cifrado y últimos 4.
- `currency` USD|VES; el retiro se hace desde la wallet de esa moneda.
- `isDefault`.

#### `WithdrawalRequest`
- Snapshot de cuenta destino, `currency`, `amountCents`, `netCents`, `status`, revisión, `paymentReference`, `paidAt`.
- Para VES se guarda `exchangeRate` de referencia.
- Índices `(status,createdAt)`, `(userId,createdAt)`.

### 3.6 Reputación, apelaciones y foro

#### `Review`
- 1:1 por orden, `rating` 1–5, `communicationRating`, comentario, respuesta del vendedor.
- Índice `(sellerId,createdAt)`.
- La API recalcula `ratingAvg` y `ratingCount`.

#### `Appeal`
- `reference` único, `orderId?` único, `openedById`, `againstUserId?`.
- `type`, `subject`, `description`, `previousOrderStatus`, `status`, `resolution`, `resolvedById`, `resolvedAt`.
- Índices `(status,createdAt)`, `openedById`.

#### `AppealEvidence` / `AppealMessage`
- Evidencias con URL privada; mensajes internos o públicos.
- Índices por apelación y fecha.

#### `ForumSuggestion`
- Autor, título, cuerpo, categoría, estado, upvotes, `isPinned`.
- Campos IA: `aiCluster`, `aiPriority` (1–5), `aiSummary`.
- Índices `(status,upvotes)`, `aiPriority`.

#### `ForumVote`
- `(suggestionId,userId)` único; toggle atómico con actualización de contador.

#### `ForumComment`

#### `AiInsight`
- `scope` (FORUM), `result` JSON, modelo, autor, fecha.
- Índice `(scope,createdAt)`.

### 3.7 Configuración, auditoría y archivos

#### `PlatformSetting`
- `key` PK, `value` JSON, categoría, descripción, `updatedById`.
- Defaults seguros en `settingsService.ts`.

#### `AuditLog`
- `actorId`, `actorRole`, `action`, `entityType`, `entityId`, `before`, `after`, `ip`, `userAgent`, `requestId`, `createdAt`.
- Índices `(actorId,createdAt)`, `(entityType,entityId)`, `(action,createdAt)`.

#### `Notification`
- Bandeja del usuario; `type`, título, cuerpo, `data` JSON, `readAt`.
- Índice `(userId,readAt,createdAt)`.

#### `FileObject`
- Metadatos de archivos: propietario, tipo, storage (`local`/`s3`), key, URL, MIME, tamaño, checksum.
- Acceso por permisos; imágenes de producto/avatar son públicas, el resto privado.

#### `RateLimitBucket`
- Store distribuido para `express-rate-limit`; `key` PK, `points`, `expiresAt`.
- Índice `expiresAt`; limpieza oportunista.

---

## 4. Constraints e invariantes críticos

| Invariante | Implementación |
|---|---|
| Un usuario no puede comprar su producto | Validación en `POST /orders` |
| Stock no puede ser negativo | `UPDATE ... WHERE stock >= qty` |
| Escrow no puede liberarse dos veces | `updateMany` condicional + idempotency keys |
| `withdrawableCents <= availableCents` | Se reduce proporcionalmente en compras y retiros; validado |
| No hay retiro sin ganancia/crédito | `reserveWithdrawal` exige `withdrawable >= monto` |
| Un QR no puede reutilizarse | `QrToken.usedAt` + `updateMany` condicional |
| Un solo review por orden | `Review.orderId` único |
| Una sola apelación por orden | `Appeal.orderId` único |
| Una sola inspección por orden | `Inspection.orderId` único |
| Referencia de depósito única por usuario | `@@unique([userId, bankReference])` |
| Fees sin solapamiento | Validación en `adminConfig.ts` |
| Comisión congelada por orden | `Order.commissionBps` snapshot |
| Ledger idempotente | `LedgerEntry.idempotencyKey` único |
| Config crítica solo Master | `requireRole('MASTER')` en rutas de escritura |

---

## 5. Índices y rendimiento

- Búsqueda de catálogo: índice por `status,publishedAt`, `categoryId,status`, `priceCents`, `condition`; búsqueda textual con `contains` insensible. Para volúmenes altos se recomienda habilitar `pg_trgm` y un índice GIN en título/descripción.
- Órdenes: índices por comprador/vendedor + fecha, estado + fecha, escrow.
- Rate limiting: índice por `expiresAt`.
- Auditoría: índices por actor, entidad y acción.
- Wallet: ledger por usuario + fecha y referencias; consultas de resumen por wallet.

---

## 6. Migraciones y seed

### Aplicar migraciones

```bash
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
```

### Seed idempotente

```bash
SEED_MASTER_EMAIL=admin@cudmarket.com \
SEED_MASTER_PASSWORD='TuPasswordSegura2026!' \
npx tsx apps/api/prisma/seed.ts
```

Crea/verifica:
- Settings por defecto.
- 5 niveles de vendedor.
- 4 bandas de fee.
- 10 categorías.
- 4 transportadoras.
- Administrador Master (nunca sobrescribe la contraseña de uno existente).

El contenedor ejecuta migración + seed en cada arranque; es seguro porque las inserciones son idempotentes.

---

## 7. Respaldo y recuperación

- Railway PostgreSQL: activar backups automáticos y retención ≥ 7 días.
- Antes de migraciones grandes: `pg_dump` lógico.
- Restauración: crear instancia, restaurar dump, verificar `_prisma_migrations`, arrancar API.
- Los archivos (KYC/videos) se respaldan en S3/R2 con versioning; el filesystem local de Railway es efímero.
- Conservar `AuditLog` y ledgers durante los plazos legales; no borrar órdenes con historial financiero (`onDelete: Restrict`).

---

## 8. Clasificación de datos

| Dato | Clasificación | Protección |
|---|---|---|
| Contraseña | Crítico | Argon2id (nunca reversible) |
| Número de documento/RIF | PII sensible | AES-256-GCM en reposo |
| Cuenta bancaria | PII financiera | AES-256-GCM + últimos 4 |
| Selfie/documentos | PII sensible | Archivo privado + control de acceso |
| Teléfono/dirección | PII | Acceso restringido; cifrado dentro de QR |
| Ledger/auditoría | Financiero | Append-only + auditoría |
| Tokens JWT | Secreto | Firma HMAC, refresh hasheado, cookies HttpOnly |
