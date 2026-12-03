import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ImagePlus, Trash2, Upload, Video } from 'lucide-react';
import { api, assetUrl } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { Category, Product } from '../types';
import { Alert, Button, Card, Field, Input, Select, Spinner, Textarea } from '../components/ui';
import { formatRate, usdToVesCents, ves } from '../lib/format';
import { useRate } from '../lib/rate';

export default function ProductFormPage() {
  const { id } = useParams();
  const editing = Boolean(id);
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(editing);
  const [saving, setSaving] = useState(false);
  const { rate } = useRate();
  const [uploading, setUploading] = useState(false);
  const [videoUploading, setVideoUploading] = useState(false);
  const [images, setImages] = useState<Array<{ id?: string; url: string }>>([]);
  const [videoFileId, setVideoFileId] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [existingVideo, setExistingVideo] = useState('');
  const [form, setForm] = useState({
    title: '',
    description: '',
    categoryId: '',
    condition: 'NEW',
    price: '',
    stock: 1,
    brand: '',
    model: '',
    city: '',
    state: '',
    weightGrams: '',
  });

  useEffect(() => {
    api.get<{ data: Category[] }>('/api/v1/catalog/categories').then((result) => {
      setCategories(result.data);
      setForm((prev) => ({ ...prev, categoryId: prev.categoryId || result.data[0]?.id || '' }));
    });
    if (editing) {
      api
        .get<{ data: Product & { categoryId?: string; weightGrams?: number } }>(`/api/v1/seller/products/${id}`)
        .then((result) => {
          const product = result.data;
          setForm({
            title: product.title,
            description: product.description ?? '',
            categoryId: product.category?.id ?? '',
            condition: product.condition,
            price: (product.priceCents / 100).toFixed(2),
            stock: product.stock,
            brand: product.brand ?? '',
            model: product.model ?? '',
            city: product.city ?? '',
            state: product.state ?? '',
            weightGrams: product.weightGrams ? String(product.weightGrams) : '',
          });
          setImages(product.images.map((image) => ({ url: image.url })));
          setExistingVideo(product.videoUrl ?? '');
        })
        .catch(() => toast('No se pudo cargar el producto', 'error'))
        .finally(() => setLoading(false));
    }
  }, [editing, id]);

  const isNatural = user?.sellerProfile?.sellerType === 'NATURAL';

  async function uploadImage(file: File) {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'PRODUCT_IMAGE');
      const result = await api.upload<{ data: { id: string; url: string } }>('/api/v1/files', formData);
      setImages((prev) => [...prev.slice(0, 7), { id: result.data.id, url: result.data.url }]);
      toast('Imagen cargada');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo subir la imagen', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function uploadVideo(file: File) {
    setVideoUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'PRODUCT_VIDEO');
      const result = await api.upload<{ data: { id: string; url: string } }>('/api/v1/files', formData);
      setVideoFileId(result.data.id);
      setVideoUrl(file.name);
      toast('Video de verificación cargado');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo subir el video', 'error');
    } finally {
      setVideoUploading(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (images.length === 0) {
      toast('Debes subir al menos una imagen del producto', 'error');
      return;
    }
    if (isNatural && !videoFileId && !existingVideo) {
      toast('El video de verificación es obligatorio para persona natural', 'error');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: form.title,
        description: form.description,
        categoryId: form.categoryId,
        condition: form.condition,
        priceCents: Math.round(Number(form.price) * 100),
        stock: Number(form.stock),
        brand: form.brand || undefined,
        model: form.model || undefined,
        city: form.city,
        state: form.state,
        weightGrams: form.weightGrams ? Number(form.weightGrams) : undefined,
        videoVerificationFileId: videoFileId || undefined,
        acceptedRules: true,
      };
      const newImages = images.filter((image) => image.id).map((image) => image.id as string);
      if (!editing) {
        payload.imageFileIds = newImages;
      } else {
        payload.imageFileIds = newImages;
        payload.keepImageUrls = images
          .filter((image) => !image.id)
          .map((image) => image.url);
      }
      if (editing) {
        await api.patch(`/api/v1/seller/products/${id}`, payload);
        toast('Producto actualizado y enviado a revisión');
      } else {
        await api.post('/api/v1/seller/products', payload);
        toast('Producto enviado a revisión');
      }
      navigate('/app/seller/products');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo guardar el producto', 'error');
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <Link to="/app/seller/products" className="back-link"><ArrowLeft size={16} /> Volver a productos</Link>
      <div className="page-header">
        <div>
          <span className="eyebrow">Publicación</span>
          <h1>{editing ? 'Editar producto' : 'Publicar producto'}</h1>
          <p>Describe con precisión. La moderación revisa cada anuncio antes de publicarlo.</p>
        </div>
      </div>
      <form onSubmit={submit} className="product-form-grid">
        <div>
          <Card>
            <h2>Información del producto</h2>
            <div className="form-stack">
              <Field label="Título" required hint="Sé específico: marca, modelo y característica principal.">
                <Input value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} minLength={8} maxLength={180} required />
              </Field>
              <Field label="Descripción" required hint="Mínimo 30 caracteres. Incluye estado, accesorios y detalles.">
                <Textarea rows={6} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} minLength={30} maxLength={8000} required />
              </Field>
              <div className="field-grid">
                <Field label="Categoría" required>
                  <Select value={form.categoryId} onChange={(event) => setForm({ ...form, categoryId: event.target.value })} required>
                    {categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                  </Select>
                </Field>
                <Field label="Condición" required>
                  <Select value={form.condition} onChange={(event) => setForm({ ...form, condition: event.target.value })}>
                    <option value="NEW">Nuevo</option>
                    <option value="USED">Usado</option>
                  </Select>
                </Field>
              </div>
              <div className="field-grid">
                <Field label="Marca"><Input value={form.brand} onChange={(event) => setForm({ ...form, brand: event.target.value })} /></Field>
                <Field label="Modelo"><Input value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} /></Field>
              </div>
              <div className="field-grid">
                <Field label="Precio (USD)" required hint={rate && form.price ? `≈ ${ves(usdToVesCents(Math.round(Number(form.price) * 100), rate.rate))} · BCV ${formatRate(rate.rate)}` : undefined}>
                  <Input type="number" min="1" step="0.01" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} required />
                </Field>
                <Field label="Stock" required>
                  <Input type="number" min="1" max="1000" value={form.stock} onChange={(event) => setForm({ ...form, stock: Number(event.target.value) })} required />
                </Field>
              </div>
              <div className="field-grid">
                <Field label="Ciudad" required><Input value={form.city} onChange={(event) => setForm({ ...form, city: event.target.value })} required /></Field>
                <Field label="Estado" required><Input value={form.state} onChange={(event) => setForm({ ...form, state: event.target.value })} required /></Field>
              </div>
              <Field label="Peso aproximado (gramos)">
                <Input type="number" min="1" value={form.weightGrams} onChange={(event) => setForm({ ...form, weightGrams: event.target.value })} />
              </Field>
            </div>
          </Card>
          <Card>
            <h2>Imágenes</h2>
            <p className="muted">Sube hasta 8 imágenes claras y reales del producto. La primera será la portada.</p>
            <div className="image-upload-grid">
              {images.map((image, index) => (
                <div key={image.url} className="image-preview">
                  <img src={assetUrl(image.url)} alt={`Imagen ${index + 1}`} />
                  <button type="button" className="image-remove" onClick={() => setImages((prev) => prev.filter((_, i) => i !== index))}>
                    <Trash2 size={14} />
                  </button>
                  {index === 0 && <span className="image-cover">Portada</span>}
                </div>
              ))}
              {images.length < 8 && (
                <label className="image-add">
                  <ImagePlus size={22} />
                  <span>{uploading ? 'Subiendo…' : 'Agregar imagen'}</span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void uploadImage(file);
                    }}
                  />
                </label>
              )}
            </div>
          </Card>
        </div>

        <aside>
          <Card>
            <h2><Video size={19} /> Video de verificación</h2>
            <p className="muted">
              {isNatural
                ? 'Obligatorio para persona natural. Muestra el producto físico junto a un papel con la fecha del día y el nombre CUDMarket.'
                : 'Opcional para persona jurídica. Refuerza la confianza de tu anuncio.'}
            </p>
            <label className="upload-box">
              <Upload size={22} />
              <strong>{videoUrl || (existingVideo ? 'Video cargado' : 'Subir video')}</strong>
              <small>{videoUploading ? 'Subiendo…' : 'MP4, MOV o WEBM · máx. 25MB'}</small>
              <input
                type="file"
                accept="video/mp4,video/quicktime,video/webm"
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadVideo(file);
                }}
              />
            </label>
            {existingVideo && !videoFileId && <p className="muted">Ya tienes un video de verificación asociado.</p>}
          </Card>
          <Card>
            <h2>Antes de publicar</h2>
            <ul className="check-list small">
              <li>El producto debe existir y estar en tu posesión.</li>
              <li>Las imágenes deben corresponder al artículo real.</li>
              <li>No se permiten productos ilícitos o falsificados.</li>
              <li>El anuncio pasa por revisión administrativa.</li>
              <li>La comisión se calcula según tu nivel de vendedor.</li>
            </ul>
            {isNatural && !videoFileId && !existingVideo && (
              <Alert tone="warn"><AlertTriangle size={15} /> Falta el video obligatorio.</Alert>
            )}
            <Button type="submit" loading={saving} className="btn-block">
              {editing ? 'Guardar y enviar a revisión' : 'Publicar y enviar a revisión'}
            </Button>
          </Card>
        </aside>
      </form>
    </div>
  );
}
