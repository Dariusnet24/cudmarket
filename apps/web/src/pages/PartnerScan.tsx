import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, QrCode, ScanLine, ShieldCheck, Truck, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Branch, Carrier, Order } from '../types';
import { money, ves } from '../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Select,
  Spinner,
  Textarea,
} from '../components/ui';

interface ScanResult {
  order: {
    id: string;
    orderNumber: string;
    status: string;
    deliveryMethod: string;
    productTitle: string;
    totalCents?: number;
    paymentCurrency?: 'USD' | 'VES';
    totalVesCents?: number | null;
    buyer: {
      fullName: string;
      phone?: string;
      email?: string;
      deliveryMethod: string;
      pickupBranch: Branch;
      notes?: string;
    };
    seller: { id: string; fullName: string; phone?: string };
    pickupBranch: Branch;
    dropoffBranch?: Branch;
    trackingCode?: string;
    inspection?: unknown;
  };
}

export default function PartnerScanPage() {
  const { toast } = useToast();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [branchId, setBranchId] = useState('');
  const [purpose, setPurpose] = useState<'SELLER_DROP_OFF' | 'BUYER_PICKUP'>('SELLER_DROP_OFF');
  const [token, setToken] = useState('');
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [form, setForm] = useState({
    matchesImages: true,
    hasDamage: false,
    isNew: true,
    conditionNotes: '',
    accepted: true,
    rejectionReason: '',
    carrierId: '',
    trackingNumber: '',
  });
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [photoNames, setPhotoNames] = useState<string[]>([]);
  const scannerRef = useRef<any>(null);
  const readerId = 'cud-qr-reader';

  useEffect(() => {
    Promise.all([
      api.get<{ data: Branch[] }>('/api/v1/partner/branches'),
      api.get<{ data: Carrier[] }>('/api/v1/partner/carriers'),
    ])
      .then(([branchResult, carrierResult]) => {
        setBranches(branchResult.data);
        setCarriers(carrierResult.data);
        if (branchResult.data[0]) setBranchId(branchResult.data[0].id);
        if (carrierResult.data[0]) setForm((prev) => ({ ...prev, carrierId: carrierResult.data[0].id }));
      })
      .finally(() => setLoading(false));
    return () => {
      stopCamera();
    };
  }, []);

  async function startCamera() {
    setCameraOn(true);
    const { Html5Qrcode } = await import('html5-qrcode');
    const scanner = new Html5Qrcode(readerId);
    scannerRef.current = scanner;
    try {
      await scanner.start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        (decodedText: string) => {
          setToken(decodedText);
          void stopCamera();
          void runScan(decodedText);
        },
        () => undefined,
      );
    } catch {
      toast('No se pudo acceder a la cámara. Pega el token manualmente.', 'error');
      setCameraOn(false);
    }
  }

  async function stopCamera() {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    setCameraOn(false);
    if (scanner?.isScanning) {
      await scanner.stop().catch(() => undefined);
      scanner.clear?.();
    }
  }

  async function runScan(rawToken?: string) {
    const value = (rawToken ?? token).trim();
    if (!value) {
      toast('Escanea o pega el token QR', 'error');
      return;
    }
    setScanning(true);
    setScan(null);
    try {
      const result = await api.post<{ data: ScanResult }>('/api/v1/partner/scan', {
        token: value,
        expectedPurpose: purpose,
        branchId: branchId || undefined,
      });
      setScan(result.data);
      setForm((prev) => ({
        ...prev,
        isNew: result.data.order.buyer.deliveryMethod === 'PICKUP' ? true : prev.isNew,
        carrierId: prev.carrierId,
      }));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'QR inválido', 'error');
    } finally {
      setScanning(false);
    }
  }

  async function uploadPhoto(file: File) {
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('kind', 'INSPECTION_PHOTO');
      const result = await api.upload<{ data: { id: string } }>('/api/v1/files', data);
      setPhotoIds((prev) => [...prev.slice(0, 7), result.data.id]);
      setPhotoNames((prev) => [...prev.slice(0, 7), file.name]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo subir la foto', 'error');
    }
  }

  async function submitInspection() {
    if (!scan) return;
    setSubmitting(true);
    try {
      await api.post('/api/v1/partner/inspections', {
        token,
        branchId: branchId || undefined,
        ...form,
        rejectionReason: form.accepted ? undefined : form.rejectionReason,
        photoFileIds: photoIds.length ? photoIds : undefined,
        carrierId: form.carrierId || undefined,
        trackingNumber: form.trackingNumber || undefined,
      });
      toast('Inspección registrada y orden actualizada');
      setScan(null);
      setToken('');
      setPhotoIds([]);
      setPhotoNames([]);
      setForm((prev) => ({ ...prev, conditionNotes: '', rejectionReason: '', trackingNumber: '' }));
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo registrar la inspección', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function confirmPickup() {
    if (!scan) return;
    if (!window.confirm('¿Confirmas que verificaste la identidad del comprador y entregas el producto? Se liberarán los fondos.')) return;
    setSubmitting(true);
    try {
      await api.post('/api/v1/partner/pickup', { token, branchId: branchId || undefined });
      toast('Entrega confirmada. Escrow liberado al vendedor.');
      setScan(null);
      setToken('');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo confirmar la entrega', 'error');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Operaciones</span>
          <h1>Escáner QR</h1>
          <p>Escanea el QR del vendedor para inspeccionar o el del comprador para entregar.</p>
        </div>
        <Field label="Sucursal operativa">
          <Select value={branchId} onChange={(event) => setBranchId(event.target.value)}>
            {branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name} · {branch.city}</option>)}
          </Select>
        </Field>
      </div>

      <div className="scanner-grid">
        <Card className="scanner-card">
          <div className="purpose-toggle">
            <button type="button" className={purpose === 'SELLER_DROP_OFF' ? 'active' : ''} onClick={() => { setPurpose('SELLER_DROP_OFF'); setScan(null); }}>
              <ShieldCheck size={17} /> QR del vendedor
            </button>
            <button type="button" className={purpose === 'BUYER_PICKUP' ? 'active' : ''} onClick={() => { setPurpose('BUYER_PICKUP'); setScan(null); }}>
              <QrCode size={17} /> QR del comprador
            </button>
          </div>
          <div id={readerId} className={`camera-reader ${cameraOn ? 'active' : ''}`} />
          {!cameraOn ? (
            <Button onClick={startCamera} className="btn-block"><Camera size={17} /> Activar cámara</Button>
          ) : (
            <Button variant="secondary" onClick={stopCamera} className="btn-block"><XCircle size={17} /> Detener cámara</Button>
          )}
          <div className="manual-token">
            <Field label="O pega el token QR manualmente">
              <Textarea
                rows={4}
                value={token}
                onChange={(event) => setToken(event.target.value)}
                placeholder="eyJ2IjoxLCJhbGciOiJBMjU2R0NNIn0..."
              />
            </Field>
            <Button onClick={() => runScan()} loading={scanning} variant="secondary" className="btn-block">
              <ScanLine size={17} /> Validar token
            </Button>
          </div>
          <Alert tone="info">
            El escaneo valida la firma HMAC, el cifrado AES-256, la expiración y el estado de la orden. Un QR no puede reutilizarse.
          </Alert>
        </Card>

        <div>
          {!scan ? (
            <Card className="scanner-placeholder">
              <ScanLine size={42} />
              <h3>Esperando un código QR</h3>
              <p>Escanea o pega el token para ver la orden y completar la operación.</p>
            </Card>
          ) : (
            <>
              <Card className="scan-result-card">
                <div className="card-head">
                  <h2>Orden {scan.order.orderNumber}</h2>
                  <Badge tone="info">{scan.order.status}</Badge>
                </div>
                <h3>{scan.order.productTitle}</h3>
                <div className="scan-data-grid">
                  <div><span>Comprador</span><strong>{scan.order.buyer?.fullName}</strong></div>
                  <div><span>Teléfono</span><strong>{scan.order.buyer.phone ?? '—'}</strong></div>
                  <div><span>Entrega</span><strong>{scan.order.deliveryMethod === 'SHIPPING' ? 'Envío' : 'Retiro'}</strong></div>
                  <div><span>Sucursal de retiro</span><strong>{scan.order.pickupBranch.name}</strong></div>
                  <div><span>Valor a liberar</span><strong>{scan.order.paymentCurrency === 'VES' ? ves(scan.order.totalVesCents) : money(scan.order.totalCents)}</strong><small>{scan.order.paymentCurrency === 'VES' ? 'Pago en bolívares · tasa congelada' : 'Pago en dólares'}</small></div>
                  <div><span>Notas</span><strong>{scan.order.buyer.notes || '—'}</strong></div>
                </div>
              </Card>

              {purpose === 'BUYER_PICKUP' ? (
                <Card className="pickup-card">
                  <h2>Confirmar entrega</h2>
                  <p>Verifica la identidad del comprador. Al confirmar, la orden se completa y el escrow se libera automáticamente.</p>
                  <Button variant="gold" className="btn-block btn-lg" loading={submitting} onClick={confirmPickup}>
                    <CheckCircle2 size={18} /> Confirmar entrega y liberar fondos
                  </Button>
                </Card>
              ) : (
                <Card>
                  <h2>Formulario de inspección física</h2>
                  <div className="form-stack">
                    <div className="inspection-toggles">
                      <label className="toggle-row">
                        <input type="checkbox" checked={form.matchesImages} onChange={(event) => setForm({ ...form, matchesImages: event.target.checked })} />
                        <span>El producto coincide con las imágenes del anuncio</span>
                      </label>
                      <label className="toggle-row">
                        <input type="checkbox" checked={form.hasDamage} onChange={(event) => setForm({ ...form, hasDamage: event.target.checked })} />
                        <span>Presenta daños o detalles</span>
                      </label>
                      <label className="toggle-row">
                        <input type="checkbox" checked={form.isNew} onChange={(event) => setForm({ ...form, isNew: event.target.checked })} />
                        <span>El producto es nuevo</span>
                      </label>
                    </div>
                    <Field label="Observaciones de condición" required>
                      <Textarea rows={3} value={form.conditionNotes} onChange={(event) => setForm({ ...form, conditionNotes: event.target.value })} required />
                    </Field>
                    <div className="photo-upload-row">
                      <label className="upload-box compact">
                        <Camera size={18} />
                        <span>Fotos de inspección ({photoIds.length})</span>
                        <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPhoto(file); }} />
                      </label>
                      {photoNames.map((name) => <small key={name}>{name}</small>)}
                    </div>
                    {scan.order.deliveryMethod === 'SHIPPING' && (
                      <div className="field-grid">
                        <Field label="Transportadora" required>
                          <Select value={form.carrierId} onChange={(event) => setForm({ ...form, carrierId: event.target.value })}>
                            {carriers.map((carrier) => <option key={carrier.id} value={carrier.id}>{carrier.name}</option>)}
                          </Select>
                        </Field>
                        <Field label="Número de tracking" required>
                          <Input value={form.trackingNumber} onChange={(event) => setForm({ ...form, trackingNumber: event.target.value })} />
                        </Field>
                      </div>
                    )}
                    <div className="inspection-decision">
                      <button type="button" className={form.accepted ? 'active' : ''} onClick={() => setForm({ ...form, accepted: true })}>
                        <CheckCircle2 size={18} /> Aprobar y despachar
                      </button>
                      <button type="button" className={!form.accepted ? 'active danger' : ''} onClick={() => setForm({ ...form, accepted: false })}>
                        <XCircle size={18} /> Rechazar producto
                      </button>
                    </div>
                    {!form.accepted && (
                      <Field label="Motivo del rechazo" required>
                        <Textarea rows={3} value={form.rejectionReason} onChange={(event) => setForm({ ...form, rejectionReason: event.target.value })} required />
                      </Field>
                    )}
                    <Button onClick={submitInspection} loading={submitting} className="btn-block">
                      {form.accepted ? <Truck size={17} /> : <XCircle size={17} />}
                      {form.accepted ? 'Registrar inspección y despachar' : 'Registrar rechazo'}
                    </Button>
                  </div>
                </Card>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
