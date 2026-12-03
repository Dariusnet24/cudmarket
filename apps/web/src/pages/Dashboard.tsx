import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  Banknote,
  CircleDollarSign,
  Clock,
  Package,
  Plus,
  QrCode,
  ScanLine,
  ShieldCheck,
  ShoppingBag,
  Store,
  Users,
  Wallet,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import type { Order, Product } from '../types';
import { money, ves, ORDER_STATUS_LABELS, date, statusLabel, usdToVesCents } from '../lib/format';
import { useRate } from '../lib/rate';
import { Badge, Button, Card, EmptyState, Spinner, StatCard } from '../components/ui';

export default function DashboardPage() {
  const { user } = useAuth();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    if (!user) return;
    setLoading(true);
    const endpoint =
      user.role === 'PARTNER'
        ? '/api/v1/partner/dashboard'
        : user.role === 'MASTER' || user.role === 'SUBADMIN'
          ? '/api/v1/admin/dashboard'
          : null;
    if (endpoint) {
      api
        .get<{ data: any }>(endpoint)
        .then((result) => setData(result.data))
        .finally(() => setLoading(false));
      return;
    }
    if (user.role === 'SELLER') {
      Promise.all([
        api.get<{ data: Order[] }>('/api/v1/orders?role=seller&pageSize=6'),
        api.get<{ data: Product[] }>('/api/v1/seller/products'),
        api.get<{ data: { wallet: any; recent: any[] } }>('/api/v1/wallet'),
      ])
        .then(([orders, products, wallet]) =>
          setData({ orders: orders.data, products: products.data, wallet: wallet.data }),
        )
        .finally(() => setLoading(false));
      return;
    }
    Promise.all([
      api.get<{ data: Order[] }>('/api/v1/orders?pageSize=6'),
      api.get<{ data: { wallet: any; recent: any[] } }>('/api/v1/wallet'),
      api.get<{ data: Array<unknown> }>('/api/v1/users/agencies'),
    ])
      .then(([orders, wallet, agencies]) =>
        setData({ orders: orders.data, wallet: wallet.data, agencies: agencies.data }),
      )
      .finally(() => setLoading(false));
  }, [user]);

  if (!user) return null;
  if (loading) return <div className="page-pad"><Spinner /></div>;

  if (user.role === 'MASTER' || user.role === 'SUBADMIN') {
    return <AdminDashboard data={data} />;
  }
  if (user.role === 'PARTNER') {
    return <PartnerDashboard data={data} />;
  }
  if (user.role === 'SELLER') {
    return <SellerDashboard data={data} user={user} />;
  }
  return <BuyerDashboard data={data} user={user} />;
}

function BuyerDashboard({ data, user }: { data: any; user: any }) {
  const wallet = data?.wallet?.wallet;
  const vesWallet = data?.wallet?.vesWallet;
  const orders: Order[] = data?.orders ?? [];
  const { rate } = useRate();
  return (
    <div>
      <div className="dashboard-greeting">
        <div>
          <span className="eyebrow">Tu panel de cliente</span>
          <h1>Hola, {user.fullName.split(' ')[0]} 👋</h1>
          <p>Estas son tus compras protegidas y el estado de tu wallet.</p>
        </div>
        <div className="dashboard-actions">
          <Link to="/marketplace" className="btn btn-primary"><ShoppingBag size={17} /> Explorar productos</Link>
          <Link to="/app/kyc" className="btn btn-secondary"><ShieldCheck size={17} /> KYC</Link>
        </div>
      </div>
      {user.kycStatus !== 'APPROVED' && (
        <Card className="kyc-banner">
          <div className="kyc-banner-icon"><ShieldCheck size={24} /></div>
          <div>
            <h3>Completa tu verificación KYC</h3>
            <p>Necesitas el KYC aprobado para comprar con custodia y retirar pedidos.</p>
          </div>
          <Link to="/app/kyc" className="btn btn-primary">Verificar ahora</Link>
        </Card>
      )}
      <div className="stats-grid stats-grid-4">
        <StatCard label="Saldo disponible USD" value={money(wallet?.availableCents)} icon={<Wallet size={19} />} tone="gold" hint={rate ? `≈ ${ves(usdToVesCents(wallet?.availableCents, rate.rate))}` : 'Para compras'} />
        <StatCard label="Saldo disponible Bs" value={ves(vesWallet?.availableCents)} icon={<Wallet size={19} />} tone="green" hint="Para compras pagadas en Bs" />
        <StatCard label="En custodia USD" value={money(wallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Pedidos activos" />
        <StatCard label="En custodia Bs" value={ves(vesWallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Pedidos en bolívares" />
      </div>
      <div className="dashboard-grid">
        <Card className="dashboard-main-card">
          <div className="card-head">
            <h2>Últimas compras</h2>
            <Link to="/app/orders" className="text-link">Ver todas <ArrowRight size={15} /></Link>
          </div>
          {orders.length === 0 ? (
            <EmptyState
              icon={<ShoppingBag size={30} />}
              title="Aún no tienes compras"
              description="Explora el marketplace y compra con custodia."
              action={<Link to="/marketplace" className="btn btn-primary">Explorar</Link>}
            />
          ) : (
            <div className="mini-order-list">
              {orders.map((order) => (
                <Link to={`/app/orders/${order.id}`} key={order.id} className="mini-order">
                  <div className="mini-order-img">
                    {order.productImageUrl ? <img src={order.productImageUrl} alt="" /> : <Package size={20} />}
                  </div>
                  <div>
                    <strong>{order.productTitle}</strong>
                    <small>{order.orderNumber} · {date(order.createdAt)}</small>
                  </div>
                  <div className="mini-order-right">
                    <span>{money(order.totalCents)}</span>
                    <Badge tone={order.status === 'COMPLETED' ? 'success' : order.status === 'READY_FOR_PICKUP' ? 'gold' : 'info'}>
                      {ORDER_STATUS_LABELS[order.status] ?? order.status}
                    </Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card className="dashboard-side-card">
          <h2>Acciones rápidas</h2>
          <div className="quick-actions">
            <Link to="/app/orders"><Package size={18} /> Ver mis compras</Link>
            <Link to="/app/agencies"><Store size={18} /> Gestionar agencias</Link>
            <Link to="/app/wallet"><Wallet size={18} /> Mi wallet</Link>
            <Link to="/app/kyc"><ShieldCheck size={18} /> Verificación KYC</Link>
            <Link to="/app/appeals"><Clock size={18} /> Abrir apelación</Link>
          </div>
          <div className="trust-mini">
            <ShieldCheck size={18} />
            <p>Tu dinero está protegido en custodia hasta que retiras el producto.</p>
          </div>
        </Card>
      </div>
    </div>
  );
}

function SellerDashboard({ data, user }: { data: any; user: any }) {
  const wallet = data?.wallet?.wallet;
  const vesWallet = data?.wallet?.vesWallet;
  const orders: Order[] = data?.orders ?? [];
  const { rate } = useRate();
  const products: Product[] = data?.products ?? [];
  const active = products.filter((product) => product.status === 'ACTIVE').length;
  const pending = products.filter((product) => product.status === 'PENDING_REVIEW').length;
  const seller = user.sellerProfile;
  return (
    <div>
      <div className="dashboard-greeting">
        <div>
          <span className="eyebrow">Tu panel de vendedor</span>
          <h1>Hola, {user.fullName.split(' ')[0]} 👋</h1>
          <p>{seller?.storeName} · {seller?.level?.name ?? 'Sin nivel'} · comisión {seller?.level ? `${seller.level.commissionBps / 100}%` : '—'}</p>
        </div>
        <div className="dashboard-actions">
          <Link to="/app/seller/products/new" className="btn btn-primary"><Plus size={17} /> Publicar producto</Link>
        </div>
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="Retirable USD" value={money(wallet?.withdrawableCents)} icon={<Banknote size={19} />} tone="gold" hint="Ganancias de ventas USD" />
        <StatCard label="Retirable Bs" value={ves(vesWallet?.withdrawableCents)} icon={<Banknote size={19} />} tone="green" hint="Ganancias de ventas en Bs" />
        <StatCard label="En custodia" value={money(wallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Ventas USD en proceso" />
        <StatCard label="Ventas completadas" value={seller?.completedOrders ?? 0} icon={<BadgeCheck size={19} />} tone="green" hint={`${seller?.ratingAvg?.toFixed(1) ?? '—'} ★`} />
      </div>
      <div className="dashboard-grid">
        <Card className="dashboard-main-card">
          <div className="card-head">
            <h2>Últimas ventas</h2>
            <Link to="/app/orders?role=seller" className="text-link">Ver todas <ArrowRight size={15} /></Link>
          </div>
          {orders.length === 0 ? (
            <EmptyState icon={<Store size={30} />} title="Aún no tienes ventas" description="Publica tu primer producto y comienza a vender con custodia." action={<Link className="btn btn-primary" to="/app/seller/products/new">Publicar producto</Link>} />
          ) : (
            <div className="mini-order-list">
              {orders.map((order) => (
                <Link to={`/app/orders/${order.id}`} key={order.id} className="mini-order">
                  <div className="mini-order-img">{order.productImageUrl ? <img src={order.productImageUrl} alt="" /> : <Package size={20} />}</div>
                  <div><strong>{order.productTitle}</strong><small>{order.orderNumber} · {date(order.createdAt)}</small></div>
                  <div className="mini-order-right">
                    <span>{money(order.sellerNetCents)}</span>
                    <Badge tone={order.status === 'COMPLETED' ? 'success' : 'info'}>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Card>
        <Card className="dashboard-side-card">
          <h2>Tu nivel</h2>
          <div className="seller-level-panel">
            <span className="level-medal" style={{ borderColor: seller?.level?.color }}>
              {seller?.level?.badge?.[0] ?? 'B'}
            </span>
            <div>
              <strong>{seller?.level?.name ?? 'Bronce'}</strong>
              <p>{seller?.level?.benefits ?? 'Completa ventas para subir de nivel.'}</p>
            </div>
          </div>
          <div className="quick-actions">
            <Link to="/app/seller/products"><Store size={18} /> Gestionar productos</Link>
            <Link to="/app/orders?role=seller"><Package size={18} /> Ventas y despachos</Link>
            <Link to="/app/wallet"><Wallet size={18} /> Wallet y retiros</Link>
            <Link to="/app/appeals"><Clock size={18} /> Apelaciones</Link>
          </div>
        </Card>
      </div>
    </div>
  );
}

function PartnerDashboard({ data }: { data: any }) {
  const metrics = data?.metrics ?? {};
  const recent: Order[] = data?.recent ?? [];
  return (
    <div>
      <div className="dashboard-greeting">
        <div>
          <span className="eyebrow">Panel operativo de aliado</span>
          <h1>Centro de operaciones</h1>
          <p>Inspecciona productos, despacha envíos y entrega pedidos con QR.</p>
        </div>
        <div className="dashboard-actions">
          <Link to="/app/partner/scan" className="btn btn-primary"><ScanLine size={17} /> Escanear QR</Link>
        </div>
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="Por recibir" value={metrics.pending ?? 0} icon={<Package size={19} />} tone="blue" hint="Esperando despacho" />
        <StatCard label="En inspección" value={metrics.inspection ?? 0} icon={<ScanLine size={19} />} tone="gold" hint="Requieren certificación" />
        <StatCard label="Listos para retiro" value={metrics.ready ?? 0} icon={<QrCode size={19} />} tone="green" hint="Escanea QR del comprador" />
        <StatCard label="Completados" value={metrics.completed ?? 0} icon={<BadgeCheck size={19} />} hint={`${metrics.branches ?? 0} sucursales`} />
      </div>
      <Card className="dashboard-main-card">
        <div className="card-head">
          <h2>Operaciones recientes</h2>
          <Link to="/app/partner/orders" className="text-link">Ver todas <ArrowRight size={15} /></Link>
        </div>
        {recent.length === 0 ? (
          <EmptyState icon={<ScanLine size={30} />} title="Sin operaciones todavía" description="Escanea un QR para comenzar." />
        ) : (
          <div className="mini-order-list">
            {recent.map((order) => (
              <Link to={`/app/partner/orders/${order.id}`} key={order.id} className="mini-order">
                <div className="mini-order-img"><Package size={20} /></div>
                <div><strong>{order.productTitle}</strong><small>{order.orderNumber} · {order.buyer?.fullName}</small></div>
                <div className="mini-order-right">
                  <Badge tone={order.status === 'READY_FOR_PICKUP' ? 'success' : 'info'}>{ORDER_STATUS_LABELS[order.status] ?? order.status}</Badge>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function AdminDashboard({ data }: { data: any }) {
  const metrics = data?.metrics ?? {};
  const finance = data?.finance;
  return (
    <div>
      <div className="dashboard-greeting">
        <div>
          <span className="eyebrow">Administración</span>
          <h1>Resumen de la plataforma</h1>
          <p>Operación, custodia y colas de revisión en tiempo real.</p>
        </div>
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="GMV completado" value={money(metrics.gmvCents)} icon={<CircleDollarSign size={19} />} tone="gold" hint={`${metrics.completedOrders ?? 0} órdenes`} />
        <StatCard label="Comisiones" value={money(metrics.commissionCents)} icon={<Banknote size={19} />} tone="green" hint="Ingreso plataforma" />
        <StatCard label="KYC pendientes" value={metrics.pendingKyc ?? 0} icon={<ShieldCheck size={19} />} tone="blue" hint="Por revisar" />
        <StatCard label="Apelaciones abiertas" value={metrics.openAppeals ?? 0} icon={<Clock size={19} />} tone="red" hint="Requieren resolución" />
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="Usuarios" value={metrics.users ?? 0} icon={<Users size={19} />} />
        <StatCard label="Vendedores activos" value={metrics.sellers ?? 0} icon={<Store size={19} />} />
        <StatCard label="Depósitos pendientes" value={metrics.pendingDeposits ?? 0} icon={<Wallet size={19} />} />
        <StatCard label="Retiros pendientes" value={metrics.pendingWithdrawals ?? 0} icon={<Banknote size={19} />} />
      </div>
      <div className="dashboard-grid">
        <Card className="dashboard-main-card">
          <div className="card-head"><h2>Órdenes recientes</h2><Link to="/app/admin/orders" className="text-link">Ver todas</Link></div>
          <div className="mini-order-list">
            {(data?.recentOrders ?? []).map((order: any) => (
              <Link key={order.id} to={`/app/admin/orders/${order.id}`} className="mini-order">
                <div className="mini-order-img"><Package size={20} /></div>
                <div><strong>{order.productTitle}</strong><small>{order.orderNumber} · {order.buyer?.fullName}</small></div>
                <div className="mini-order-right"><span>{money(order.totalCents)}</span><Badge tone="info">{statusLabel(order.status)}</Badge></div>
              </Link>
            ))}
            {!data?.recentOrders?.length && <p className="muted">Sin órdenes todavía.</p>}
          </div>
        </Card>
        <Card className="dashboard-side-card">
          <h2>Colas de revisión</h2>
          <div className="queue-links">
            <Link to="/app/admin/kyc"><ShieldCheck size={18} /> KYC <span>{metrics.pendingKyc ?? 0}</span></Link>
            <Link to="/app/admin/deposits"><Wallet size={18} /> Depósitos <span>{metrics.pendingDeposits ?? 0}</span></Link>
            <Link to="/app/admin/withdrawals"><Banknote size={18} /> Retiros <span>{metrics.pendingWithdrawals ?? 0}</span></Link>
            <Link to="/app/admin/appeals"><Clock size={18} /> Apelaciones <span>{metrics.openAppeals ?? 0}</span></Link>
          </div>
          {finance && (
            <div className="finance-mini">
              <h3>Pasivos de wallet</h3>
              <div><span>Disponible</span><strong>{money(finance.liabilities?.availableCents)}</strong></div>
              <div><span>En custodia</span><strong>{money(finance.liabilities?.escrowCents)}</strong></div>
              <div><span>Retirable</span><strong>{money(finance.liabilities?.withdrawableCents)}</strong></div>
              {finance.vesLiabilities && (
                <>
                  <div><span>Disponible Bs</span><strong>{ves(finance.vesLiabilities?.availableCents)}</strong></div>
                  <div><span>En custodia Bs</span><strong>{ves(finance.vesLiabilities?.escrowCents)}</strong></div>
                </>
              )}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
