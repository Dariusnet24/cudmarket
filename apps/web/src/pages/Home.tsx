import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BadgeCheck,
  CheckCircle2,
  ChevronRight,
  Clock,
  LockKeyhole,
  MapPin,
  PackageCheck,
  QrCode,
  ScanLine,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Store,
  Truck,
  Wallet,
} from 'lucide-react';
import { api, assetUrl } from '../lib/api';
import type { Category, Product } from '../types';
import { money, formatRate } from '../lib/format';
import { useRate } from '../lib/rate';
import { ProductCard } from '../components/ProductCard';
import { Card, Spinner } from '../components/ui';

interface HomeData {
  categories: Category[];
  featured: Product[];
  recent: Product[];
  stats: { products: number; branches: number; sellers: number; completedOrders: number };
}

export default function HomePage() {
  const [data, setData] = useState<HomeData | null>(null);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();
  const { rate } = useRate();

  useEffect(() => {
    api
      .get<{ data: HomeData }>('/api/v1/catalog/home')
      .then((result) => setData(result.data))
      .catch(() => setData(null));
  }, []);

  function search(event: React.FormEvent) {
    event.preventDefault();
    navigate(`/marketplace?q=${encodeURIComponent(query)}&ai=true`);
  }

  return (
    <>
      <section className="hero">
        <div className="hero-glow hero-glow-1" />
        <div className="hero-glow hero-glow-2" />
        <div className="container hero-grid">
          <div className="hero-copy">
            <span className="hero-kicker">
              <ShieldCheck size={15} /> Marketplace con custodia real
            </span>
            <h1>
              Compra y vende con <em>tranquilidad</em>. Tu dinero protegido hasta la entrega.
            </h1>
            <p className="hero-sub">
              CUDMarket retiene el pago en custodia, verifica el producto en una sucursal aliada y lo
              libera al vendedor solo cuando tú lo retiras con tu QR único.
            </p>
            <form className="ai-search" onSubmit={search}>
              <Sparkles size={20} className="ai-spark" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Describe lo que buscas: “iPhone 13 usado en Caracas”"
                aria-label="Buscar con IA"
              />
              <button type="submit" className="btn btn-gold">
                <Search size={17} /> Buscar
              </button>
            </form>
            <div className="hero-bcv">
              <span>Precios en USD</span>
              <span>·</span>
              <span>Bs. {rate ? formatRate(rate.rate) : '—'} por USD (BCV)</span>
            </div>
            <div className="hero-search-hint">
              <Sparkles size={14} /> Búsqueda con IA: entiende errores, sinónimos y frases completas.
            </div>
            <div className="hero-proof">
              <div className="proof-avatars">
                <span>JM</span>
                <span>LC</span>
                <span>AR</span>
                <span>+</span>
              </div>
              <div>
                <div className="proof-stars">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <Star key={i} size={14} fill="currentColor" />
                  ))}
                </div>
                <small>Operaciones protegidas y auditadas</small>
              </div>
            </div>
          </div>
          <div className="hero-visual">
            <div className="escrow-demo">
              <div className="escrow-demo-head">
                <span className="escrow-logo">
                  <LockKeyhole size={16} /> CUD Escrow
                </span>
                <span className="live-pill">En vivo</span>
              </div>
              <div className="escrow-amount">
                <small>Fondos en custodia</small>
                <strong>$850.00</strong>
                <span>Orden CUD-261203-A8F2</span>
              </div>
              <div className="escrow-progress">
                <div className="escrow-step done">
                  <CheckCircle2 size={16} />
                  <div>
                    <strong>Pago retenido</strong>
                    <small>Comprador protegido</small>
                  </div>
                </div>
                <div className="escrow-line active" />
                <div className="escrow-step active">
                  <ScanLine size={16} />
                  <div>
                    <strong>Inspección en sucursal</strong>
                    <small>Aliado verifica el producto</small>
                  </div>
                </div>
                <div className="escrow-line" />
                <div className="escrow-step">
                  <QrCode size={16} />
                  <div>
                    <strong>Entrega con QR</strong>
                    <small>Liberación automática</small>
                  </div>
                </div>
              </div>
              <div className="escrow-qr-card">
                <div className="mini-qr">
                  {Array.from({ length: 25 }).map((_, i) => (
                    <span key={i} className={(i * 7) % 3 === 0 ? 'on' : ''} />
                  ))}
                </div>
                <div>
                  <small>QR único del comprador</small>
                  <strong>Listo para retiro</strong>
                  <span>
                    <MapPin size={12} /> Sucursal Chacao
                  </span>
                </div>
              </div>
            </div>
            <div className="floating-chip chip-1">
              <BadgeCheck size={16} /> Vendedor verificado
            </div>
            <div className="floating-chip chip-2">
              <Truck size={16} /> Envío asegurado
            </div>
          </div>
        </div>
        <div className="container trust-bar">
          <div>
            <ShieldCheck size={20} />
            <span>
              <strong>100%</strong> custodia
            </span>
          </div>
          <div>
            <ScanLine size={20} />
            <span>
              <strong>Doble QR</strong> encriptado
            </span>
          </div>
          <div>
            <MapPin size={20} />
            <span>
              <strong>{data?.stats.branches ?? '—'}</strong> sucursales aliadas
            </span>
          </div>
          <div>
            <PackageCheck size={20} />
            <span>
              <strong>{data?.stats.completedOrders ?? '—'}</strong> entregas completadas
            </span>
          </div>
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <div>
            <span className="eyebrow">Explora por categoría</span>
            <h2>Encuentra exactamente lo que necesitas</h2>
          </div>
          <Link to="/marketplace" className="text-link">
            Ver todo <ArrowRight size={16} />
          </Link>
        </div>
        <div className="category-grid">
          {(data?.categories ?? []).map((category) => (
            <Link
              key={category.id}
              to={`/marketplace?category=${encodeURIComponent(category.slug)}`}
              className="category-card"
            >
              <span className="category-icon">{categoryInitial(category.name)}</span>
              <strong>{category.name}</strong>
              <small>{category._count?.products ?? 0} anuncios</small>
              <ChevronRight size={16} />
            </Link>
          ))}
          {!data && Array.from({ length: 8 }).map((_, i) => <div key={i} className="category-card skeleton" />)}
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <div>
            <span className="eyebrow">Seleccionados con confianza</span>
            <h2>Destacados de vendedores top</h2>
          </div>
          <Link to="/marketplace" className="text-link">
            Explorar marketplace <ArrowRight size={16} />
          </Link>
        </div>
        {data ? (
          <div className="product-grid">
            {data.featured.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <Spinner />
        )}
      </section>

      <section className="how-section">
        <div className="container">
          <div className="section-head centered">
            <span className="eyebrow">Así de simple, así de seguro</span>
            <h2>Tu compra protegida en 4 pasos</h2>
            <p>Desde el pago hasta la entrega, cada paso queda registrado y auditado.</p>
          </div>
          <div className="steps-grid">
            {[
              {
                icon: <Wallet size={24} />,
                step: '01',
                title: 'Paga con custodia',
                text: 'El dinero se retiene en tu wallet escrow. El vendedor sabe que el pago está garantizado.',
              },
              {
                icon: <Store size={24} />,
                step: '02',
                title: 'El vendedor despacha',
                text: 'Presenta su QR cifrado en la sucursal aliada con todos los datos de envío protegidos.',
              },
              {
                icon: <ScanLine size={24} />,
                step: '03',
                title: 'Inspección física',
                text: 'El aliado certifica que el producto coincide con el anuncio y está en buen estado.',
              },
              {
                icon: <QrCode size={24} />,
                step: '04',
                title: 'Retira y se libera',
                text: 'Escaneas tu QR, recibes el producto y el dinero se abona automáticamente al vendedor.',
              },
            ].map((item) => (
              <div className="step-card" key={item.step}>
                <span className="step-number">{item.step}</span>
                <span className="step-icon">{item.icon}</span>
                <h3>{item.title}</h3>
                <p>{item.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="section container">
        <div className="section-head">
          <div>
            <span className="eyebrow">Recién publicado</span>
            <h2>Nuevas oportunidades</h2>
          </div>
          <Link to="/marketplace?sort=recent" className="text-link">
            Ver más <ArrowRight size={16} />
          </Link>
        </div>
        {data ? (
          <div className="product-grid">
            {data.recent.slice(0, 4).map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        ) : (
          <Spinner />
        )}
      </section>

      <section className="section container">
        <div className="seller-cta">
          <div className="seller-cta-copy">
            <span className="eyebrow light">Para vendedores</span>
            <h2>Vende más rápido con un comprador que confía en ti.</h2>
            <p>
              Publica artículos nuevos o usados, sube de nivel con cada venta y reduce tu comisión.
              CUDMarket pone la confianza, tú pones el producto.
            </p>
            <div className="seller-cta-list">
              <span>
                <CheckCircle2 size={16} /> Comisiones desde 2.5% según reputación
              </span>
              <span>
                <CheckCircle2 size={16} /> QR de despacho con datos de envío cifrados
              </span>
              <span>
                <CheckCircle2 size={16} /> Billetera con retiros verificados
              </span>
            </div>
            <div className="seller-cta-actions">
              <Link to="/register" className="btn btn-gold">
                Crear cuenta gratis <ArrowRight size={16} />
              </Link>
              <Link to="/how-it-works" className="btn btn-outline-light">
                Conocer el proceso
              </Link>
            </div>
          </div>
          <Card className="seller-card-float">
            <span className="mini-label">Nivel Diamante</span>
            <div className="diamond-ring">D</div>
            <h3>Comisión 2.5%</h3>
            <p>Volumen alto, reputación excelente y revisión express.</p>
            <div className="seller-level-bars">
              <div>
                <span>Bronce</span>
                <span>8%</span>
              </div>
              <div>
                <span>Plata</span>
                <span>6.5%</span>
              </div>
              <div>
                <span>Oro</span>
                <span>5%</span>
              </div>
              <div className="active">
                <span>Diamante</span>
                <span>2.5%</span>
              </div>
            </div>
          </Card>
        </div>
      </section>

      <section className="section container">
        <div className="trust-panel">
          <div className="trust-panel-head">
            <span className="eyebrow light">Confianza de verdad</span>
            <h2>Seguridad de nivel financiero en cada operación</h2>
          </div>
          <div className="trust-panel-grid">
            <div>
              <LockKeyhole size={22} />
              <h3>Cifrado AES-256</h3>
              <p>Los datos de envío viajan cifrados dentro de los QR y solo se revelan al aliado autorizado.</p>
            </div>
            <div>
              <ShieldCheck size={22} />
              <h3>Ledger inmutable</h3>
              <p>Cada movimiento de wallet queda registrado con trazabilidad completa y auditoría.</p>
            </div>
            <div>
              <BadgeCheck size={22} />
              <h3>KYC obligatorio</h3>
              <p>Compradores y vendedores verifican identidad. Vendedores persona natural validan su producto en video.</p>
            </div>
            <div>
              <Clock size={22} />
              <h3>Soporte y apelaciones</h3>
              <p>Disputas con evidencias, resolución administrativa y comunicación directa.</p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}

function categoryInitial(name: string) {
  const icons: Record<string, string> = {
    Tecnología: '💻',
    Teléfonos: '📱',
    Computación: '🖥️',
    Hogar: '🏠',
    Moda: '👕',
    Vehículos: '🚗',
    Deportes: '🏋️',
    Herramientas: '🛠️',
    Juguetes: '🎮',
    Otros: '📦',
  };
  return icons[name] ?? '📦';
}
