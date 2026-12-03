# CUDMarket — Estado de producción

**Fecha de despliegue:** 2026-12-03  
**URL operativa Railway:** https://cudmarket-production.up.railway.app  
**Dominio objetivo:** https://cudmarket.com (DNS pendiente de actualización por el propietario del dominio)

---

## 1. Servicios Railway

| Recurso | Identificador / configuración |
|---|---|
| Proyecto | `strong-kindness` |
| Servicio app | `cudmarket` |
| Imagen | Dockerfile del repositorio `Dariusnet24/cudmarket` |
| Base de datos | PostgreSQL 16, servicio `postgres-db` |
| Volumen app | `/app/uploads` (persistencia de archivos) |
| Healthcheck | `/health/ready` |
| Región | `us-east4` |
| Réplicas | 1 |

La API se conecta a PostgreSQL por la red privada de Railway (`postgres-db.railway.internal`). No hay puerto público de base de datos.

---

## 2. Dominios

### Railway generado

- `https://cudmarket-production.up.railway.app`

### Personalizados creados en Railway

| Dominio | Tipo | Valor requerido | Estado |
|---|---|---|---|
| `cudmarket.com` | CNAME | `qqt1snjp.up.railway.app` | Pendiente DNS |
| `www.cudmarket.com` | CNAME | `9scmvn7f.up.railway.app` | Pendiente DNS (actualmente apunta a parking de Namecheap) |

Para activarlos, actualiza el DNS en tu registrador:

1. Elimina el CNAME actual de `www` hacia `parkingpage.namecheap.com`.
2. Crea:
   - `cudmarket.com` → CNAME `qqt1snjp.up.railway.app`
   - `www.cudmarket.com` → CNAME `9scmvn7f.up.railway.app`
3. Si tu proveedor no permite CNAME en el ápice (`@`), usa Cloudflare con *CNAME flattening* o el registro ALIAS de tu proveedor.
4. Espera la validación y emisión del certificado en Railway → **Networking**.
5. Verifica:
   ```bash
   curl -fsS https://cudmarket.com/health/ready
   ```

---

## 3. Variables configuradas

Se configuraron en Railway:

- Entorno de producción, URLs `https://cudmarket.com`.
- `COOKIE_SECURE=true`, `TRUST_PROXY=1`.
- Secretos JWT/QR/PII generados criptográficamente y almacenados únicamente en Railway.
- `SEED_MASTER_EMAIL` y `SEED_MASTER_PASSWORD`.
- `DEEPSEEK_API_KEY` con la clave suministrada por el cliente.
- `STORAGE_DRIVER=local`, `UPLOAD_DIR=/app/uploads` con volumen persistente.
- CORS/CORP dinámicos para cudmarket.com, Railway y subdominios.

> Las credenciales del Master están en un archivo local restringido fuera del repositorio:
> `C:\Users\Dario\Downloads\CUDMARKET_PRODUCCION_ACCESO.txt`.
> Cámbialas desde **Perfil → Seguridad** después del primer inicio de sesión.

---

## 4. Verificaciones realizadas en producción

| Prueba | Resultado |
|---|---|
| Deploy Docker | ✅ SUCCESS |
| Migraciones Prisma (3) | ✅ aplicadas, incluida `bimonetary_ves` |
| Seed idempotente | ✅ 5 niveles, 4 fees, 10 categorías, 4 carriers |
| `/health/ready` | ✅ 200, DB up |
| SPA `index.html` | ✅ 200 |
| Tasa BCV Cotizave | ✅ `GET /api/v1/rates/current` 200, 934.2954 |
| Histórico de tasa | ✅ persistido sin duplicados diarios |
| Endpoints bimonetarios | ✅ `/wallet` devuelve `vesWallet`; dashboard devuelve `vesLiabilities` |
| SPA producción | ✅ chip BCV y equivalencias en Bs visibles |
| HSTS / CSP / CORP | ✅ presentes |
| Login Master por HTTPS | ✅ |
| Cookies `Secure` + `HttpOnly` para refresh | ✅ |
| Refresh + CSRF | ✅ |
| Conteo de categorías desde DB | ✅ |
| Upload autenticado a volumen | ✅ 201 y recuperación posterior al redeploy |
| UI de producción sin errores de consola | ✅ |

---

## 5. Pendientes operativos del cliente

1. **DNS:** apuntar `cudmarket.com` y `www` a Railway (ver sección 2).
2. **Cambiar contraseña Master** y activar 2FA en Railway.
3. **Configurar cuentas bancarias oficiales**, incluyendo al menos una cuenta **VES** para habilitar depósitos en bolívares. Sin una cuenta VES activa, los compradores no pueden recargar saldo Bs.
4. **Revisar fees y niveles** con finanzas antes de operar.
5. **Definir tasa BCV:** la integración ya consulta Cotizave automáticamente; el Master puede fijar una tasa manual auditada si el proveedor falla.
6. **Crear aliados y sucursales**, asociar transportadoras.
7. **Configurar DeepSeek:** verificar que la clave sea válida; si no, el fallback local mantiene la búsqueda operativa.
8. **Activar backups** de PostgreSQL y política de retención.
9. **Configurar S3/R2** si se espera más de una réplica o se requiere almacenamiento externo.
10. **Completar el checklist Go-Live** antes de habilitar dinero real.
11. **Eliminar volúmenes huérfanos** de Railway si el panel lo permite (creados durante el aprovisionamiento).

---

## 6. Comandos útiles

```bash
# Health público
curl -fsS https://cudmarket-production.up.railway.app/health/ready

# Verificar la app
curl -I https://cudmarket-production.up.railway.app

# Git
git log --oneline -3
git push origin main

# Railway CLI (token de proyecto)
RAILWAY_TOKEN=... railway status -p 7e4b6c6c-f452-48b0-a7d3-1ec9d531f19d
RAILWAY_TOKEN=... railway logs -p 7e4b6c6c-f452-48b0-a7d3-1ec9d531f19d -s cudmarket
```

---

## 7. Historial de despliegue

| Commit | Cambio |
|---|---|
| `c29b574` | Release inicial completo |
| `960b7a3` | Permisos de volumen, tracking de saldo retirable y rate limit de refresh |
| `558d4dc` | Wallets USD/VES, tasa BCV Cotizave, congelamiento por operación y UI multimoneda |
| `6dfad06` | Deduplicación del histórico diario de tasa |

Estado actual: **aplicación operativa en Railway con USD/VES**, dominio personalizado pendiente de DNS y cuentas bancarias oficiales pendientes de configuración.
