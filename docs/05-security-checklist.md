# CUDMarket — Checklist de seguridad y Go-Live

Este documento es operativo. Marca cada control antes de habilitar dinero real.

---

## 1. Modelo de amenazas

| Activo | Amenaza | Impacto | Mitigación |
|---|---|---|---|
| Fondos en escrow | Manipulación de saldo, doble liberación, race condition | Crítico | Transacciones serializables, idempotencia, ledger append-only, updates condicionales |
| QR de retiro | Reutilización, suplantación, lectura por terceros | Crítico | AES-256-GCM, HMAC, jti en BD, titularidad, un solo uso, verificación de sucursal |
| Cuentas admin | Escalada de privilegios | Crítico | RBAC granular, Master-only para configuración, auditoría, sesiones revocables |
| KYC/PII | Exfiltración | Alto | Cifrado AES-256-GCM, archivos privados, permisos por kind, CSP, logs redactados |
| Wallet | Lavado mediante depósitos | Alto | Retiros solo desde ventas/crédito verificado; depósitos no retirables |
| Sesiones | Robo de cookies/CSRF | Alto | HttpOnly/Secure/SameSite, rotación refresh, detección de reutilización, CSRF double-submit |
| Catálogo | Productos ilícitos/falsos | Medio | KYC, video obligatorio persona natural, moderación, apelaciones |
| Archivos | XSS vía SVG, malware | Medio | Sin SVG, validación MIME+firma, nombres UUID, descarga inline controlada |
| IA | Prompt injection/abuso de coste | Medio | JSON schema, límites de longitud, timeouts, rate limit, fallback |
| Infraestructura | Fuga de secretos | Crítico | Variables de entorno, `.gitignore`, rotación, mínimo privilegio |
| Disponibilidad | Fuerza bruta/DoS | Medio | Rate limit distribuido, límites de body, timeouts |

---

## 2. Autenticación y sesión

- [x] Contraseñas con **Argon2id** (memory 19 MiB, time 2, parallelism 1).
- [x] Política mínima de 12 caracteres, mayúscula, minúscula, número y símbolo.
- [x] Bloqueo temporal tras 5 intentos fallidos (15 min).
- [x] Access token JWT corto (15 min por defecto).
- [x] Refresh token rotativo con hash SHA-256 en BD.
- [x] Detección de reutilización de refresh y revocación de toda la familia.
- [x] Cookies `HttpOnly`, `Secure` en producción, `SameSite=None` cuando cross-site.
- [x] CSRF double-submit en `/refresh` y `/logout`.
- [x] Validación de `Origin` en métodos de escritura.
- [ ] Configurar `COOKIE_DOMAIN=.cudmarket.com` solo si frontend/API están en subdominios distintos.
- [x] Logout global (`/auth/logout-all`).

---

## 3. Autorización

- [x] RBAC de 5 roles.
- [x] Permisos granulares para sub-administradores.
- [x] Configuración crítica, bancos, fees, niveles y sub-admins **solo Master**.
- [x] Cada endpoint administrativo declara permiso.
- [x] Los partners solo ven órdenes/sucursales propias.
- [x] Los usuarios solo ven sus órdenes/apelaciones.
- [x] Archivos KYC/evidencias con permiso por tipo.
- [x] Verificación de rol recargada desde BD en cada request (no se confía en el rol del JWT).
- [ ] Revisar trimestralmente la matriz de permisos de sub-admins.

---

## 4. Dinero y escrow

- [x] Montos enteros en centavos.
- [x] `holdEscrow` condicional a saldo suficiente.
- [x] `releaseEscrow` idempotente y condicional a `escrowCents`.
- [x] Reembolsos condicionales a `escrowStatus=HELD`.
- [x] Ledger con snapshot de saldos e `idempotencyKey` único.
- [x] Transacciones `Serializable` con reintento.
- [x] Comisión congelada por orden.
- [x] Fee de depósito 0.15%–0.30% configurable y validado.
- [x] Depósitos y retiros con revisión manual.
- [x] `withdrawableCents` separado de `availableCents`.
- [x] Wallet sin endpoints de edición de saldo directa.
- [x] PlatformLedger para comisiones/fees/fletes/retiros/ajustes.
- [x] Wallets USD y VES separadas; ninguna conversión implícita entre ellas.
- [x] Tasa BCV congelada por orden y por depósito en Bs; no se recalcula al liquidar.
- [x] Comisión, flete y neto del vendedor se liquidan en la moneda de la orden.
- [x] Retiro VES solo desde `VesWallet.withdrawableCents`; no se permite retirar Bs contra saldo USD.
- [x] Histórico `ExchangeRate` append-only con fuente, fecha efectiva y auditoría de overrides.
- [x] Validación de tasa positiva y límite máximo; fallback a última tasa conocida marcada `stale`.
- [ ] Conciliación diaria: `ledger` vs wallet vs plataforma, por moneda.
- [ ] Alertas si `wallet.escrow != sum(orders HELD)` o `vesWallet.escrow != sum(orders VES HELD)`.

---

## 5. QR

- [x] AES-256-GCM con IV aleatorio.
- [x] HMAC-SHA256 sobre header+ciphertext.
- [x] Deflate para caber en QR con datos completos.
- [x] `jti` persistido; un solo uso.
- [x] Expiración.
- [x] Validación de propósito (`SELLER_DROP_OFF`/`BUYER_PICKUP`).
- [x] Validación de titular (`issuedToUserId`).
- [x] Validación de sucursal y pertenencia al aliado.
- [x] QR del vendedor no legible sin clave.
- [x] No se registra el token en logs.
- [ ] Proceso documentado de rotación de claves QR.
- [ ] Prueba de escaneo con cámaras reales en cada sucursal.

---

## 6. Archivos e imágenes

- [x] Multer en memoria, límite 25 MB.
- [x] Validación MIME declarada + firma binaria.
- [x] Sin SVG.
- [x] Nombres UUID.
- [x] Bucket privado en producción.
- [x] Endpoint privado con autorización.
- [x] Product images/avatar públicas; KYC/video/evidencias privadas.
- [x] `Content-Type` y `X-Content-Type-Options: nosniff`.
- [x] Cabeceras de caché apropiadas.
- [x] No se sirve el directorio de uploads como estático.
- [ ] Antivirus/malware scan en S3 (recomendado para producción).
- [ ] Retención/borrado legal de KYC.

---

## 7. Aplicación web

- [x] React escapa contenido por defecto.
- [x] CSP sin `unsafe-eval`.
- [x] `frame-ancestors 'none'`, `X-Frame-Options: DENY`.
- [x] `Permissions-Policy` restringe cámara solo self.
- [x] No se usa `dangerouslySetInnerHTML` en el código.
- [x] URLs de archivos privados obtenidas con Bearer vía blob.
- [x] Token de acceso en memoria, no en localStorage.
- [x] CSRF en sessionStorage solo para refresh.
- [ ] Revisar dependencias con `npm audit` antes de cada release.
- [ ] Configurar monitoreo de errores del cliente (Sentry u otro).

---

## 8. Infraestructura

- [x] Docker multi-stage, usuario `node` no root.
- [x] `.dockerignore` excluye `.env`, uploads, tests.
- [x] `.gitignore` excluye `.env*` excepto ejemplos.
- [x] Healthchecks de liveness/readiness.
- [x] Graceful shutdown.
- [x] Logs estructurados con redacción de tokens/cookies/contraseñas.
- [x] Migraciones automáticas.
- [x] Seed idempotente.
- [x] HSTS en producción (1 año, includeSubDomains, preload).
- [ ] TLS forzado y verificado.
- [ ] Backups DB con retención ≥ 7 días.
- [ ] Versioning/backup del bucket S3.
- [ ] Alertas de caídas y errores 5xx.
- [ ] Restricción de acceso al panel de Railway (2FA).
- [ ] Rotación periódica de secretos.

---

## 9. Cumplimiento y negocio

- [ ] Términos y privacidad revisados por asesoría legal venezolana.
- [ ] Política AML/KYC documentada.
- [ ] Procedimiento de atención de autoridades.
- [ ] Registro de beneficiarios finales si aplica.
- [ ] Retención de documentos KYC conforme a ley.
- [ ] Manual de operaciones para aprobación de depósitos/retiros.
- [ ] Doble control humano para retiros altos (recomendado).
- [ ] Límites operativos por usuario/día (roadmap).
- [ ] Seguro o fondo de contingencia para disputas.
- [ ] Campaña de concientización antifraude.

---

## 10. Pruebas de seguridad sugeridas

1. **IDOR:** intentar leer órdenes, apelaciones, archivos KYC y wallets de otros usuarios.
2. **Escalada:** sub-admin intentando PATCH settings, crear bancos o cambiar permisos.
3. **QR replay:** reutilizar token usado/revocado/expirado.
4. **QR tampering:** alterar ciphertext/firma.
5. **CSRF:** refresh/logout sin token o con token inválido.
6. **CORS:** origen no permitido.
7. **Rate limit:** ráfaga de login/scanner.
8. **Upload:** archivo con MIME falso, SVG, tamaño excesivo.
9. **Concurrencia:** dos compras simultáneas con el mismo saldo/stock.
10. **Doble liberación:** dos requests simultáneos a `/partner/pickup`.
11. **SQLi:** parámetros con comillas/UNION en filtros.
12. **XSS:** títulos/descripciones con `<script>` y eventos.
13. **Webhook/replay:** repetir aprobaciones de depósito/retiro.
14. **JWT:** token expirado, firma alterada, rol manipulado.

Realiza estas pruebas en un entorno de staging con datos ficticios.

---

## 11. Resultados de verificación local (build 1.0.0)

| Prueba | Resultado |
|---|---|
| Migración PostgreSQL desde cero | ✅ |
| Seed idempotente | ✅ |
| Login Master + cookies HttpOnly | ✅ |
| Refresh token + CSRF inválido bloqueado | ✅ |
| CORS preflight desde `https://cudmarket.com` | ✅ |
| KYC + aprobación admin | ✅ |
| Registro vendedor + aprobación | ✅ |
| Producto con imagen y video + moderación | ✅ |
| Compra con escrow | ✅ |
| QR vendedor + inspección + QR comprador | ✅ |
| Liberación de escrow y wallet del vendedor | ✅ |
| Retiro manual pagado | ✅ |
| Reseña y auditoría | ✅ |
| 21 tests unitarios | ✅ |
| Typecheck API + Web | ✅ |
| Build de producción | ✅ |
| Invariantes de wallet/ledger | ✅ (validado tras liquidar retiro) |

Las pruebas E2E se ejecutaron contra PostgreSQL 19 local embebido, con el flujo completo de una orden de retiro en sucursal.

---

## 12. Aprobación Go-Live

| Rol | Nombre | Firma | Fecha |
|---|---|---|---|
| CTO / Arquitectura | | | |
| Seguridad / AppSec | | | |
| Operaciones / Finanzas | | | |
| Legal / Cumplimiento | | | |
| Producto | | | |

No habilitar producción con dinero real hasta completar los ítems sin marcar y obtener las firmas.
