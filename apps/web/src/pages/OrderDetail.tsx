import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  MapPin,
  Package,
  QrCode,
  ShieldCheck,
  Star,
  Truck,
  Wallet,
  XCircle,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { Branch, Order } from '../types';
import { date, money, ves, formatRate, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Modal,
  Select,
  Spinner,
  Textarea,
} from '../components/ui';

interface QrResult {
  image: string;
  token: string;
  expiresAt: string;
  branch?: Branch;
}

export default function OrderDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [qr, setQr] = useState<QrResult | null>(null);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrModal, setQrModal] = useState(false);
  const [cancelModal, setCancelModal] = useState(false);
  const [reviewModal, setReviewModal] = useState(false);
  const [reason, setReason] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const result = await api.get<{ data: Order }>(`/api/v1/orders/${id}`);
      setOrder(result.data);
      if (result.data.dropoffBranch) setBranchId(result.data.dropoffBranch.id);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
    if (user?.role === 'SELLER') {
      api
        .get<{ data: Branch[] }>('/api/v1/catalog/branches')
        .then((result) => setBranches(result.data))
        .catch(() => undefined);
    }
  }, [id, user?.role]);

  async function generateQr(purpose: 'BUYER_PICKUP' | 'SELLER_DROP_OFF') {
    setQrLoading(true);
    setQrModal(true);
    try {
      const params = new URLSearchParams({ purpose });
      if (purpose === 'SELLER_DROP_OFF' && branchId) params.set('branchId', branchId);
      const result = await api.get<{ data: QrResult }>(`/api/v1/orders/${id}/qr?${params}`);
      setQr(result.data);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo generar el QR', 'error');
      setQrModal(false);
    } finally {
      setQrLoading(false);
    }
  }

  async function cancel() {
    setBusy(true);
    try {
      await api.post(`/api/v1/orders/${id}/cancel`, { reason });
      toast('Orden cancelada y saldo reembolsado en tu wallet');
      setCancelModal(false);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cancelar', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function sendReview() {
    setBusy(true);
    try {
      await api.post(`/api/v1/orders/${id}/review`, { rating, comment: comment || undefined });
      toast('¡Gracias por calificar al vendedor!');
      setReviewModal(false);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo enviar la calificación', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  if (!order) return <div className="page-pad">Orden no encontrada.</div>;

  const isBuyer = order.buyer?.id === user?.id;
  const isSeller = order.seller?.id === user?.id;
  const canCancel = ['ESCROW_HELD', 'AWAITING_DROPOFF'].includes(order.status);
  const canShowBuyerQr = isBuyer;
  const canShowSellerQr = isSeller && ['ESCROW_HELD', 'AWAITING_DROPOFF'].includes(order.status);

  const isVes = order.paymentCurrency === 'VES';
  const totalLabel = isVes ? ves(order.totalVesCents) : money(order.totalCents);
  const feeLabel = isVes ? ves(order.platformFeeVesCents) : money(order.platformFeeCents);
  const sellerNetLabel = isVes ? ves(order.sellerNetVesCents) : money(order.sellerNetCents);

  return (
    <div className="order-detail-page">
      <button className="back-link" onClick={() => navigate(-1)} type="button">
        <ArrowLeft size={16} /> Volver
      </button>
      <div className="order-detail-head">
        <div>
          <span className="eyebrow">Orden {order.orderNumber}</span>
          <h1>{order.productTitle}</h1>
          <p>
            {date(order.createdAt, true)} · {isSeller ? `Comprador: ${order.buyer?.fullName}` : `Vendedor: ${order.seller?.sellerProfile?.storeName ?? order.seller?.fullName}`}
          </p>
        </div>
        <div className="order-head-right">
          <Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
          <strong>{totalLabel}</strong>
        </div>
      </div>

      <div className="order-detail-grid">
        <div className="order-detail-main">
          <Card className="escrow-status-card">
            <div className="escrow-status-top">
              <span className="escrow-icon"><ShieldCheck size={22} /></span>
              <div>
                <h2>Protección de custodia {isVes ? 'en bolívares' : 'en dólares'}</h2>
                <p>
                  {order.escrowStatus === 'HELD'
                    ? `El pago de ${totalLabel} está retenido y será liberado al vendedor cuando retires el producto.`
                    : order.escrowStatus === 'RELEASED'
                      ? 'Los fondos fueron liberados al vendedor al completarse la entrega.'
                      : order.escrowStatus === 'REFUNDED'
                        ? 'Los fondos fueron reembolsados al comprador.'
                        : 'Aún no hay fondos en custodia para esta orden.'}
                </p>
                {isVes && order.exchangeRate && (
                  <p className="rate-frozen">
                    Tasa BCV congelada: <strong>Bs. {formatRate(Number(order.exchangeRate))} / USD</strong> · el monto en Bs no cambia aunque la tasa oficial varíe.
                  </p>
                )}
              </div>
              <Badge tone={order.escrowStatus === 'HELD' ? 'info' : order.escrowStatus === 'RELEASED' ? 'success' : 'neutral'}>
                {order.escrowStatus}
              </Badge>
            </div>
            <div className="escrow-metrics">
              <div><span>Total custodiado</span><strong>{totalLabel}</strong></div>
              <div><span>Comisión plataforma</span><strong>{feeLabel}</strong></div>
              <div><span>Neto vendedor</span><strong>{sellerNetLabel}</strong></div>
              {isVes && <div><span>Equivalente USD</span><strong>{money(order.totalCents)}</strong></div>}
            </div>
          </Card>

          <Card className="order-progress-card">
            <h2>Progreso del pedido</h2>
            <div className="order-timeline">
              {buildTimeline(order).map((step) => (
                <div key={step.label} className={`timeline-item ${step.done ? 'done' : step.current ? 'current' : ''}`}>
                  <span className="timeline-dot">
                    {step.done ? <CheckCircle2 size={15} /> : <span />}
                  </span>
                  <div>
                    <strong>{step.label}</strong>
                    <small>{step.text}</small>
                  </div>
                </div>
              ))}
            </div>
            {order.trackingEvents && order.trackingEvents.length > 0 && (
              <div className="tracking-events">
                <h3>Seguimiento</h3>
                {order.trackingEvents.map((event) => (
                  <div key={event.id} className="tracking-event">
                    <span className="tracking-dot" />
                    <div>
                      <strong>{event.description}</strong>
                      <small>{event.location ? `${event.location} · ` : ''}{date(event.occurredAt, true)}</small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          {order.inspection && (
            <Card className="inspection-card">
              <div className="card-head">
                <h2>Certificación del aliado</h2>
                <Badge tone={order.inspection.accepted ? 'success' : 'danger'}>
                  {order.inspection.accepted ? 'Aprobada' : 'Rechazada'}
                </Badge>
              </div>
              <div className="inspection-grid">
                <div><span>Coincide con imágenes</span><strong>{order.inspection.matchesImages ? 'Sí' : 'No'}</strong></div>
                <div><span>Presenta daños</span><strong>{order.inspection.hasDamage ? 'Sí' : 'No'}</strong></div>
                <div><span>Condición</span><strong>{order.inspection.isNew ? 'Nuevo' : 'Usado'}</strong></div>
              </div>
              <p className="muted">{order.inspection.conditionNotes}</p>
              {order.inspection.rejectionReason && <Alert tone="danger">{order.inspection.rejectionReason}</Alert>}
            </Card>
          )}

          {order.appeal && (
            <Alert tone="danger" title="Apelación abierta">
              Tu orden está en disputa. Referencia {order.appeal.reference}.{' '}
              <Link to={`/app/appeals/${order.appeal.id}`}>Ver apelación</Link>
            </Alert>
          )}
        </div>

        <aside className="order-detail-side">
          <Card className="order-actions-card">
            <h2>Acciones</h2>
            <div className="order-action-list">
              {canShowSellerQr && (
                <>
                  <Field label="Sucursal de despacho" required>
                    <Select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                      <option value="">Selecciona sucursal</option>
                      {branches.map((branch) => (
                        <option key={branch.id} value={branch.id}>{branch.name} · {branch.city}</option>
                      ))}
                    </Select>
                  </Field>
                  <Button className="btn-block" onClick={() => generateQr('SELLER_DROP_OFF')}>
                    <QrCode size={17} /> Generar QR de despacho
                  </Button>
                </>
              )}
              {canShowBuyerQr && (
                <Button
                  className="btn-block"
                  variant={order.status === 'READY_FOR_PICKUP' ? 'primary' : 'secondary'}
                  onClick={() => generateQr('BUYER_PICKUP')}
                >
                  <QrCode size={17} /> {order.status === 'READY_FOR_PICKUP' ? 'Mostrar QR de retiro' : 'Ver mi QR de retiro'}
                </Button>
              )}
              {order.status === 'COMPLETED' && isBuyer && !order.review && (
                <Button className="btn-block" variant="gold" onClick={() => setReviewModal(true)}>
                  <Star size={17} /> Calificar vendedor
                </Button>
              )}
              {canCancel && (
                <Button className="btn-block" variant="secondary" onClick={() => setCancelModal(true)}>
                  <XCircle size={17} /> Cancelar orden
                </Button>
              )}
              {['DISPUTED', 'INSPECTION_REJECTED', 'READY_FOR_PICKUP', 'IN_TRANSIT'].includes(order.status) && (
                <Link to={`/app/appeals/new?orderId=${order.id}`} className="btn btn-danger btn-block">
                  <AlertTriangle size={17} /> Abrir apelación
                </Link>
              )}
            </div>
          </Card>

          <Card className="order-info-card">
            <h2>Entrega</h2>
            <div className="info-line"><MapPin size={16} /><span><small>Sucursal de retiro</small><strong>{order.pickupBranch?.name}</strong>{order.pickupBranch?.address}</span></div>
            {order.dropoffBranch && <div className="info-line"><Package size={16} /><span><small>Sucursal de despacho</small><strong>{order.dropoffBranch.name}</strong>{order.dropoffBranch.city}</span></div>}
            <div className="info-line"><Truck size={16} /><span><small>Método</small><strong>{order.deliveryMethod === 'SHIPPING' ? 'Envío a sucursal' : 'Retiro en sucursal'}</strong>{order.carrier?.name ?? 'Sin transportadora'}</span></div>
            {order.shipment && <div className="info-line"><Truck size={16} /><span><small>Tracking</small><strong>{order.shipment.trackingNumber}</strong>{order.shipment.status}</span></div>}
            <div className="info-line"><Calendar size={16} /><span><small>Creada</small><strong>{date(order.createdAt, true)}</strong></span></div>
          </Card>

          <Card className="order-info-card">
            <h2>Resumen de pago</h2>
            <div className="summary-lines">
              {isVes ? (
                <>
                  <div><span>Subtotal</span><span>{ves(order.subtotalVesCents)}</span></div>
                  <div><span>Envío</span><span>{ves(order.shippingVesCents)}</span></div>
                  <div><span>Comisión vendedor</span><span>{ves(order.platformFeeVesCents)}</span></div>
                  <div className="total"><span>Total</span><strong>{ves(order.totalVesCents)}</strong></div>
                  <div><span>Equivalente USD</span><span>{money(order.totalCents)}</span></div>
                  <div><span>Tasa congelada</span><span>Bs. {formatRate(Number(order.exchangeRate))} / USD</span></div>
                </>
              ) : (
                <>
                  <div><span>Subtotal</span><span>{money(order.subtotalCents)}</span></div>
                  <div><span>Envío</span><span>{money(order.shippingCents)}</span></div>
                  <div><span>Comisión vendedor</span><span>{money(order.platformFeeCents)}</span></div>
                  <div className="total"><span>Total</span><strong>{money(order.totalCents)}</strong></div>
                </>
              )}
            </div>
          </Card>
        </aside>
      </div>

      <Modal open={qrModal} onClose={() => setQrModal(false)} title="Código QR seguro" size="sm">
        {qrLoading ? (
          <Spinner label="Generando QR cifrado" />
        ) : qr ? (
          <div className="qr-modal-body">
            <div className="qr-frame">
              <img src={qr.image} alt="Código QR de la orden" />
            </div>
            <h3>{qr.branch?.name ?? order.pickupBranch?.name ?? 'CUDMarket'}</h3>
            <p className="muted">
              {order.deliveryMethod === 'PICKUP' ? 'Presenta este código en la sucursal.' : 'Este código se usa para retirar tu pedido.'}
            </p>
            <p className="qr-expiry">Válido hasta {date(qr.expiresAt, true)}</p>
            <div className="qr-actions">
              <a className="btn btn-secondary" href={qr.image} download={`QR-${order.orderNumber}.png`}>
                <Download size={16} /> Descargar
              </a>
              <Button
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(qr.token);
                  toast('Token copiado');
                }}
              >
                <Copy size={16} /> Copiar token
              </Button>
            </div>
            <Alert tone="info">
              No compartas este QR. Es único y está vinculado a tu identidad y a esta orden.
            </Alert>
          </div>
        ) : null}
      </Modal>

      <Modal open={cancelModal} onClose={() => setCancelModal(false)} title="Cancelar orden" size="sm">
        <p>Los fondos retenidos volverán a tu wallet disponible. Esta acción no se puede deshacer.</p>
        <Field label="Motivo de cancelación" required>
          <Textarea rows={3} value={reason} onChange={(event) => setReason(event.target.value)} minLength={5} />
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setCancelModal(false)}>Volver</Button>
          <Button variant="danger" loading={busy} onClick={cancel} disabled={reason.trim().length < 5}>Cancelar orden</Button>
        </div>
      </Modal>

      <Modal open={reviewModal} onClose={() => setReviewModal(false)} title="Calificar al vendedor" size="sm">
        <div className="rating-picker">
          {Array.from({ length: 5 }).map((_, index) => (
            <button key={index} type="button" onClick={() => setRating(index + 1)} className={index < rating ? 'active' : ''}>
              <Star size={30} fill={index < rating ? 'currentColor' : 'none'} />
            </button>
          ))}
        </div>
        <Field label="Comentario (opcional)">
          <Textarea rows={4} value={comment} maxLength={1500} onChange={(event) => setComment(event.target.value)} />
        </Field>
        <div className="modal-actions">
          <Button variant="secondary" onClick={() => setReviewModal(false)}>Cancelar</Button>
          <Button variant="gold" loading={busy} onClick={sendReview}>Enviar calificación</Button>
        </div>
      </Modal>
    </div>
  );
}

function buildTimeline(order: Order) {
  const steps = [
    { key: 'ESCROW_HELD', label: 'Pago en custodia', text: 'El dinero está protegido por CUDMarket.' },
    { key: 'AWAITING_DROPOFF', label: 'Despacho del vendedor', text: 'El vendedor lleva el producto a la sucursal.' },
    { key: 'IN_INSPECTION', label: 'Inspección del aliado', text: 'Se verifica que el producto coincida con el anuncio.' },
    { key: 'IN_TRANSIT', label: 'En tránsito', text: 'El producto viaja a la sucursal de retiro.' },
    { key: 'READY_FOR_PICKUP', label: 'Listo para retiro', text: 'Presenta tu QR en la sucursal.' },
    { key: 'COMPLETED', label: 'Entrega completada', text: 'El vendedor recibe su pago.' },
  ];
  const rank: Record<string, number> = {
    ESCROW_HELD: 0,
    AWAITING_DROPOFF: 1,
    IN_INSPECTION: 2,
    INSPECTION_REJECTED: 2,
    IN_TRANSIT: 3,
    READY_FOR_PICKUP: 4,
    COMPLETED: 5,
    DISPUTED: 2,
    REFUNDED: 5,
    CANCELLED: 5,
  };
  const currentRank = rank[order.status] ?? 0;
  if (order.deliveryMethod === 'PICKUP') {
    return steps.filter((step) => step.key !== 'IN_TRANSIT').map((step) => {
      const stepRank = rank[step.key];
      return { label: step.label, text: step.text, done: stepRank < currentRank || order.status === 'COMPLETED', current: stepRank === currentRank && order.status !== 'COMPLETED' };
    });
  }
  return steps.map((step) => {
    const stepRank = rank[step.key];
    return { label: step.label, text: step.text, done: stepRank < currentRank || order.status === 'COMPLETED', current: stepRank === currentRank && order.status !== 'COMPLETED' };
  });
}
