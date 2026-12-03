import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MapPin, Package, ScanLine, Truck } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Order } from '../types';
import { date, money, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../lib/format';
import { Badge, Button, Card, Field, Input, Select, Spinner, Textarea } from '../components/ui';

export default function PartnerOrderDetailPage() {
  const { id } = useParams();
  const { toast } = useToast();
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [tracking, setTracking] = useState({ status: 'IN_TRANSIT', description: '', location: '', trackingNumber: '' });
  const [saving, setSaving] = useState(false);

  async function load() {
    try {
      const result = await api.get<{ data: Order }>(`/api/v1/partner/orders/${id}`);
      setOrder(result.data);
      setTracking((prev) => ({ ...prev, trackingNumber: result.data.shipment?.trackingNumber ?? '' }));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function addTracking(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/v1/partner/tracking', { orderId: id, ...tracking });
      toast('Evento de tracking registrado');
      setTracking((prev) => ({ ...prev, description: '', location: '' }));
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo registrar el tracking', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  if (!order) return <div className="page-pad">Orden no encontrada.</div>;

  return (
    <div>
      <Link to="/app/partner/orders" className="back-link"><ArrowLeft size={16} /> Volver a órdenes</Link>
      <div className="order-detail-head">
        <div>
          <span className="eyebrow">{order.orderNumber}</span>
          <h1>{order.productTitle}</h1>
          <p>{date(order.createdAt, true)} · {order.buyer?.fullName}</p>
        </div>
        <Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
      </div>
      <div className="order-detail-grid">
        <div className="order-detail-main">
          <Card>
            <h2>Datos operativos</h2>
            <div className="scan-data-grid">
              <div><span>Comprador</span><strong>{order.buyer?.fullName}</strong></div>
              <div><span>Teléfono</span><strong>{order.buyer?.phone ?? '—'}</strong></div>
              <div><span>Entrega</span><strong>{order.deliveryMethod === 'SHIPPING' ? 'Envío a sucursal' : 'Retiro en sucursal'}</strong></div>
              <div><span>Sucursal de retiro</span><strong>{order.pickupBranch?.name}</strong></div>
              <div><span>Sucursal de despacho</span><strong>{order.dropoffBranch?.name ?? 'Pendiente'}</strong></div>
              <div><span>Total custodiado</span><strong>{money(order.totalCents)}</strong></div>
            </div>
            {order.buyerNotes && <p className="muted">Notas del comprador: {order.buyerNotes}</p>}
            <div className="button-row">
              <Link to="/app/partner/scan" className="btn btn-primary"><ScanLine size={16} /> Ir al escáner</Link>
            </div>
          </Card>

          {order.inspection && (
            <Card>
              <div className="card-head"><h2>Inspección registrada</h2><Badge tone={order.inspection.accepted ? 'success' : 'danger'}>{order.inspection.accepted ? 'Aprobada' : 'Rechazada'}</Badge></div>
              <div className="inspection-grid">
                <div><span>Coincide con imágenes</span><strong>{order.inspection.matchesImages ? 'Sí' : 'No'}</strong></div>
                <div><span>Daños</span><strong>{order.inspection.hasDamage ? 'Sí' : 'No'}</strong></div>
                <div><span>Condición</span><strong>{order.inspection.isNew ? 'Nuevo' : 'Usado'}</strong></div>
              </div>
              <p>{order.inspection.conditionNotes}</p>
            </Card>
          )}

          {order.shipment && ['IN_TRANSIT', 'READY_FOR_PICKUP'].includes(order.status) && (
            <Card>
              <h2>Actualizar tracking</h2>
              <p className="muted">Tracking actual: {order.shipment.trackingNumber} · {order.shipment.status}</p>
              <form onSubmit={addTracking} className="form-stack">
                <div className="field-grid">
                  <Field label="Estado" required>
                    <Select value={tracking.status} onChange={(event) => setTracking({ ...tracking, status: event.target.value })}>
                      <option value="PICKED_UP">Recogido</option>
                      <option value="IN_TRANSIT">En tránsito</option>
                      <option value="OUT_FOR_DELIVERY">En reparto</option>
                      <option value="DELIVERED">Entregado en sucursal</option>
                      <option value="FAILED">Incidencia</option>
                    </Select>
                  </Field>
                  <Field label="Ubicación">
                    <Input value={tracking.location} onChange={(event) => setTracking({ ...tracking, location: event.target.value })} />
                  </Field>
                </div>
                <Field label="Descripción" required>
                  <Textarea rows={2} value={tracking.description} onChange={(event) => setTracking({ ...tracking, description: event.target.value })} required />
                </Field>
                <Button type="submit" loading={saving}><Truck size={16} /> Registrar evento</Button>
              </form>
            </Card>
          )}
        </div>
        <aside>
          <Card>
            <h2>Historial</h2>
            <div className="order-timeline compact">
              {(order.history ?? []).map((event) => (
                <div key={event.id} className="timeline-item done">
                  <span className="timeline-dot"><CheckCircle2 size={13} /></span>
                  <div><strong>{ORDER_STATUS_LABELS[event.toStatus] ?? event.toStatus}</strong><small>{event.note} · {date(event.createdAt, true)}</small></div>
                </div>
              ))}
            </div>
          </Card>
          <Card>
            <h2>Sucursales</h2>
            <div className="info-line"><MapPin size={16} /><span><small>Retiro</small><strong>{order.pickupBranch?.name}</strong>{order.pickupBranch?.address}</span></div>
            {order.dropoffBranch && <div className="info-line"><Package size={16} /><span><small>Despacho</small><strong>{order.dropoffBranch.name}</strong>{order.dropoffBranch.address}</span></div>}
          </Card>
        </aside>
      </div>
    </div>
  );
}
