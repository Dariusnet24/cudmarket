import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { BadgeCheck, ShieldCheck, Star } from 'lucide-react';
import { api } from '../lib/api';
import type { Product, SellerProfile } from '../types';
import { date } from '../lib/format';
import { ProductCard } from '../components/ProductCard';
import { Card, Spinner } from '../components/ui';

interface StoreData {
  seller: SellerProfile & {
    userId: string;
    memberSince: string;
    level: { name: string; color: string; badge: string; commissionBps: number; benefits?: string };
  };
  products: Product[];
  reviews: Array<{
    id: string;
    rating: number;
    communicationRating?: number;
    comment?: string;
    sellerReply?: string;
    createdAt: string;
    buyerName: string;
  }>;
}

export default function SellerStorePage() {
  const { slug } = useParams();
  const [data, setData] = useState<StoreData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api
      .get<{ data: StoreData }>(`/api/v1/public/sellers/${slug}`)
      .then((result) => setData(result.data))
      .catch(() => setData(null))
      .finally(() => setLoading(false));
  }, [slug]);

  if (loading) return <div className="container page-pad"><Spinner /></div>;
  if (!data) {
    return (
      <div className="container page-pad">
        <div className="empty-state">
          <h2>Tienda no encontrada</h2>
          <Link to="/marketplace" className="btn btn-primary">Explorar marketplace</Link>
        </div>
      </div>
    );
  }

  return (
    <div className="container page-pad">
      <Card className="store-hero">
        <div className="store-avatar">{data.seller.storeName.charAt(0)}</div>
        <div className="store-copy">
          <span className="eyebrow">Tienda verificada</span>
          <h1>
            {data.seller.storeName}{' '}
            {data.seller.level && (
              <span className="store-level" style={{ borderColor: data.seller.level.color }}>
                {data.seller.level.badge}
              </span>
            )}
          </h1>
          <p>{data.seller.bio || 'Vendedor verificado en CUDMarket.'}</p>
          <div className="store-stats">
            <span><Star size={15} fill="currentColor" /> {data.seller.ratingAvg.toFixed(1)} ({data.seller.ratingCount})</span>
            <span><BadgeCheck size={15} /> {data.seller.completedOrders} ventas</span>
            <span><ShieldCheck size={15} /> KYC aprobado</span>
            <span>Miembro desde {date(data.seller.memberSince)}</span>
          </div>
        </div>
      </Card>

      <section className="section">
        <div className="section-head">
          <div><span className="eyebrow">Catálogo</span><h2>Productos publicados</h2></div>
        </div>
        {data.products.length === 0 ? (
          <p>Este vendedor aún no tiene productos activos.</p>
        ) : (
          <div className="product-grid">
            {data.products.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
        )}
      </section>

      <section className="section">
        <div className="section-head">
          <div><span className="eyebrow">Reputación</span><h2>Últimas calificaciones</h2></div>
        </div>
        <div className="review-list">
          {data.reviews.length === 0 && <p>Aún no hay calificaciones.</p>}
          {data.reviews.map((review) => (
            <Card key={review.id} className="review-card">
              <div className="review-head">
                <strong>{review.buyerName}</strong>
                <span className="stars-inline">
                  {Array.from({ length: 5 }).map((_, index) => (
                    <Star
                      key={index}
                      size={14}
                      fill={index < review.rating ? 'currentColor' : 'none'}
                    />
                  ))}
                </span>
                <small>{date(review.createdAt)}</small>
              </div>
              {review.comment && <p>{review.comment}</p>}
              {review.sellerReply && (
                <div className="seller-reply">
                  <strong>Respuesta del vendedor</strong>
                  <p>{review.sellerReply}</p>
                </div>
              )}
            </Card>
          ))}
        </div>
      </section>
    </div>
  );
}
