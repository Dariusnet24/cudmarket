import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { MapPin, Package, ScanLine, Truck } from 'lucide-react';
import { api } from '../lib/api';
import type { Order } from '../types';
import { date, money, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../lib/format';
import { Badge, EmptyState, Spinner, Tabs } from '../components/ui';

const TABS = [
  { value: '', label: 'Todas' },
  { value: 'AWAITING_DROPOFF', label: 'Por recibir' },
  { value: 'IN_INSPECTION', label: 'En inspección' },
  { value: 'IN_TRANSIT', label: 'En tránsito' },
  { value: 'READY_FOR_PICKUP', label: 'Para retiro' },
  { value: 'COMPLETED', label: 'Completadas' },
];

export default function PartnerOrdersPage() {
  const [params, setParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const status = params.get('status') || '';

  useEffect(() => {
    setLoading(true);
    const search = new URLSearchParams({ pageSize: '50' });
    if (status) search.set('status', status);
    api
      .get<{ data: Order[] }>(`/api/v1/partner/orders?${search}`)
      .then((result) => setOrders(result.data))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [status]);

  function changeStatus(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set('status', value);
    else next.delete('status');
    setParams(next);
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Operaciones</span>
          <h1>Órdenes de mis sucursales</h1>
          <p>Pedidos que se despachan o retiran en tus sucursales aliadas.</p>
        </div>
        <Link to="/app/partner/scan" className="btn btn-primary"><ScanLine size={17} /> Escanear QR</Link>
      </div>
      <div className="list-toolbar"><Tabs items={TABS} value={status} onChange={changeStatus} /></div>
      {loading ? (
        <Spinner />
      ) : orders.length === 0 ? (
        <EmptyState icon={<Package size={32} />} title="Sin órdenes en este estado" description="Las operaciones aparecerán aquí cuando los clientes compren con tu sucursal." />
      ) : (
        <div className="orders-list">
          {orders.map((order) => (
            <Link to={`/app/partner/orders/${order.id}`} key={order.id} className="order-row">
              <div className="order-thumb">
                {order.productImageUrl ? <img src={order.productImageUrl} alt="" /> : <Package size={24} />}
              </div>
              <div className="order-main">
                <div className="order-title-row">
                  <strong>{order.productTitle}</strong>
                  <Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
                </div>
                <small>{order.orderNumber} · {date(order.createdAt, true)} · {order.buyer?.fullName}</small>
                <div className="order-meta-row">
                  <span><MapPin size={13} /> Retiro: {order.pickupBranch?.name}</span>
                  {order.dropoffBranch && <span>Despacho: {order.dropoffBranch.name}</span>}
                  <span><Truck size={13} /> {order.deliveryMethod === 'SHIPPING' ? order.carrier?.name ?? 'Envío' : 'Retiro'}</span>
                </div>
              </div>
              <div className="order-total">
                <strong>{money(order.totalCents)}</strong>
                <span>custodia</span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
