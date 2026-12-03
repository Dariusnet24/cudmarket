import { useEffect, useState } from 'react';
import { Search, ShieldCheck, UserCog, Users } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { date, money, ves, statusLabel } from '../../lib/format';
import { openProtectedFile } from '../../lib/files';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Spinner, Textarea } from '../../components/ui';

interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  phone?: string;
  role: string;
  status: string;
  kycStatus: string;
  isLegalEntity: boolean;
  companyName?: string;
  createdAt: string;
  lastLoginAt?: string;
  wallet?: { availableCents: number; escrowCents: number; withdrawableCents: number };
  vesWallet?: { availableCents: number; escrowCents: number; withdrawableCents: number };
  sellerProfile?: { storeName: string; status: string } | null;
  partnerProfile?: { businessName: string; status: string } | null;
  _count?: { ordersBought: number; ordersSold: number };
}

export function AdminUsersPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [status, setStatus] = useState('');
  const [selected, setSelected] = useState<AdminUser | null>(null);
  const [newStatus, setNewStatus] = useState('ACTIVE');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [creditAmount, setCreditAmount] = useState('');
  const [creditCurrency, setCreditCurrency] = useState<'USD' | 'VES'>('USD');
  const [creditReason, setCreditReason] = useState('');

  async function load() {
    setLoading(true);
    const params = new URLSearchParams({ pageSize: '60' });
    if (q) params.set('q', q);
    if (role) params.set('role', role);
    if (status) params.set('status', status);
    try {
      const result = await api.get<{ data: AdminUser[] }>(`/api/v1/admin/users?${params}`);
      setItems(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 300);
    return () => window.clearTimeout(timer);
  }, [q, role, status]);

  async function updateStatus() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.patch(`/api/v1/admin/users/${selected.id}/status`, { status: newStatus, reason });
      toast('Estado de usuario actualizado');
      setSelected(null);
      setReason('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function creditWallet() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/users/${selected.id}/credit`, {
        amountCents: Math.round(Number(creditAmount) * 100),
        currency: creditCurrency,
        reason: creditReason,
        withdrawable: true,
      });
      toast('Saldo acreditado en la wallet del usuario');
      setCreditAmount('');
      setCreditReason('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo acreditar', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Comunidad</span><h1>Usuarios</h1><p>Consulta cuentas, wallets, roles y estados de verificación.</p></div>
        <Badge tone="info">{items.length} en vista</Badge>
      </div>
      <div className="list-toolbar">
        <div className="toolbar-search"><Search size={16} /><Input placeholder="Buscar por nombre, correo o empresa" value={q} onChange={(event) => setQ(event.target.value)} /></div>
        <Select value={role} onChange={(event) => setRole(event.target.value)}>
          <option value="">Todos los roles</option>
          <option value="BUYER">Clientes</option>
          <option value="SELLER">Vendedores</option>
          <option value="PARTNER">Aliados</option>
          <option value="SUBADMIN">Sub-admins</option>
          <option value="MASTER">Master</option>
        </Select>
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Todos los estados</option>
          <option value="ACTIVE">Activos</option>
          <option value="SUSPENDED">Suspendidos</option>
          <option value="BANNED">Baneados</option>
        </Select>
      </div>
      {loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<Users size={32} />} title="Sin usuarios" description="No hay usuarios con esos filtros." />
      ) : (
        <div className="admin-table-card">
          {items.map((user) => (
            <Card key={user.id} className="admin-user-row">
              <div className="avatar">{user.fullName.slice(0, 2).toUpperCase()}</div>
              <div className="admin-user-main">
                <div className="order-title-row"><strong>{user.fullName}</strong><Badge tone={user.role === 'MASTER' ? 'gold' : 'neutral'}>{user.role}</Badge><Badge tone={user.status === 'ACTIVE' ? 'success' : 'danger'}>{statusLabel(user.status)}</Badge></div>
                <small>{user.email} · {user.phone ?? 'sin teléfono'} · registrado {date(user.createdAt)}</small>
                <div className="order-meta-row">
                  <span>KYC: {statusLabel(user.kycStatus)}</span>
                  {user.sellerProfile && <span>Tienda: {user.sellerProfile.storeName}</span>}
                  {user._count && <span>{user._count.ordersBought} compras · {user._count.ordersSold} ventas</span>}
                </div>
              </div>
              <div className="admin-user-wallet">
                <span>Disponible USD</span><strong>{money(user.wallet?.availableCents)}</strong>
                <small>Retirable {money(user.wallet?.withdrawableCents)}</small>
              </div>
              <div className="admin-user-wallet">
                <span>Disponible Bs</span><strong>{ves(user.vesWallet?.availableCents)}</strong>
                <small>Retirable {ves(user.vesWallet?.withdrawableCents)}</small>
              </div>
              {user.role !== 'MASTER' && user.role !== 'SUBADMIN' && (
                <Button variant="secondary" size="sm" onClick={() => { setSelected(user); setNewStatus(user.status); }}>
                  <UserCog size={14} /> Gestionar
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Gestionar usuario" size="sm">
        {selected && (
          <div className="form-stack">
            <p><strong>{selected.fullName}</strong><br /><span className="muted">{selected.email}</span></p>
            <Field label="Nuevo estado" required>
              <Select value={newStatus} onChange={(event) => setNewStatus(event.target.value)}>
                <option value="ACTIVE">Activo</option>
                <option value="SUSPENDED">Suspendido</option>
                <option value="BANNED">Baneado</option>
              </Select>
            </Field>
            <Field label="Motivo" required hint="Se notificará al usuario.">
              <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={updateStatus} disabled={reason.trim().length < 5}>Actualizar estado</Button>
            <div className="resolution-box">
              <h3>Crédito manual verificado</h3>
              <p className="muted">Acredita saldo retirable tras verificar un pago o ajuste. Queda auditado.</p>
              <Field label="Moneda del crédito">
                <Select value={creditCurrency} onChange={(event) => setCreditCurrency(event.target.value as 'USD' | 'VES')}>
                  <option value="USD">USD — dólares</option>
                  <option value="VES">VES — bolívares</option>
                </Select>
              </Field>
              <Field label={`Monto (${creditCurrency})`}>
                <Input type="number" step="0.01" min="1" value={creditAmount} onChange={(event) => setCreditAmount(event.target.value)} />
              </Field>
              <Field label="Motivo de la acreditación">
                <Textarea rows={2} value={creditReason} onChange={(event) => setCreditReason(event.target.value)} />
              </Field>
              <Button variant="secondary" loading={busy} onClick={creditWallet} disabled={Number(creditAmount) <= 0 || creditReason.trim().length < 10}>
                Acreditar saldo
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface AdminProduct {
  id: string;
  title: string;
  description: string;
  priceCents: number;
  condition: string;
  status: string;
  videoUrl?: string;
  rejectionReason?: string;
  images: Array<{ url: string }>;
  seller: { fullName: string; sellerProfile?: { storeName: string; sellerType: string } };
  category: { name: string };
}

export function AdminProductsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminProduct[]>([]);
  const [status, setStatus] = useState('PENDING_REVIEW');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminProduct | null>(null);
  const [approve, setApprove] = useState(true);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const result = await api.get<{ data: AdminProduct[] }>(`/api/v1/admin/products?status=${status}&pageSize=50`);
      setItems(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status]);

  async function review() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/products/${selected.id}/review`, { approve, reason: approve ? undefined : reason });
      toast(approve ? 'Producto publicado' : 'Producto rechazado');
      setSelected(null);
      setReason('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo revisar', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Moderación</span><h1>Productos</h1><p>Revisa anuncios, videos de verificación y cumplimiento de políticas.</p></div>
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="PENDING_REVIEW">En revisión</option>
          <option value="ACTIVE">Activos</option>
          <option value="REJECTED">Rechazados</option>
          <option value="PAUSED">Pausados</option>
        </Select>
      </div>
      {loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<ShieldCheck size={32} />} title="Sin productos en este estado" description="Los anuncios enviados a revisión aparecerán aquí." />
      ) : (
        <div className="admin-review-grid">
          {items.map((product) => (
            <Card key={product.id} className="product-review-card">
              <div className="product-review-media">
                {product.images[0] ? <img src={product.images[0].url} alt="" onClick={() => setPreview(product.images[0].url)} /> : <span>Sin imagen</span>}
              </div>
              <div className="product-review-body">
                <div className="order-title-row"><strong>{product.title}</strong><Badge tone="warn">{statusLabel(product.status)}</Badge></div>
                <small>{product.category.name} · {product.condition === 'NEW' ? 'Nuevo' : 'Usado'} · {product.seller.sellerProfile?.storeName ?? product.seller.fullName}</small>
                <p>{product.description.slice(0, 180)}…</p>
                <strong className="product-review-price">{money(product.priceCents)}</strong>
                <div className="document-links">
                  {product.videoUrl && <Button variant="secondary" size="sm" onClick={() => openProtectedFile(product.videoUrl!)}>Ver video</Button>}
                  <Button size="sm" onClick={() => { setSelected(product); setApprove(true); }}>Moderar</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Moderar producto" size="md">
        {selected && (
          <div className="form-stack">
            <h3>{selected.title}</h3>
            {selected.videoUrl && <Button variant="secondary" onClick={() => openProtectedFile(selected.videoUrl!)}>Abrir video de verificación</Button>}
            <div className="inspection-decision">
              <button type="button" className={approve ? 'active' : ''} onClick={() => setApprove(true)}>Aprobar y publicar</button>
              <button type="button" className={!approve ? 'active danger' : ''} onClick={() => setApprove(false)}>Rechazar</button>
            </div>
            {!approve && (
              <Field label="Motivo del rechazo" required>
                <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} required />
              </Field>
            )}
            <Button loading={busy} onClick={review} disabled={!approve && reason.trim().length < 5}>Confirmar</Button>
          </div>
        )}
      </Modal>
      <Modal open={Boolean(preview)} onClose={() => setPreview(null)} title="Vista de archivo" size="lg">
        {preview && <img src={preview} alt="" className="preview-media" />}
      </Modal>
    </div>
  );
}

interface AdminSeller {
  id: string;
  storeName: string;
  sellerType: string;
  status: string;
  reviewNotes?: string;
  createdAt: string;
  user: { fullName: string; email: string; phone?: string; kycStatus: string };
  level?: { name: string; commissionBps: number };
}

export function AdminSellersPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminSeller[]>([]);
  const [status, setStatus] = useState('PENDING');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminSeller | null>(null);
  const [approve, setApprove] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const result = await api.get<{ data: AdminSeller[] }>(`/api/v1/admin/sellers?status=${status}`);
      setItems(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status]);

  async function review() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/sellers/${selected.id}/review`, { approve, notes });
      toast(approve ? 'Vendedor aprobado' : 'Solicitud rechazada');
      setSelected(null);
      setNotes('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo revisar', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Comunidad</span><h1>Vendedores</h1><p>Aprueba solicitudes y supervisa niveles de reputación.</p></div>
        <Select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="PENDING">Pendientes</option>
          <option value="ACTIVE">Activos</option>
          <option value="SUSPENDED">Suspendidos</option>
        </Select>
      </div>
      {loading ? <Spinner /> : items.length === 0 ? (
        <EmptyState icon={<Users size={32} />} title="Sin solicitudes" description="No hay vendedores en este estado." />
      ) : (
        <div className="admin-table-card">
          {items.map((seller) => (
            <Card key={seller.id} className="admin-user-row">
              <div className="avatar">{seller.storeName.slice(0, 2).toUpperCase()}</div>
              <div className="admin-user-main">
                <div className="order-title-row"><strong>{seller.storeName}</strong><Badge tone={seller.status === 'ACTIVE' ? 'success' : 'warn'}>{statusLabel(seller.status)}</Badge><Badge tone="neutral">{seller.sellerType}</Badge></div>
                <small>{seller.user.fullName} · {seller.user.email} · KYC {seller.user.kycStatus}</small>
                <div className="order-meta-row"><span>Nivel: {seller.level?.name ?? '—'}</span><span>Comisión: {seller.level ? `${seller.level.commissionBps / 100}%` : '—'}</span><span>Alta: {date(seller.createdAt)}</span></div>
              </div>
              {seller.status === 'PENDING' && <Button size="sm" onClick={() => { setSelected(seller); setApprove(true); }}>Revisar</Button>}
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Revisar solicitud de vendedor" size="sm">
        {selected && (
          <div className="form-stack">
            <p><strong>{selected.storeName}</strong><br /><span className="muted">{selected.user.fullName} · {selected.user.email}</span></p>
            <div className="inspection-decision">
              <button type="button" className={approve ? 'active' : ''} onClick={() => setApprove(true)}>Aprobar</button>
              <button type="button" className={!approve ? 'active danger' : ''} onClick={() => setApprove(false)}>Rechazar</button>
            </div>
            <Field label="Notas" required>
              <Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={review} disabled={notes.trim().length < 5}>Confirmar</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
