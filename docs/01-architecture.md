# CUDMarket — Arquitectura del sistema

**Versión:** 1.0.0  
**Dominio:** `cudmarket.com`  
**Modelo:** marketplace híbrido con custodia de fondos (escrow), inspección física en sucursal y entrega mediante QR cifrado.

---

## 1. Visión general

CUDMarket conecta a un **comprador**, un **vendedor** y un **aliado comercial de envíos**. La plataforma actúa como intermediaria y garante:

1. Retiene el dinero del comprador en una wallet escrow.
2. Emite un QR único al vendedor con los datos de envío cifrados.
3. El aliado escanea el QR, inspecciona el producto y certifica su estado.
4. El comprador retira con su QR único.
5. El sistema libera automáticamente el neto al vendedor y registra la comisión de la plataforma.

La arquitectura es un **monolito modular** desplegable en un único servicio de Railway + PostgreSQL. Esta decisión reduce superficie operativa, mantiene consistencia transaccional del escrow y simplifica CORS/cookies. El frontend se compila y sirve desde el mismo origen, aunque puede desplegarse por separado usando `VITE_API_URL`.

```mermaid
flowchart LR
    U[Cliente / Vendedor] -->|HTTPS| W[SPA React]
    A[Aliado comercial] -->|HTTPS + cámara| W
    ADM[Master / Sub-admin] -->|HTTPS| W
    W -->|/api/v1| API[API Express + TypeScript]
    API --> PG[(PostgreSQL · Prisma)]
    API --> S3[(S3 / Cloudflare R2\nKYC · videos · evidencias)]
    API --> DS[DeepSeek API\nbúsqueda IA · foro]
    API --> QRC[Generación QR\nAES-256-GCM + HMAC-SHA256]
    PG --> LEDGER[(Ledger inmutable\nWallet + Plataforma)]
    API --> AUDIT[(Audit Log)]
```

### Componentes

| Componente | Tecnología | Responsabilidad |
|---|---|---|
| Frontend | React 19, Vite, React Router, CSS design system | Marketplace, paneles por rol, escáner QR, formularios KYC/wallet |
| API | Node 22, Express 5, TypeScript | Autenticación, RBAC, escrow, wallet, pedidos, QR, IA, administración |
| Persistencia | PostgreSQL 16+ / Prisma 6 | Estado transaccional, ledger, auditoría, KYC, catálogo |
| Almacenamiento | Local (dev) o S3/R2 (prod) | Documentos KYC, videos de verificación, evidencias, imágenes |
| IA | DeepSeek (`deepseek-chat`) | Interpretación de búsquedas y clustering de sugerencias del foro |
| Infraestructura | Docker + Railway | Build único, migraciones, seed idempotente, healthcheck |

---

## 2. Estructura del repositorio

```
cudmarket/
├── apps/
│   ├── api/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/20261203000000_init/migration.sql
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── config/env.ts          # validación de entorno + orígenes dinámicos
│   │   │   ├── lib/                   # prisma, crypto, JWT, errores, logger
│   │   │   ├── middleware/            # auth, RBAC, CORS/CORP, rate limit, CSRF
│   │   │   ├── routes/                # auth, users, catalog, orders, wallet, partner, admin…
│   │   │   ├── services/              # wallet, escrow, QR, fees, IA, storage, auditoría
│   │   │   ├── app.ts
│   │   │   └── server.ts
│   │   └── tests/                     # Vitest: fees, QR, machine states, fallback IA
│   └── web/
│       ├── src/pages/                 # públicas + paneles de cada rol
│       ├── src/components/            # layout, UI, product card
│       ├── src/lib/                   # API client, auth, formatos, archivos protegidos
│       └── src/styles.css             # design system completo y responsive
├── docs/
├── Dockerfile
├── railway.json
├── docker-compose.yml
├── .env.example
└── scripts/generate-secrets.mjs
```

---

## 3. Flujo de estados de una orden

### 3.1 Máquina de estados

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: crear orden
    PENDING_PAYMENT --> ESCROW_HELD: retener fondos (wallet)
    PENDING_PAYMENT --> CANCELLED: fallo de pago
    ESCROW_HELD --> AWAITING_DROPOFF: vendedor genera QR
    ESCROW_HELD --> REFUNDED: cancelación
    AWAITING_DROPOFF --> IN_INSPECTION: aliado escanea QR vendedor
    AWAITING_DROPOFF --> REFUNDED: cancelación
    IN_INSPECTION --> IN_TRANSIT: inspección OK + envío
    IN_INSPECTION --> READY_FOR_PICKUP: inspección OK + retiro
    IN_INSPECTION --> INSPECTION_REJECTED: inspección falla
    IN_INSPECTION --> REFUNDED: resolución admin
    INSPECTION_REJECTED --> DISPUTED: apelación
    INSPECTION_REJECTED --> REFUNDED: reembolso admin
    IN_TRANSIT --> READY_FOR_PICKUP: entregado en sucursal
    IN_TRANSIT --> DISPUTED: incidencia
    READY_FOR_PICKUP --> COMPLETED: aliado escanea QR comprador
    READY_FOR_PICKUP --> DISPUTED: apelación
    INSPECTION_REJECTED --> COMPLETED: resolución admin a favor vendedor
    DISPUTED --> REFUNDED: resolución a favor comprador
    DISPUTED --> COMPLETED: resolución a favor vendedor
    COMPLETED --> [*]
    REFUNDED --> [*]
    CANCELLED --> [*]
```

Las transiciones están centralizadas en `orderStateMachine.ts` y se validan en servidor. La UI nunca decide el estado.

### 3.2 Escrow y liberación de fondos

```mermaid
sequenceDiagram
    autonumber
    participant C as Comprador
    participant API as CUDMarket API
    participant W as Wallet Ledger
    participant V as Vendedor
    participant A as Aliado
    participant P as Plataforma

    C->>API: POST /orders (producto, sucursal, envío)
    API->>W: UPDATE wallet disponible -= total<br/>escrow += total
    W-->>API: asiento ESCROW_HOLD
    API-->>C: Orden ESCROW_HELD + QR comprador disponible
    API-->>V: Notificación de venta
    V->>API: GET /orders/:id/qr?purpose=SELLER_DROP_OFF
    API-->>V: QR cifrado (datos comprador/envío)
    V->>A: Entrega producto + QR
    A->>API: POST /partner/scan
    API-->>A: Datos descifrados de la orden
    A->>API: POST /partner/inspections (foto + certificación)
    API-->>C: READY_FOR_PICKUP / IN_TRANSIT
    C->>A: Retiro + QR comprador
    A->>API: POST /partner/pickup
    API->>W: escrow comprador -= total
    API->>W: vendedor disponible/retirable += neto
    API->>P: comisión + flete en PlatformLedger
    API-->>C: COMPLETED
    API-->>V: Notificación de fondos liberados
```

### 3.3 Invariantes del escrow

- `totalCents = subtotalCents + shippingCents`
- `subtotalCents = unitPriceCents × quantity`
- `platformFeeCents = round(subtotalCents × commissionBps / 10 000)`
- `sellerNetCents = subtotalCents − platformFeeCents`
- El comprador tiene exactamente `totalCents` en `escrowCents` mientras `escrowStatus = HELD`.
- La liberación es idempotente por `orderId` (`escrow-release-buyer:{orderId}`, `sale-earning:{orderId}`).
- Un reembolso no puede ejecutarse si `escrowStatus ≠ HELD`.
- La entrega final requiere un `QrToken` de propósito `BUYER_PICKUP`, no usado, no revocado y no expirado; además el token debe haber sido emitido al comprador de la orden.
- La comisión se congela al crear la orden (`commissionBps` snapshot). Cambios de nivel no alteran ventas pasadas.

---

## 4. Flujo QR y seguridad criptográfica

```mermaid
flowchart TD
    A[Datos: jti, orden, comprador, sucursal, teléfono, notas] --> B[JSON compacto]
    B --> C[Deflate RAW]
    C --> D[AES-256-GCM<br/>IV 12 bytes aleatorio]
    D --> E[HMAC-SHA256 sobre header.ciphertext]
    E --> F[Token: header.ciphertext.firma]
    F --> G[Imagen QR · ECC M]
    G --> H[Escaneo por aliado]
    H --> I{Validar firma HMAC}
    I -->|Inválida| J[Rechazo 422]
    I -->|Válida| K[Descifrar AES-GCM + inflate]
    K --> L{¿exp, jti, propósito, titular, sucursal?}
    L -->|No| M[Rechazo]
    L -->|Sí| N[Mostrar datos al aliado]
    N --> O[Consumir token al finalizar inspección o entrega]
```

- **AES-256-GCM** aporta confidencialidad e integridad autenticada.
- **HMAC-SHA256** es defensa en profundidad y permite rechazar manipulaciones antes de descifrar.
- El **jti** se persiste en `QrToken`; un QR usado no puede reutilizarse.
- La **firma no reemplaza** la validación de estado ni de titularidad en base de datos.
- El QR del vendedor incluye datos de envío y teléfonos cifrados; el del comprador es mínimo.
- Los tokens se regeneran al mostrarse (misma fila `jti`), de modo que el usuario puede volver a abrir su QR sin perderlo. Al usarse, se marca `usedAt` y se revoca.
- `QR_ENCRYPTION_KEY` y `QR_HMAC_SECRET` viven solo en variables de entorno; rotarlos invalida QR pendientes (proceso documentado).

---

## 5. Roles y RBAC

### 5.1 Roles

| Rol | Acceso |
|---|---|
| `BUYER` | Marketplace, compras con escrow, agencias, wallet, KYC, apelaciones, foro |
| `SELLER` | Todo lo de comprador + catálogo, video de verificación, ventas, retiros, niveles |
| `PARTNER` | Escáner QR, inspección, tracking, sucursales, transportadoras |
| `SUBADMIN` | Solo módulos/acciones otorgados explícitamente por el Master |
| `MASTER` | Control absoluto; único que modifica settings críticos, bancos, fees, niveles y sub-admins |

### 5.2 Permisos granulares de sub-administrador

| Permiso | Módulo |
|---|---|
| `kyc.review` | Aprobar/rechazar KYC y ver documentos KYC |
| `deposit.review` | Validar depósitos y ver comprobantes |
| `withdrawal.review` | Aprobar/pagar/rechazar retiros |
| `appeal.resolve` | Resolver apelaciones y ejecutar reembolsos/liberaciones |
| `product.moderate` | Aprobar/rechazar productos, videos y categorías |
| `user.manage` | Suspender/banear usuarios |
| `seller.manage` | Aprobar solicitudes de vendedor |
| `partner.manage` | Crear aliados, sucursales y transportadoras |
| `order.view_all` | Ver todas las órdenes |
| `finance.view` | Ver resúmenes financieros y pasivos |
| `audit.view` | Ver logs de auditoría |
| `forum.moderate` | Moderar foro y ejecutar análisis IA |
| `settings.manage` | Ver configuración crítica (solo Master modifica) |
| `subadmin.manage` | Gestionar sub-admins (solo Master) |
| `wallet.adjust` | Acreditar saldo manual verificado |

**Master override:** el middleware `requirePermission` concede todo a `MASTER`. Las rutas de configuración crítica usan además `requireRole('MASTER')`, de modo que ningún sub-admin puede modificar cuentas oficiales, fees, niveles o permisos aunque tenga `settings.manage`.

---

## 6. Wallet, ledger y reglas de dinero

### 6.1 Buckets

Existen dos wallets independientes por usuario: una USD (`Wallet`) y una VES (`VesWallet`).

| Bucket | Uso |
|---|---|
| `availableCents` | Saldo gastable en compras |
| `escrowCents` | Dinero retenido por órdenes activas |
| `pendingCents` | Retiros solicitados reservados |
| `withdrawableCents` | Subconjunto de `availableCents` retirable (solo ventas o crédito admin) |

### 6.2 Reglas implementadas

1. **Depósitos:** solo a cuentas oficiales configuradas por Master. Se aprueban manualmente. Fee escalonado **0.15%–0.30%**; se acredita el neto y el fee queda en `PlatformLedgerEntry`.
2. **Retiros:** solo si `withdrawableCents >= monto`. Al solicitar se reserva en `pendingCents`; al pagar se descuenta de `pendingCents`; al rechazar se devuelve a `availableCents` y `withdrawableCents`.
3. **Compras:** se descuenta `availableCents`; el componente retirable se reduce solo por la parte que exceda el saldo no retirable. Esto evita “blanquear” depósitos como retiros.
4. **Ventas:** al completar, `sellerNetCents` ingresa a `availableCents` y `withdrawableCents` del vendedor.
5. **Idempotencia:** cada asiento financiero tiene `idempotencyKey` único. Las operaciones críticas usan transacciones `Serializable` con reintento ante `P2034`.
6. **Inmutabilidad:** no existen endpoints para editar o borrar `LedgerEntry` ni `PlatformLedgerEntry`.
7. **Auditoría:** cada aprobación/rechazo financiero, cambio de configuración y liberación de escrow genera `AuditLog`.

### 6.3 Fee de depósito escalonado

| Rango | Fee |
|---|---|
| Hasta $99.99 | 0.30% |
| $100 – $499.99 | 0.24% |
| $500 – $1,999.99 | 0.20% |
| $2,000+ | 0.15% |

Editable por Master, con validación anti-solapamiento y rango global configurable. Si no existen bandas, el sistema interpola entre el mínimo y máximo.

### 6.4 Comisiones y niveles

| Nivel | Volumen mínimo | Rating | Órdenes | Comisión |
|---|---|---|---|---|
| Bronce | $0 | 0 | 0 | 8.0% |
| Plata | $1,000 | 4.0 | 5 | 6.5% |
| Oro | $5,000 | 4.3 | 25 | 5.0% |
| Platino | $20,000 | 4.6 | 100 | 3.5% |
| Diamante | $75,000 | 4.8 | 300 | 2.5% |

El vendedor sube automáticamente al mejor nivel que cumple. La comisión se congela por orden.

### 6.5 Bimoneda USD/VES y tasa BCV

- **Fuente:** Cotizave `GET https://api.cotizave.com/v1/fx/public/rates`, mercado `reference` (BCV). El endpoint público no requiere API key. Se persiste cada lectura en `ExchangeRate` con tasa, fecha efectiva, fuente y `fetchedAt`.
- **Actualización:** job de mantenimiento cada 6 h; si la última lectura tiene más de 12 h se consulta de nuevo. Si Cotizave falla, se usa la última tasa conocida y se marca `stale`. El Master puede fijar una tasa manual auditada.
- **Precios:** `Product.priceCents` sigue en USD. La SPA calcula el equivalente en Bs con la tasa vigente; el backend **no** modifica el precio USD.
- **Orden en VES:** al crear la orden se guardan `exchangeRate`, `subtotalVesCents`, `shippingVesCents`, `platformFeeVesCents`, `sellerNetVesCents` y `totalVesCents`. El comprador paga esos bolívares exactos y el vendedor recibe el neto en Bs calculado con esa misma tasa. Cambios posteriores de la tasa no alteran la orden.
- **Orden en USD:** idéntica al modelo anterior; no se aplica conversión.
- **Depósito en Bs:** al registrar la solicitud se congela la tasa y se guarda `usdEquivalentCents`. La aprobación acredita los Bs netos exactos; el fee se cobra en Bs.
- **Retiro en Bs:** se paga el monto exacto en Bs desde `VesWallet.withdrawableCents`; no hay reconversión al pagar.
- **Sin exposición FX:** la plataforma nunca convierte una obligación USD a VES a una tasa distinta de la congelada ni permite retirar Bs contra saldo USD. Comisión, flete y neto se mantienen en la moneda de la orden.
- **Idempotencia:** asientos VES en `VesLedgerEntry` con `ves-*` y contabilidad de plataforma con `currency=VES`.

---

## 7. KYC y verificación de producto

### KYC
- Documento frontal, reverso opcional y selfie.
- Número de documento y RIF cifrados con AES-256-GCM; solo se persisten los últimos 4 dígitos para visualización.
- Estados: `NOT_SUBMITTED → PENDING → APPROVED | REJECTED`.
- Aprobación manual por `kyc.review`.
- Archivos en almacenamiento privado; acceso por endpoint autenticado con permiso.

### Video para persona natural
- Obligatorio al publicar. El vendedor debe mostrar el producto físico, un papel con la fecha del día y la palabra **CUDMarket**.
- Se guarda como archivo privado y el producto queda en `PENDING_REVIEW` hasta que un moderador lo apruebe y marque `videoVerified`.
- Persona jurídica puede omitirlo.

---

## 8. Búsqueda IA y foro

```mermaid
flowchart LR
    Q[Consulta libre] --> AI{¿DEEPSEEK_API_KEY?}
    AI -->|Sí| DS[DeepSeek JSON mode]
    AI -->|No| FB[Fallback local\nnormalización + sinónimos]
    DS --> F[Filtros estructurados]
    FB --> F
    F --> DB[(Prisma query)]
    DB --> R[Resultados + explicación]
```

- El prompt exige JSON estricto y valida con Zod. Cualquier error/timeout degrada al fallback local sin romper la búsqueda.
- El foro agrupa hasta 120 sugerencias; DeepSeek devuelve clústeres, prioridad y recomendación. Si falla, clustering local por palabras clave.
- Cada análisis se guarda en `AiInsight` y actualiza `aiCluster`, `aiPriority`, `aiSummary` en las sugerencias.

---

## 9. Seguridad de borde

- **CORS dinámico:** `cudmarket.com`, subdominios, orígenes de `ALLOWED_ORIGINS`, dominios Railway inyectados y `*.up.railway.app` (configurable).
- **CORP dinámico:** `cross-origin` para orígenes permitidos; `same-origin` en caso contrario.
- **Helmet/CSP:** sin `unsafe-eval`; `frame-ancestors 'none'`; cámara permitida solo self.
- **Rate limiting distribuido:** store PostgreSQL (`RateLimitBucket`) para no evadir límites al escalar réplicas.
- **CSRF:** double-submit cookie en refresh/logout + validación de `Origin`.
- **Autenticación:** JWT de acceso corto + refresh rotativo con detección de reutilización y revocación por familia.
- **Contraseñas:** Argon2id.
- **Archivos:** validación de MIME y firma binaria, nombres UUID, acceso autorizado.
- **SQLi:** Prisma parametrizado; SQL crudo solo con parámetros.
- **XSS:** React escapa por defecto; CSP; sin SVG subido; textos saneados.
- **Secretos:** solo variables de entorno; `.env` fuera de Git; logs con redacción.

Ver checklist operativo completo en [`05-security-checklist.md`](./05-security-checklist.md).

---

## 10. Decisiones y límites conocidos

| Decisión | Motivo |
|---|---|
| Monolito modular + SPA same-origin | Menor latencia, cookies same-origin, un solo deploy, transacciones de escrow simples |
| Montos en centavos enteros (`Int`) | Evita errores de punto flotante; límite operativo ~$21M por movimiento |
| Ledger append-only con snapshots de saldo | Reconciliación y auditoría directa |
| Depósitos/retiros manuales | Requisito del negocio; no hay API bancaria |
| IA con fallback local | La búsqueda nunca queda inoperativa por caída del proveedor |
| QR con deflate + ECC M | Permite incluir datos de envío completos dentro de la capacidad del QR |
| Reembolsos completos | Una orden se reembolsa por el total custodiado; no hay reembolsos parciales en v1 |
| Apelaciones post-entrega | La orden se completa con QR; una disputa posterior requiere flujo de clawback no incluido en v1 |

Estos límites están reflejados en la UI y en las validaciones del servidor.
