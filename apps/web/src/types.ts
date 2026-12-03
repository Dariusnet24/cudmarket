export type Role = 'BUYER' | 'SELLER' | 'PARTNER' | 'SUBADMIN' | 'MASTER';
export type Currency = 'USD' | 'VES';

export interface User {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: Role;
  status: string;
  avatarUrl?: string | null;
  kycStatus: string;
  isLegalEntity?: boolean;
  companyName?: string | null;
  createdAt?: string;
  wallet?: Wallet;
  sellerProfile?: SellerProfile | null;
  partnerProfile?: PartnerProfile | null;
  permissions?: string[];
}

export interface Wallet {
  id: string;
  availableCents: number;
  escrowCents: number;
  pendingCents: number;
  withdrawableCents: number;
  totalDepositedCents: number;
  totalWithdrawnCents: number;
}

export interface VesWallet {
  id: string;
  availableCents: number;
  escrowCents: number;
  pendingCents: number;
  withdrawableCents: number;
  totalDepositedCents: number;
  totalWithdrawnCents: number;
}

export interface SellerProfile {
  id: string;
  userId: string;
  storeName: string;
  slug: string;
  sellerType: 'NATURAL' | 'LEGAL';
  status: string;
  bio?: string | null;
  ratingAvg: number;
  ratingCount: number;
  completedOrders: number;
  level?: SellerLevel | null;
  reviewNotes?: string | null;
}

export interface SellerLevel {
  id: string;
  name: string;
  badge: string;
  color: string;
  commissionBps: number;
  benefits?: string | null;
}

export interface PartnerProfile {
  id: string;
  businessName: string;
  status: string;
  branches: Branch[];
}

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string;
  city: string;
  state: string;
  phone?: string | null;
  email?: string | null;
  openingHours?: string | null;
  isActive: boolean;
  acceptsPickup: boolean;
  acceptsDropoff: boolean;
  partner?: { businessName: string; phone?: string | null };
  carriers?: Array<{ carrier: Carrier; isActive: boolean }>;
}

export interface Carrier {
  id: string;
  name: string;
  code: string;
  baseFeeCents: number;
  trackingUrl?: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  icon?: string | null;
  _count?: { products: number };
}

export interface Product {
  id: string;
  title: string;
  slug: string;
  description?: string;
  priceCents: number;
  condition: 'NEW' | 'USED';
  stock: number;
  status?: string;
  city?: string | null;
  state?: string | null;
  brand?: string | null;
  model?: string | null;
  images: Array<{ url: string; alt?: string | null }>;
  category: Category;
  seller?: {
    id: string;
    fullName: string;
    sellerProfile?: SellerProfile | null;
  };
  sellerProfile?: SellerProfile;
  videoUrl?: string | null;
  videoVerified?: boolean;
  rejectionReason?: string | null;
  publishedAt?: string | null;
  createdAt?: string;
  viewCount?: number;
  related?: Product[];
}

export interface Order {
  id: string;
  orderNumber: string;
  status: string;
  escrowStatus: string;
  totalCents: number;
  subtotalCents: number;
  shippingCents: number;
  platformFeeCents: number;
  sellerNetCents: number;
  commissionBps: number;
  paymentCurrency?: Currency;
  exchangeRate?: string | number | null;
  totalVesCents?: number | null;
  subtotalVesCents?: number | null;
  shippingVesCents?: number | null;
  platformFeeVesCents?: number | null;
  sellerNetVesCents?: number | null;
  quantity: number;
  deliveryMethod: 'PICKUP' | 'SHIPPING';
  productTitle: string;
  productImageUrl?: string | null;
  trackingCode?: string | null;
  buyerNotes?: string | null;
  createdAt: string;
  completedAt?: string | null;
  buyer?: { id: string; fullName: string; phone?: string; email?: string };
  seller?: {
    id: string;
    fullName: string;
    phone?: string;
    sellerProfile?: SellerProfile;
  };
  pickupBranch?: Branch;
  dropoffBranch?: Branch;
  carrier?: Carrier;
  shipment?: { trackingNumber: string; status: string; carrier?: Carrier } | null;
  inspection?: {
    matchesImages: boolean;
    hasDamage: boolean;
    isNew: boolean;
    conditionNotes: string;
    accepted: boolean;
    rejectionReason?: string;
  } | null;
  history?: Array<{
    id: string;
    fromStatus?: string;
    toStatus: string;
    note?: string;
    createdAt: string;
  }>;
  trackingEvents?: Array<{
    id: string;
    status: string;
    description: string;
    location?: string;
    occurredAt: string;
  }>;
  review?: { rating: number; comment?: string | null } | null;
  appeal?: { id: string; reference: string; status: string } | null;
}

export interface Pagination {
  page: number;
  pageSize: number;
  total: number;
  pages: number;
}

export interface ApiList<T> {
  data: T[];
  meta?: Pagination & Record<string, unknown>;
}
