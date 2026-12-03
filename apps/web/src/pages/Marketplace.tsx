import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Filter,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { ApiList, Category, Product } from '../types';
import { ProductCard } from '../components/ProductCard';
import { formatRate } from '../lib/format';
import { useRate } from '../lib/rate';
import { Button, Input, Select, Spinner } from '../components/ui';

interface ProductMeta {
  ai?: {
    applied: boolean;
    explanation?: string | null;
    keywords?: string[];
  };
  total?: number;
  pages?: number;
  page?: number;
}

export default function MarketplacePage() {
  const [params, setParams] = useSearchParams();
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [meta, setMeta] = useState<ProductMeta>({});
  const [loading, setLoading] = useState(true);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [query, setQuery] = useState(params.get('q') || '');
  const { rate } = useRate();

  const category = params.get('category') || '';
  const condition = params.get('condition') || '';
  const sort = params.get('sort') || 'recent';
  const city = params.get('city') || '';
  const minPrice = params.get('minPrice') || '';
  const maxPrice = params.get('maxPrice') || '';
  const page = Number(params.get('page') || 1);
  const aiEnabled = params.get('ai') !== 'false';

  useEffect(() => {
    api
      .get<{ data: Category[] }>('/api/v1/catalog/categories')
      .then((result) => setCategories(result.data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    setQuery(params.get('q') || '');
    const controller = new AbortController();
    setLoading(true);
    const queryString = params.toString();
    api
      .get<ApiList<Product> & { meta: ProductMeta }>(`/api/v1/catalog/products?${queryString}`)
      .then((result) => {
        if (!controller.signal.aborted) {
          setProducts(result.data);
          setMeta(result.meta ?? {});
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setProducts([]);
          setMeta({});
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [params]);

  function update(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete('page');
    setParams(next);
  }

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    update('q', query);
  }

  const activeFilters = useMemo(
    () =>
      [
        ['category', category, 'Categoría'],
        ['condition', condition, condition === 'NEW' ? 'Nuevo' : condition === 'USED' ? 'Usado' : ''],
        ['city', city, 'Ciudad'],
        ['minPrice', minPrice, `Desde $${minPrice}`],
        ['maxPrice', maxPrice, `Hasta $${maxPrice}`],
      ].filter(([, value]) => Boolean(value)),
    [category, condition, city, minPrice, maxPrice],
  );

  const filterPanel = (
    <aside className={`filters-panel ${filtersOpen ? 'open' : ''}`}>
      <div className="filters-head">
        <h3>
          <SlidersHorizontal size={17} /> Filtros
        </h3>
        <button className="icon-btn mobile-only" onClick={() => setFiltersOpen(false)} type="button">
          <X size={18} />
        </button>
      </div>
      <FilterGroup title="Categoría">
        <div className="filter-list">
          <button
            type="button"
            className={!category ? 'active' : ''}
            onClick={() => update('category', '')}
          >
            Todas las categorías
          </button>
          {categories.map((item) => (
            <button
              type="button"
              key={item.id}
              className={category === item.slug ? 'active' : ''}
              onClick={() => update('category', item.slug)}
            >
              {item.name}
              <span>{item._count?.products ?? 0}</span>
            </button>
          ))}
        </div>
      </FilterGroup>
      <FilterGroup title="Condición">
        <div className="chip-row">
          {[
            ['', 'Todas'],
            ['NEW', 'Nuevo'],
            ['USED', 'Usado'],
          ].map(([value, label]) => (
            <button
              type="button"
              key={label}
              className={`chip ${condition === value ? 'active' : ''}`}
              onClick={() => update('condition', value)}
            >
              {label}
            </button>
          ))}
        </div>
      </FilterGroup>
      <FilterGroup title="Rango de precio (USD)">
        <div className="price-row">
          <Input
            type="number"
            placeholder="Mín"
            min={0}
            value={minPrice}
            onChange={(event) => update('minPrice', event.target.value)}
          />
          <span>—</span>
          <Input
            type="number"
            placeholder="Máx"
            min={0}
            value={maxPrice}
            onChange={(event) => update('maxPrice', event.target.value)}
          />
        </div>
      </FilterGroup>
      <FilterGroup title="Ciudad">
        <Input
          placeholder="Ej. Caracas"
          value={city}
          onChange={(event) => update('city', event.target.value)}
        />
      </FilterGroup>
      <div className="ai-filter-note">
        <Sparkles size={18} />
        <div>
          <strong>IA activa</strong>
          <p>Interpretamos lenguaje natural, errores de escritura y sinónimos automáticamente.</p>
          <button type="button" onClick={() => update('ai', aiEnabled ? 'false' : 'true')}>
            {aiEnabled ? 'Desactivar IA en esta búsqueda' : 'Activar IA'}
          </button>
        </div>
      </div>
      <Button variant="secondary" onClick={() => setParams(new URLSearchParams())}>
        Limpiar filtros
      </Button>
    </aside>
  );

  return (
    <div className="marketplace-page">
      <div className="marketplace-head">
        <div className="container">
          <span className="eyebrow">Marketplace CUDMarket</span>
          <h1>Encuentra tu próximo artículo con confianza</h1>
          <div className="marketplace-rate">
            Precios en USD · <strong>Bs. {rate ? formatRate(rate.rate) : '—'}</strong> por USD según BCV
          </div>
          <form className="marketplace-search" onSubmit={submitSearch}>
            <Search size={18} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca por producto, marca o frase completa"
            />
            <button type="submit" className="btn btn-primary">
              Buscar
            </button>
          </form>
          {meta.ai?.applied && (
            <div className="ai-applied">
              <Sparkles size={15} /> <strong>IA:</strong> {meta.ai.explanation}
              {meta.ai.keywords?.length ? (
                <span className="ai-keywords">
                  {meta.ai.keywords.slice(0, 5).map((k) => (
                    <span key={k}>{k}</span>
                  ))}
                </span>
              ) : null}
            </div>
          )}
        </div>
      </div>
      <div className="container marketplace-layout">
        {filterPanel}
        <div className="marketplace-results">
          <div className="results-toolbar">
            <div>
              <strong>{meta.total ?? products.length}</strong> resultados
              {activeFilters.length > 0 && (
                <div className="active-filters">
                  {activeFilters.map(([key, value, label]) => (
                    <button key={key} type="button" onClick={() => update(key, '')}>
                      {label} <X size={12} />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="results-actions">
              <Button
                variant="secondary"
                className="mobile-only"
                onClick={() => setFiltersOpen(true)}
              >
                <Filter size={16} /> Filtros
              </Button>
              <Select value={sort} onChange={(event) => update('sort', event.target.value)}>
                <option value="recent">Más recientes</option>
                <option value="price_asc">Menor precio</option>
                <option value="price_desc">Mayor precio</option>
                <option value="rating">Mejor reputación</option>
              </Select>
            </div>
          </div>
          {loading ? (
            <Spinner label="Buscando productos" />
          ) : products.length === 0 ? (
            <div className="no-results">
              <Search size={36} />
              <h3>No encontramos productos con esos filtros</h3>
              <p>Prueba con otras palabras o limpia los filtros. La IA también puede ayudarte con una frase completa.</p>
              <Button onClick={() => setParams(new URLSearchParams())}>Ver todo el marketplace</Button>
            </div>
          ) : (
            <>
              <div className="product-grid">
                {products.map((product) => (
                  <ProductCard key={product.id} product={product} />
                ))}
              </div>
              {(meta.pages ?? 1) > 1 && (
                <div className="pagination">
                  <Button
                    variant="secondary"
                    disabled={page <= 1}
                    onClick={() => update('page', String(page - 1))}
                  >
                    Anterior
                  </Button>
                  <span>
                    Página {page} de {meta.pages}
                  </span>
                  <Button
                    variant="secondary"
                    disabled={page >= (meta.pages ?? 1)}
                    onClick={() => update('page', String(page + 1))}
                  >
                    Siguiente
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

function FilterGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="filter-group">
      <h4>{title}</h4>
      {children}
    </div>
  );
}
