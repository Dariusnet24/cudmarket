import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Edit3, Eye, Pause, Play, Plus, Trash2 } from 'lucide-react';
import { api, assetUrl } from '../lib/api';
import type { Product } from '../types';
import { date, money, statusLabel } from '../lib/format';
import { Badge, Button, Card, EmptyState, Spinner, Tabs } from '../components/ui';

const TABS = [
  { value: '', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'PENDING_REVIEW', label: 'En revisión' },
  { value: 'PAUSED', label: 'Pausados' },
  { value: 'REJECTED', label: 'Rechazados' },
];

export default function SellerProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const params = status ? `?status=${status}` : '';
      const result = await api.get<{ data: Product[] }>(`/api/v1/seller/products${params}`);
      setProducts(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [status]);

  async function pause(id: string) {
    await api.post(`/api/v1/seller/products/${id}/pause`);
    await load();
  }

  async function resume(id: string) {
    await api.post(`/api/v1/seller/products/${id}/resume`);
    await load();
  }

  async function remove(id: string) {
    if (!window.confirm('¿Archivar este producto? No se eliminará el historial de órdenes.')) return;
    await api.delete(`/api/v1/seller/products/${id}`);
    await load();
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Catálogo</span>
          <h1>Mis productos</h1>
          <p>Gestiona publicaciones, revisa el estado de moderación y mantén tu stock al día.</p>
        </div>
        <Link to="/app/seller/products/new" className="btn btn-primary"><Plus size={17} /> Nuevo producto</Link>
      </div>
      <div className="list-toolbar">
        <Tabs items={TABS} value={status} onChange={setStatus} />
      </div>
      {loading ? (
        <Spinner />
      ) : products.length === 0 ? (
        <EmptyState
          icon={<Plus size={32} />}
          title="No tienes productos en este estado"
          description="Publica tu primer artículo. Recuerda que pasa por revisión antes de salir al marketplace."
          action={<Link to="/app/seller/products/new" className="btn btn-primary">Publicar producto</Link>}
        />
      ) : (
        <div className="seller-products-table">
          {products.map((product) => (
            <Card key={product.id} className="seller-product-row">
              <div className="seller-product-thumb">
                {product.images[0] ? <img src={assetUrl(product.images[0].url)} alt="" /> : <span>Sin imagen</span>}
              </div>
              <div className="seller-product-info">
                <div className="order-title-row">
                  <strong>{product.title}</strong>
                  <Badge tone={product.status === 'ACTIVE' ? 'success' : product.status === 'REJECTED' ? 'danger' : product.status === 'PENDING_REVIEW' ? 'warn' : 'neutral'}>
                    {statusLabel(product.status ?? '')}
                  </Badge>
                </div>
                <small>{product.category?.name} · {product.condition === 'NEW' ? 'Nuevo' : 'Usado'} · {date(product.createdAt)}</small>
                {product.rejectionReason && <p className="rejection-note">Rechazo: {product.rejectionReason}</p>}
              </div>
              <div className="seller-product-price">
                <strong>{money(product.priceCents)}</strong>
                <small>Stock: {product.stock}</small>
              </div>
              <div className="row-actions">
                {product.status === 'ACTIVE' && <Link to={`/product/${product.slug}`} className="icon-btn" title="Ver público"><Eye size={17} /></Link>}
                <Link to={`/app/seller/products/${product.id}/edit`} className="icon-btn" title="Editar"><Edit3 size={17} /></Link>
                {product.status === 'ACTIVE' && <button className="icon-btn" onClick={() => pause(product.id)} title="Pausar"><Pause size={17} /></button>}
                {product.status === 'PAUSED' && <button className="icon-btn" onClick={() => resume(product.id)} title="Reenviar a revisión"><Play size={17} /></button>}
                <button className="icon-btn danger" onClick={() => remove(product.id)} title="Archivar"><Trash2 size={17} /></button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
