import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Ban, CheckCircle2, Package, Search, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import type { Order } from '../../types';
import { date, money, ves, formatRate, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../../lib/format';
import { Alert, Badge, Button, Card, Field, Input, Modal, Spinner, Textarea } from '../../components/ui';

interface AdminOrder extends Order {
  escrowStatus: string;
  buyer: { id: string; fullName: string; email: string; phone?: string; kycStatus?: string };
  seller: { id: string; fullName: string; email: string; phone?: string };
  product?: { id: string; description: string; images?: Array<{ url: string }> };
  shipment?: any;
  inspection?: any;
  history?: any[];
  trackingEvents?: any[];
}

export function AdminOrdersPage() {
  const [orders, setOrders] = useState<AdminOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ pageSize: '50' });
    if (status) params.set('status', status);
    if (q) params.set('q', q);
    const timer = window.setTimeout(() => {
      api
        .get<{ data: AdminOrder[] }>(`/api/v1/admin/orders?${params}`)
        .then((result) => setOrders(result.data))
        .catch(() => setOrders([]))
        .finally(() => setLoading(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [status, q]);

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Operación</span><h1>Órdenes</h1><p>Supervisa todas las órdenes, escrows y entregas de la plataforma.</p></div>
        <Badge tone="info">{orders.length} en vista</Badge>
      </div>
      <div className="list-toolbar">
        <select className="input" value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">Todos los estados</option>
          {Object.entries(ORDER_STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
        <div className="toolbar-search"><Search size={16} /><Input placeholder="Buscar por orden o producto" value={q} onChange={(event) => setQ(event.target.value)} /></div>
      </div>
      {loading ? <Spinner /> : (
        <div className="orders-list">
          {orders.map((order) => (
            <Link to={`/app/admin/orders/${order.id}`} key={order.id} className="order-row">
              <div className="order-thumb"><Package size={22} /></div>
              <div className="order-main">
                <div className="order-title-row"><strong>{order.productTitle}</strong><Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>{ORDER_STATUS_LABELS[order.status]}</Badge></div>
                <small>{order.orderNumber} · {date(order.createdAt, true)} · {order.buyer.fullName} → {order.seller.fullName}</small>
                <div className="order-meta-row">
                  <span>Escrow: {order.escrowStatus}</span>
                  <span>{order.pickupBranch?.name}</span>
                  <span>{order.deliveryMethod === 'SHIPPING' ? 'Envío' : 'Retiro'}</span>
                </div>
              </div>
              <div className="order-total"><strong>{order.paymentCurrency === 'VES' ? ves(order.totalVesCents) : money(order.totalCents)}</strong><ArrowRight size={16} /></div>
            </Link>
          ))}
          {orders.length === 0 && <p className="muted">Sin órdenes con esos filtros.</p>}
        </div>
      )}
    </div>
  );
}

export function AdminOrderDetailPage() {
  const { id } = useParams();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [order, setOrder] = useState<AdminOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'refund' | 'release' | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const result = await api.get<{ data: AdminOrder }>(`/api/v1/admin/orders/${id}`);
      setOrder(result.data);
    } catch {
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function action() {
    if (!order) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/orders/${order.id}/${modal}`, { reason });
      toast(modal === 'refund' ? 'Orden reembolsada' : 'Fondos liberados al vendedor');
      setModal(null);
      setReason('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo procesar', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  if (!order) return <div className="page-pad">Orden no encontrada.</div>;

  return (
    <div>
      <button className="back-link" type="button" onClick={() => navigate(-1)}><ArrowLeft size={16} /> Volver</button>
      <div className="order-detail-head">
        <div><span className="eyebrow">{order.orderNumber}</span><h1>{order.productTitle}</h1><p>{date(order.createdAt, true)}</p></div>
        <div className="order-head-right"><Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>{ORDER_STATUS_LABELS[order.status]}</Badge><strong>{order.paymentCurrency === 'VES' ? ves(order.totalVesCents) : money(order.totalCents)}</strong></div>
      </div>
      <div className="order-detail-grid">
        <div className="order-detail-main">
          <Card>
            <h2>Partes de la orden</h2>
            <div className="scan-data-grid">
              <div><span>Comprador</span><strong>{order.buyer.fullName}</strong>{order.buyer.email} · {order.buyer.phone ?? 'sin teléfono'} · KYC {order.buyer.kycStatus}</div>
              <div><span>Vendedor</span><strong>{order.seller.fullName}</strong>{order.seller.email} · {order.seller.phone ?? 'sin teléfono'}</div>
              <div><span>Escrow</span><strong>{order.escrowStatus}</strong></div>
              <div><span>Sucursal retiro</span><strong>{order.pickupBranch?.name}</strong>{order.pickupBranch?.address}</div>
              <div><span>Sucursal despacho</span><strong>{order.dropoffBranch?.name ?? '—'}</strong></div>
              <div><span>Tracking</span><strong>{order.shipment?.trackingNumber ?? order.trackingCode ?? '—'}</strong></div>
            </div>
          </Card>
          <Card>
            <h2>Desglose financiero</h2>
            <div className="summary-lines">
              {order.paymentCurrency === 'VES' ? (
                <>
                  <div><span>Subtotal</span><span>{ves(order.subtotalVesCents)}</span></div>
                  <div><span>Envío</span><span>{ves(order.shippingVesCents)}</span></div>
                  <div><span>Comisión ({(order.commissionBps / 100).toFixed(2)}%)</span><span>{ves(order.platformFeeVesCents)}</span></div>
                  <div><span>Neto vendedor</span><span>{ves(order.sellerNetVesCents)}</span></div>
                  <div className="total"><span>Total custodiado en Bs</span><strong>{ves(order.totalVesCents)}</strong></div>
                  <div><span>Equivalente USD</span><span>{money(order.totalCents)}</span></div>
                  <div><span>Tasa congelada</span><span>Bs. {formatRate(Number(order.exchangeRate))} / USD</span></div>
                </>
              ) : (
                <>
                  <div><span>Subtotal</span><span>{money(order.subtotalCents)}</span></div>
                  <div><span>Envío</span><span>{money(order.shippingCents)}</span></div>
                  <div><span>Comisión ({(order.commissionBps / 100).toFixed(2)}%)</span><span>{money(order.platformFeeCents)}</span></div>
                  <div><span>Neto vendedor</span><span>{money(order.sellerNetCents)}</span></div>
                  <div className="total"><span>Total custodiado</span><strong>{money(order.totalCents)}</strong></div>
                </>
              )}
            </div>
          </Card>
          {order.inspection && (
            <Card>
              <h2>Inspección</h2>
              <div className="inspection-grid">
                <div><span>Coincide</span><strong>{order.inspection.matchesImages ? 'Sí' : 'No'}</strong></div>
                <div><span>Daños</span><strong>{order.inspection.hasDamage ? 'Sí' : 'No'}</strong></div>
                <div><span>Condición</span><strong>{order.inspection.isNew ? 'Nuevo' : 'Usado'}</strong></div>
              </div>
              <p>{order.inspection.conditionNotes}</p>
            </Card>
          )}
          <Card>
            <h2>Historial</h2>
            <div className="order-timeline compact">
              {(order.history ?? []).map((event: any) => (
                <div key={event.id} className="timeline-item done">
                  <span className="timeline-dot"><CheckCircle2 size={13} /></span>
                  <div><strong>{ORDER_STATUS_LABELS[event.toStatus] ?? event.toStatus}</strong><small>{event.note} · {date(event.createdAt, true)}</small></div>
                </div>
              ))}
            </div>
          </Card>
        </div>
        <aside>
          <Card>
            <h2>Acciones administrativas</h2>
            <div className="order-action-list">
              {order.escrowStatus === 'HELD' && (
                <>
                  <Button variant="danger" onClick={() => setModal('refund')}><Ban size={16} /> Reembolsar al comprador</Button>
                  <Button variant="secondary" onClick={() => setModal('release')}><ShieldCheck size={16} /> Liberar al vendedor</Button>
                </>
              )}
              {order.appeal && <Link to="/app/admin/appeals" className="btn btn-secondary">Ver apelación asociada</Link>}
            </div>
            <p className="muted">Toda acción financiera queda registrada en auditoría.</p>
          </Card>
        </aside>
      </div>

      <Modal open={Boolean(modal)} onClose={() => setModal(null)} title={modal === 'refund' ? 'Reembolsar orden' : 'Liberar fondos'} size="md">
        <Alert tone={modal === 'refund' ? 'danger' : 'warn'}>
          {modal === 'refund'
            ? 'El monto total volverá al comprador y la orden quedará reembolsada. Esta acción es irreversible.'
            : 'Los fondos se liberarán al vendedor y la orden se marcará como completada. Esta acción es irreversible.'}
        </Alert>
        <Field label="Motivo / justificación" required>
          <Textarea rows={4} value={reason} onChange={(event) => setReason(event.target.value)} required />
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setModal(null)}>Cancelar</Button>
          <Button variant={modal === 'refund' ? 'danger' : 'primary'} loading={busy} onClick={action} disabled={reason.trim().length < 5}>
            Confirmar
          </Button>
        </div>
      </Modal>
    </div>
  );
}
