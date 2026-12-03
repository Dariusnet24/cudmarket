import { Link } from 'react-router-dom';
import { MapPin, ShieldCheck, Star } from 'lucide-react';
import type { Product } from '../types';
import { assetUrl } from '../lib/api';
import { money, usdToVesCents, ves } from '../lib/format';
import { useRate } from '../lib/rate';
import { Badge } from './ui';

export function ProductCard({ product }: { product: Product }) {
  const seller = product.seller?.sellerProfile;
  const image = product.images?.[0]?.url;
  const { rate } = useRate();
  const vesPrice = rate ? usdToVesCents(product.priceCents, rate.rate) : null;
  return (
    <Link to={`/product/${product.slug}`} className="product-card">
      <div className="product-media">
        {image ? (
          <img src={assetUrl(image)} alt={product.title} loading="lazy" />
        ) : (
          <div className="product-placeholder">CUD</div>
        )}
        <div className="product-badges">
          <span className={`condition condition-${product.condition.toLowerCase()}`}>
            {product.condition === 'NEW' ? 'Nuevo' : 'Usado'}
          </span>
          {seller?.level && (
            <span className="level-chip" style={{ borderColor: seller.level.color }}>
              {seller.level.badge}
            </span>
          )}
        </div>
      </div>
      <div className="product-body">
        <span className="product-category">{product.category?.name}</span>
        <h3>{product.title}</h3>
        <div className="product-price">{money(product.priceCents)}</div>
        {vesPrice !== null && <div className="product-price-ves">≈ {ves(vesPrice)}</div>}
        <div className="product-meta">
          <span>
            <MapPin size={13} /> {product.city || 'Venezuela'}
          </span>
          {seller && (
            <span>
              <Star size={13} fill="currentColor" /> {seller.ratingAvg?.toFixed(1) || 'Nuevo'}
            </span>
          )}
        </div>
        {seller && <div className="product-seller">{seller.storeName}</div>}
        <div className="product-trust">
          <ShieldCheck size={13} /> Compra protegida con custodia
        </div>
      </div>
    </Link>
  );
}

export function LevelBadge({ level }: { level?: { name: string; color: string } | null }) {
  if (!level) return null;
  return (
    <Badge tone="gold">
      <span style={{ color: level.color }}>●</span> {level.name}
    </Badge>
  );
}
