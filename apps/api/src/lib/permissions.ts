import type { Role } from '@prisma/client';

export const PERMISSIONS = {
  KYC_REVIEW: 'kyc.review',
  DEPOSIT_REVIEW: 'deposit.review',
  WITHDRAWAL_REVIEW: 'withdrawal.review',
  APPEAL_RESOLVE: 'appeal.resolve',
  PRODUCT_MODERATE: 'product.moderate',
  USER_MANAGE: 'user.manage',
  SETTINGS_MANAGE: 'settings.manage',
  FINANCE_VIEW: 'finance.view',
  AUDIT_VIEW: 'audit.view',
  FORUM_MODERATE: 'forum.moderate',
  PARTNER_MANAGE: 'partner.manage',
  ORDER_VIEW_ALL: 'order.view_all',
  SUBADMIN_MANAGE: 'subadmin.manage',
  SELLER_MANAGE: 'seller.manage',
  WALLET_ADJUST: 'wallet.adjust',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

export const ALL_PERMISSIONS = Object.values(PERMISSIONS);

export const PERMISSION_LABELS: Record<string, string> = {
  [PERMISSIONS.KYC_REVIEW]: 'Revisar KYC',
  [PERMISSIONS.DEPOSIT_REVIEW]: 'Validar depósitos',
  [PERMISSIONS.WITHDRAWAL_REVIEW]: 'Procesar retiros',
  [PERMISSIONS.APPEAL_RESOLVE]: 'Resolver apelaciones',
  [PERMISSIONS.PRODUCT_MODERATE]: 'Moderar productos',
  [PERMISSIONS.USER_MANAGE]: 'Gestionar usuarios',
  [PERMISSIONS.SETTINGS_MANAGE]: 'Configuración crítica',
  [PERMISSIONS.FINANCE_VIEW]: 'Ver finanzas',
  [PERMISSIONS.AUDIT_VIEW]: 'Ver auditoría',
  [PERMISSIONS.FORUM_MODERATE]: 'Moderar foro',
  [PERMISSIONS.PARTNER_MANAGE]: 'Gestionar aliados',
  [PERMISSIONS.ORDER_VIEW_ALL]: 'Ver todas las órdenes',
  [PERMISSIONS.SUBADMIN_MANAGE]: 'Gestionar sub-admins',
  [PERMISSIONS.SELLER_MANAGE]: 'Gestionar vendedores',
  [PERMISSIONS.WALLET_ADJUST]: 'Acreditar saldo manual',
};

export const ROLE_LABELS: Record<Role, string> = {
  BUYER: 'Cliente',
  SELLER: 'Vendedor',
  PARTNER: 'Aliado comercial',
  SUBADMIN: 'Sub-administrador',
  MASTER: 'Administrador Master',
};

export function isAdminRole(role: Role): boolean {
  return role === 'MASTER' || role === 'SUBADMIN';
}
