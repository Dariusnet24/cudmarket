import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  BadgeCheck,
  ChevronLeft,
  Clock3,
  MapPin,
  PackageCheck,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Star,
  Store,
  Truck,
  Wallet,
} from 'lucide-react';
import { api, assetUrl, request } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { Branch, Carrier, Product } from '../types';
import { money, usdToVesCents, ves, formatRate } from '../lib/format';
import { useRate } from '../lib/rate';
import { Alert, Badge, Button, Card, Field, Select, Spinner, Textarea } from '../components/ui';
import { ProductCard } from '../components/ProductCard';

export default function ProductDetailPage() {
  const { slug } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [product, setProduct] = useState<Product | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeImage, setActiveImage] = useState(0);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [delivery, setDelivery] = useState<'PICKUP' | 'SHIPPING'>('PICKUP');
  const [branchId, setBranchId] = useState('');
  const [carrierId, setCarrierId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [paymentCurrency, setPaymentCurrency] = useState<'USD' | 'VES'>('USD');
  const [balances, setBalances] = useState<{ usd: number; ves: number }>({ usd: 0, ves: 0 });
  const { rate } = useRate();
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    api
      .get<{ data: Product }>(`/api/v1/catalog/products/${slug}`)
      .then((result) => {
        setProduct(result.data);
        setLoading(false);
      })
      .catch(() => {
        setProduct(null);
        setLoading(false);
      });
    api
      .get<{ data: Branch[] }>('/api/v1/catalog/branches')
      .then((result) => {
        setBranches(result.data);
        if (result.data[0]) setBranchId(result.data[0].id);
      })
      .catch(() => undefined);
  }, [slug]);

  const selectedBranch = branches.find((branch) => branch.id === branchId);
  const availableCarriers: Carrier[] = useMemo(
    () =>
      (selectedBranch?.carriers ?? [])
        .filter((link) => link.isActive)
        .map((link) => link.carrier),
    [selectedBranch],
  );
  const selectedCarrier = availableCarriers.find((carrier) => carrier.id === carrierId);
  const shipping = delivery === 'SHIPPING' ? selectedCarrier?.baseFeeCents ?? 0 : 0;
  const total = (product?.priceCents ?? 0) * quantity + shipping;
  const totalVes = rate ? usdToVesCents(total, rate.rate) : 0;
  const shippingVes = rate ? usdToVesCents(shipping, rate.rate) : 0;
  const isOwner = Boolean(user && product?.seller?.id === user.id);
  const canBuy =
    user &&
    ['BUYER', 'SELLER'].includes(user.role) &&
    user.kycStatus === 'APPROVED' &&
    !isOwner;

  useEffect(() => {
    if (availableCarriers[0] && !availableCarriers.some((c) => c.id === carrierId)) {
      setCarrierId(availableCarriers[0].id);
    }
  }, [availableCarriers, carrierId]);

  useEffect(() => {
    if (!user) return;
    api
      .get<{ data: { wallet: { availableCents: number }; vesWallet: { availableCents: number } } }>(
        '/api/v1/wallet',
      )
      .then((result) =>
        setBalances({
          usd: result.data.wallet?.availableCents ?? 0,
          ves: result.data.vesWallet?.availableCents ?? 0,
        }),
      )
      .catch(() => undefined);
  }, [user?.id]);

  async function buy() {
    if (!product) return;
    if (!user) {
      navigate(`/login?next=/product/${product.slug}`);
      return;
    }
    if (!branchId) {
      setError('Selecciona una sucursal para recibir tu pedido.');
      return;
    }
    if (delivery === 'SHIPPING' && !carrierId) {
      setError('Selecciona una transportadora.');
      return;
    }
    if (paymentCurrency === 'VES' && !rate) {
      setError('La tasa BCV no está disponible en este momento. Intenta más tarde.');
      return;
    }
    if (paymentCurrency === 'VES' && rate && balances.ves < totalVes) {
      setError('Tu saldo en bolívares no cubre el total. Recarga tu wallet en Bs.');
      return;
    }
    if (paymentCurrency === 'USD' && balances.usd < total) {
      setError('Tu saldo en dólares no cubre el total. Recarga tu wallet.');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const result = await request<{ data: { id: string } }>('/api/v1/orders', {
        method: 'POST',
        headers: { 'Idempotency-Key': crypto.randomUUID() },
        body: {
          productId: product.id,
          quantity,
          deliveryMethod: delivery,
          pickupBranchId: branchId,
          carrierId: delivery === 'SHIPPING' ? carrierId : undefined,
          buyerNotes: notes || undefined,
          paymentCurrency,
        },
      });
      toast(
        paymentCurrency === 'VES'
          ? 'Compra creada. La tasa BCV quedó congelada en la orden.'
          : 'Compra protegida creada. El dinero está en custodia.',
      );
      navigate(`/app/orders/${result.data.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la orden');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="container page-pad"><Spinner /></div>;
  if (!product) {
    return (
      <div className="container page-pad">
        <div className="empty-state">
          <ShoppingBag size={38} />
          <h2>Producto no disponible</h2>
          <Link className="btn btn-primary" to="/marketplace">
            Volver al marketplace
          </Link>
        </div>
      </div>
    );
  }

  const sellerProfile = product.seller?.sellerProfile;

  return (
    <div className="container page-pad product-detail-page">
      <button className="back-link" type="button" onClick={() => navigate(-1)}>
        <ChevronLeft size={16} /> Volver
      </button>
      <div className="product-detail-grid">
        <div className="gallery">
          <div className="gallery-main">
            {product.images[activeImage] ? (
              <img src={assetUrl(product.images[activeImage].url)} alt={product.title} />
            ) : (
              <div className="product-placeholder large">CUDMarket</div>
            )}
            <div className="gallery-badges">
              <Badge tone={product.condition === 'NEW' ? 'success' : 'neutral'}>
                {product.condition === 'NEW' ? 'Nuevo' : 'Usado'}
              </Badge>
              <Badge tone="gold">
                <ShieldCheck size={13} /> Custodia CUDMarket
              </Badge>
            </div>
          </div>
          {product.images.length > 1 && (
            <div className="gallery-thumbs">
              {product.images.map((image, index) => (
                <button
                  key={image.url}
                  type="button"
                  className={index === activeImage ? 'active' : ''}
                  onClick={() => setActiveImage(index)}
                >
                  <img src={assetUrl(image.url)} alt={`Vista ${index + 1}`} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="product-info">
          <div className="product-info-top">
            <span className="eyebrow">{product.category?.name}</span>
            <h1>{product.title}</h1>
            <div className="product-rating-row">
              <span className="stars-inline">
                <Star size={15} fill="currentColor" /> {sellerProfile?.ratingAvg?.toFixed(1) || 'Nuevo'}
              </span>
              <span>{sellerProfile?.ratingCount ?? 0} calificaciones</span>
              <span>{sellerProfile?.completedOrders ?? 0} ventas</span>
              {sellerProfile?.level && (
                <Badge tone="gold">{sellerProfile.level.badge}</Badge>
              )}
            </div>
          </div>

          <div className="buy-box">
            <div className="buy-price">
              <div>
                <strong>{money(product.priceCents)}</strong>
                {rate && <span className="buy-price-ves">≈ {ves(usdToVesCents(product.priceCents, rate.rate))}</span>}
              </div>
              <span>
                {rate ? `BCV ${formatRate(rate.rate)} Bs/USD` : 'Tasa BCV no disponible'}
              </span>
            </div>
            <div className="buy-trust-row">
              <span><Wallet size={15} /> Pago retenido en escrow</span>
              <span><QrCode size={15} /> Retiro con QR único</span>
              <span><ShieldCheck size={15} /> Tasa congelada al comprar</span>
            </div>

            <div className="delivery-toggle">
              <button
                type="button"
                className={delivery === 'PICKUP' ? 'active' : ''}
                onClick={() => setDelivery('PICKUP')}
              >
                <Store size={17} /> Retiro en sucursal
                <small>Sin costo de envío</small>
              </button>
              <button
                type="button"
                className={delivery === 'SHIPPING' ? 'active' : ''}
                onClick={() => setDelivery('SHIPPING')}
              >
                <Truck size={17} /> Envío a sucursal
                <small>Transportadora aliada</small>
              </button>
            </div>

            <div className="field-grid">
              <Field label="Sucursal de recepción" required>
                <Select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
                  <option value="">Selecciona una sucursal</option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.name} · {branch.city} ({branch.code})
                    </option>
                  ))}
                </Select>
              </Field>
              {delivery === 'SHIPPING' && (
                <Field label="Transportadora" required>
                  <Select value={carrierId} onChange={(event) => setCarrierId(event.target.value)}>
                    <option value="">Selecciona transportadora</option>
                    {availableCarriers.map((carrier) => (
                      <option key={carrier.id} value={carrier.id}>
                        {carrier.name} · {money(carrier.baseFeeCents)}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              <Field label="Cantidad">
                <Select
                  value={quantity}
                  onChange={(event) => setQuantity(Number(event.target.value))}
                >
                  {Array.from({ length: Math.min(product.stock, 10) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} unidad{n > 1 ? 'es' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>

            <div className="payment-currency-box">
              <span className="mini-label">¿Con qué saldo vas a pagar?</span>
              <div className="payment-currency-toggle">
                <button
                  type="button"
                  className={paymentCurrency === 'USD' ? 'active' : ''}
                  onClick={() => setPaymentCurrency('USD')}
                >
                  <strong>USD</strong>
                  <small>Saldo: {money(balances.usd)}</small>
                </button>
                <button
                  type="button"
                  className={paymentCurrency === 'VES' ? 'active' : ''}
                  onClick={() => setPaymentCurrency('VES')}
                  disabled={!rate}
                >
                  <strong>Bolívares {!rate && '(tasa no disponible)'}</strong>
                  <small>Saldo: {ves(balances.ves)}</small>
                </button>
              </div>
              {paymentCurrency === 'VES' && rate && (
                <Alert tone="info">
                  Pagarás <strong>{ves(totalVes)}</strong> a la tasa BCV de hoy ({formatRate(rate.rate)}).
                  La tasa queda congelada en la orden; si cambia mañana, tu pago no se recalcula.
                </Alert>
              )}
            </div>

            <Field label="Notas para el vendedor (opcional)">
              <Textarea
                rows={2}
                maxLength={1000}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ej. llamar al llegar, referencia de la sucursal…"
              />
            </Field>

            <div className="buy-summary">
              {paymentCurrency === 'VES' && rate ? (
                <>
                  <div><span>Subtotal</span><span>{ves(usdToVesCents(product.priceCents * quantity, rate.rate))}</span></div>
                  <div><span>Envío</span><span>{ves(shippingVes)}</span></div>
                  <div className="total"><span>Total a custodiar en Bs</span><strong>{ves(totalVes)}</strong></div>
                  <div className="muted-note"><span>Equivalente USD</span><span>{money(total)}</span></div>
                </>
              ) : (
                <>
                  <div><span>Subtotal</span><span>{money(product.priceCents * quantity)}</span></div>
                  <div><span>Envío</span><span>{money(shipping)}</span></div>
                  <div className="total"><span>Total a custodiar</span><strong>{money(total)}</strong></div>
                </>
              )}
            </div>

            {error && <Alert tone="danger">{error}</Alert>}
            {!user ? (
              <Link className="btn btn-primary btn-block" to={`/login?next=/product/${product.slug}`}>
                Inicia sesión para comprar
              </Link>
            ) : isOwner ? (
              <Alert tone="info">Este es tu propio producto. No puedes comprarlo.</Alert>
            ) : user.kycStatus !== 'APPROVED' ? (
              <div className="kyc-block">
                <Alert tone="warn" title="KYC pendiente">
                  Para comprar con custodia debes verificar tu identidad.
                </Alert>
                <Link className="btn btn-primary btn-block" to="/app/kyc">
                  Completar verificación
                </Link>
              </div>
            ) : (
              <Button className="btn-block btn-lg" loading={submitting} onClick={buy}>
                <ShieldCheck size={18} /> Comprar con custodia ·{' '}
                {paymentCurrency === 'VES' ? ves(totalVes) : money(total)}
              </Button>
            )}
            <p className="buy-legal">
              Al comprar aceptas los <Link to="/terms">términos</Link>. El dinero se libera al vendedor
              después de que retires el producto.
            </p>
          </div>

          <Card className="seller-box">
            <div className="seller-avatar">{sellerProfile?.storeName?.[0] ?? 'C'}</div>
            <div className="seller-box-info">
              <span className="mini-label">Vendedor verificado</span>
              <h3>
                {sellerProfile?.storeName || product.seller?.fullName}
                {sellerProfile?.level && (
                  <span className="seller-badge" style={{ color: sellerProfile.level.color }}>
                    ● {sellerProfile.level.name}
                  </span>
                )}
              </h3>
              <p>
                {sellerProfile?.sellerType === 'LEGAL' ? 'Persona jurídica' : 'Persona natural'} ·{' '}
                {sellerProfile?.completedOrders ?? 0} ventas completadas
              </p>
            </div>
            <Link to={`/seller/${sellerProfile?.slug}`} className="btn btn-secondary btn-sm">
              Ver tienda
            </Link>
          </Card>
        </div>
      </div>

      <div className="product-lower-grid">
        <Card className="product-description">
          <h2>Descripción del producto</h2>
          <p>{product.description}</p>
          <div className="spec-grid">
            <div><span>Condición</span><strong>{product.condition === 'NEW' ? 'Nuevo' : 'Usado'}</strong></div>
            <div><span>Marca</span><strong>{product.brand || 'No especificada'}</strong></div>
            <div><span>Modelo</span><strong>{product.model || '—'}</strong></div>
            <div><span>Ubicación</span><strong>{[product.city, product.state].filter(Boolean).join(', ') || '—'}</strong></div>
            <div><span>Stock</span><strong>{product.stock} disponible(s)</strong></div>
            <div><span>Publicado</span><strong>{product.publishedAt ? new Date(product.publishedAt).toLocaleDateString('es-VE') : '—'}</strong></div>
          </div>
        </Card>
        <Card className="protection-box">
          <h2>Protección CUDMarket</h2>
          <div className="protection-list">
            <div><Wallet size={20} /><span><strong>Custodia</strong>El pago no llega al vendedor hasta que retiras.</span></div>
            <div><PackageCheck size={20} /><span><strong>Inspección previa</strong>Un aliado certifica el estado del producto.</span></div>
            <div><QrCode size={20} /><span><strong>QR único</strong>Solo tú puedes retirar con tu código.</span></div>
            <div><Clock3 size={20} /><span><strong>Soporte</strong>Apelaciones con evidencia y revisión humana.</span></div>
          </div>
        </Card>
      </div>

      {product.related && product.related.length > 0 && (
        <section className="related-section">
          <div className="section-head">
            <div><span className="eyebrow">También te puede interesar</span><h2>Productos relacionados</h2></div>
          </div>
          <div className="product-grid">
            {product.related.map((item) => (
              <ProductCard key={item.id} product={item} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
