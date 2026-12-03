import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowRight, Package, Search, ShoppingBag, Store } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Order } from '../types';
import { date, money, ves, ORDER_STATUS_LABELS, ORDER_STATUS_TONE } from '../lib/format';
import { Badge, EmptyState, Input, Spinner, Tabs } from '../components/ui';

const BUYER_TABS = [
  { value: '', label: 'Todas' },
  { value: 'ESCROW_HELD', label: 'En custodia' },
  { value: 'READY_FOR_PICKUP', label: 'Listas para retiro' },
  { value: 'IN_TRANSIT', label: 'En tránsito' },
  { value: 'COMPLETED', label: 'Completadas' },
  { value: 'DISPUTED', label: 'En disputa' },
];

export default function OrdersPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const role = user?.role === 'SELLER' && params.get('role') !== 'buyer' ? 'seller' : 'buyer';
  const status = params.get('status') || '';
  const isSeller = role === 'seller';

  useEffect(() => {
    setLoading(true);
    const search = new URLSearchParams({ role, pageSize: '50' });
    if (status) search.set('status', status);
    api
      .get<{ data: Order[] }>(`/api/v1/orders?${search}`)
      .then((result) => setOrders(result.data))
      .catch(() => setOrders([]))
      .finally(() => setLoading(false));
  }, [role, status]);

  const filtered = useMemo(
    () =>
      orders.filter((order) =>
        query
          ? `${order.productTitle} ${order.orderNumber} ${order.buyer?.fullName ?? ''}`
              .toLowerCase()
              .includes(query.toLowerCase())
          : true,
      ),
    [orders, query],
  );

  function setStatus(value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set('status', value);
    else next.delete('status');
    setParams(next);
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">{isSeller ? 'Ventas' : 'Compras'}</span>
          <h1>{isSeller ? 'Mis ventas' : 'Mis compras'}</h1>
          <p>{isSeller ? 'Gestiona despachos, inspecciones y entregas.' : 'Sigue tus pedidos y retira con tu QR único.'}</p>
        </div>
        {user?.role === 'SELLER' && (
          <Link to={`/app/orders?role=${isSeller ? 'buyer' : 'seller'}`} className="btn btn-secondary">
            <Store size={16} /> Ver {isSeller ? 'mis compras' : 'mis ventas'}
          </Link>
        )}
      </div>
      <div className="list-toolbar">
        <Tabs items={BUYER_TABS} value={status} onChange={setStatus} />
        <div className="toolbar-search">
          <Search size={16} />
          <Input placeholder="Buscar por producto u orden" value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
      </div>
      {loading ? (
        <Spinner />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Package size={32} />}
          title={isSeller ? 'No tienes ventas en este estado' : 'No tienes compras en este estado'}
          description={isSeller ? 'Cuando alguien compre tus productos aparecerán aquí.' : 'Explora el marketplace y compra con custodia.'}
          action={!isSeller ? <Link to="/marketplace" className="btn btn-primary"><ShoppingBag size={16} /> Explorar</Link> : undefined}
        />
      ) : (
        <div className="orders-list">
          {filtered.map((order) => (
            <Link to={`/app/orders/${order.id}`} key={order.id} className="order-row">
              <div className="order-thumb">
                {order.productImageUrl ? <img src={order.productImageUrl} alt="" /> : <Package size={24} />}
              </div>
              <div className="order-main">
                <div className="order-title-row">
                  <strong>{order.productTitle}</strong>
                  <Badge tone={ORDER_STATUS_TONE[order.status] as never ?? 'info'}>
                    {ORDER_STATUS_LABELS[order.status] ?? order.status}
                  </Badge>
                </div>
                <small>{order.orderNumber} · {date(order.createdAt, true)} · {order.quantity} unidad(es)</small>
                <div className="order-meta-row">
                  <span>{isSeller ? `Comprador: ${order.buyer?.fullName}` : `Vendedor: ${order.seller?.sellerProfile?.storeName ?? order.seller?.fullName}`}</span>
                  <span>{order.pickupBranch?.name} · {order.pickupBranch?.city}</span>
                  <span>{order.deliveryMethod === 'SHIPPING' ? 'Envío' : 'Retiro'}</span>
                </div>
              </div>
              <div className="order-total">
                <strong>{order.paymentCurrency === 'VES' ? ves(isSeller ? order.sellerNetVesCents : order.totalVesCents) : money(isSeller ? order.sellerNetCents : order.totalCents)}</strong>
                <span>{isSeller ? 'neto' : 'total'}</span>
                <ArrowRight size={17} />
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
