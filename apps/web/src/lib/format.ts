export function money(cents?: number | null, currency = 'USD'): string {
  const value = (cents ?? 0) / 100;
  return new Intl.NumberFormat('es-VE', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(value);
}

export function ves(cents?: number | null): string {
  const value = (cents ?? 0) / 100;
  const number = new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `Bs. ${number}`;
}

export function moneyIn(currency: 'USD' | 'VES' | string | undefined, cents?: number | null): string {
  return currency === 'VES' ? ves(cents) : money(cents);
}

export function usdToVesCents(usdCents?: number | null, rate?: number | null): number {
  if (!usdCents || !rate) return 0;
  return Math.round(usdCents * rate);
}

export function vesToUsdCents(vesCents?: number | null, rate?: number | null): number {
  if (!vesCents || !rate) return 0;
  return Math.round(vesCents / rate);
}

export function formatRate(rate?: number | null): string {
  if (!rate) return '—';
  return new Intl.NumberFormat('es-VE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  }).format(rate);
}

export function compactMoney(cents?: number | null): string {
  const value = (cents ?? 0) / 100;
  if (value >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1_000) return `$${(value / 1_000).toFixed(1)}k`;
  return `$${value.toFixed(0)}`;
}

export function date(value?: string | Date | null, withTime = false): string {
  if (!value) return '—';
  const d = new Date(value);
  return new Intl.DateTimeFormat('es-VE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  }).format(d);
}

export function relativeDate(value?: string | Date | null): string {
  if (!value) return '—';
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'ahora';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `hace ${days} d`;
  return date(value);
}

export const ORDER_STATUS_LABELS: Record<string, string> = {
  PENDING_PAYMENT: 'Pendiente de pago',
  ESCROW_HELD: 'Pago en custodia',
  AWAITING_DROPOFF: 'Esperando despacho',
  IN_INSPECTION: 'En inspección',
  INSPECTION_REJECTED: 'Inspección rechazada',
  IN_TRANSIT: 'En tránsito',
  READY_FOR_PICKUP: 'Listo para retiro',
  COMPLETED: 'Completada',
  DISPUTED: 'En disputa',
  CANCELLED: 'Cancelada',
  REFUNDED: 'Reembolsada',
};

export const ORDER_STATUS_TONE: Record<string, string> = {
  ESCROW_HELD: 'info',
  AWAITING_DROPOFF: 'warn',
  IN_INSPECTION: 'warn',
  IN_TRANSIT: 'info',
  READY_FOR_PICKUP: 'success',
  COMPLETED: 'success',
  INSPECTION_REJECTED: 'danger',
  DISPUTED: 'danger',
  REFUNDED: 'neutral',
  CANCELLED: 'neutral',
  PENDING_PAYMENT: 'neutral',
};

export const STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
  ACTIVE: 'Activo',
  SUSPENDED: 'Suspendido',
  PAID: 'Pagado',
  CANCELLED: 'Cancelado',
  NOT_SUBMITTED: 'Sin enviar',
  PENDING_REVIEW: 'En revisión',
  PAUSED: 'Pausado',
  SOLD: 'Vendido',
  DRAFT: 'Borrador',
  ARCHIVED: 'Archivado',
  OPEN: 'Abierta',
  UNDER_REVIEW: 'En revisión',
  RESOLVED_BUYER: 'A favor del comprador',
  RESOLVED_SELLER: 'A favor del vendedor',
  WITHDRAWN: 'Retirada',
  PLANNED: 'Planificada',
  IN_PROGRESS: 'En progreso',
  COMPLETED: 'Completado',
};

export const ROLE_LABELS: Record<string, string> = {
  BUYER: 'Cliente',
  SELLER: 'Vendedor',
  PARTNER: 'Aliado comercial',
  SUBADMIN: 'Sub-administrador',
  MASTER: 'Administrador Master',
};

export const PERMISSION_LABELS: Record<string, string> = {
  'kyc.review': 'Revisar KYC',
  'deposit.review': 'Validar depósitos',
  'withdrawal.review': 'Procesar retiros',
  'appeal.resolve': 'Resolver apelaciones',
  'product.moderate': 'Moderar productos',
  'user.manage': 'Gestionar usuarios',
  'settings.manage': 'Configuración crítica',
  'finance.view': 'Ver finanzas',
  'audit.view': 'Ver auditoría',
  'forum.moderate': 'Moderar foro',
  'partner.manage': 'Gestionar aliados',
  'order.view_all': 'Ver todas las órdenes',
  'subadmin.manage': 'Gestionar sub-admins',
  'seller.manage': 'Gestionar vendedores',
  'wallet.adjust': 'Acreditar saldo manual',
};

export function initials(name?: string): string {
  if (!name) return 'CU';
  return name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((n) => n[0]?.toUpperCase())
    .join('');
}

export function statusLabel(status: string): string {
  return STATUS_LABELS[status] ?? ORDER_STATUS_LABELS[status] ?? status;
}
