import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, ShieldCheck, Upload, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { date, statusLabel } from '../lib/format';
import { Alert, Badge, Button, Card, Field, Input, Spinner, Textarea } from '../components/ui';

interface KycSubmission {
  id: string;
  status: string;
  fullName: string;
  documentType: string;
  documentNumberLast4: string;
  reviewNotes?: string | null;
  submittedAt: string;
  reviewedAt?: string | null;
}

export default function KycPage() {
  const { user, reload } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [kycStatus, setKycStatus] = useState('NOT_SUBMITTED');
  const [submission, setSubmission] = useState<KycSubmission | null>(null);
  const [form, setForm] = useState({
    fullName: '',
    documentType: 'CEDULA',
    documentNumber: '',
    rif: '',
    birthDate: '',
    address: '',
  });
  const [files, setFiles] = useState<{ front?: string; back?: string; selfie?: string }>({});
  const [uploading, setUploading] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const result = await api.get<{ data: { kycStatus: string; submission: KycSubmission | null } }>('/api/v1/users/kyc');
      setKycStatus(result.data.kycStatus);
      setSubmission(result.data.submission);
      if (result.data.submission) {
        setForm((prev) => ({ ...prev, fullName: result.data.submission?.fullName ?? user?.fullName ?? '' }));
      } else if (user) {
        setForm((prev) => ({ ...prev, fullName: user.fullName }));
      }
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [user?.id]);

  async function upload(kind: 'KYC_DOCUMENT' | 'SELFIE', slot: 'front' | 'back' | 'selfie', file: File) {
    setUploading(slot);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', kind);
      const result = await api.upload<{ data: { id: string } }>('/api/v1/files', formData);
      setFiles((prev) => ({ ...prev, [slot]: result.data.id }));
      toast('Archivo cargado correctamente');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cargar el archivo', 'error');
    } finally {
      setUploading(null);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!files.front || !files.selfie) {
      toast('Debes cargar el documento frontal y la selfie', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/v1/users/kyc', {
        ...form,
        birthDate: form.birthDate || undefined,
        rif: form.rif || undefined,
        documentFrontFileId: files.front,
        documentBackFileId: files.back,
        selfieFileId: files.selfie,
      });
      toast('KYC enviado. Revisaremos tu identidad en breve.');
      await Promise.all([load(), reload()]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo enviar el KYC', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  const approved = kycStatus === 'APPROVED';
  const pending = kycStatus === 'PENDING';

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Identidad</span>
          <h1>Verificación KYC</h1>
          <p>Necesaria para comprar, vender y retirar fondos. Tus datos se almacenan cifrados.</p>
        </div>
        <Badge tone={approved ? 'success' : pending ? 'warn' : kycStatus === 'REJECTED' ? 'danger' : 'neutral'}>
          {statusLabel(kycStatus)}
        </Badge>
      </div>

      <div className="kyc-grid">
        <div>
          {approved && (
            <Card className="kyc-success">
              <CheckCircle2 size={40} />
              <h2>Identidad verificada</h2>
              <p>Tu KYC fue aprobado. Ya puedes operar con custodia en CUDMarket.</p>
            </Card>
          )}
          {pending && submission && (
            <Card className="kyc-pending">
              <ShieldCheck size={38} />
              <h2>Verificación en revisión</h2>
              <p>Recibimos tu documentación el {date(submission.submittedAt, true)}. Un administrador la revisará pronto.</p>
              <div className="kyc-summary">
                <div><span>Documento</span><strong>{submission.documentType} ••••{submission.documentNumberLast4}</strong></div>
                <div><span>Estado</span><strong>{statusLabel(submission.status)}</strong></div>
              </div>
            </Card>
          )}
          {kycStatus === 'REJECTED' && submission && (
            <Alert tone="danger" title="KYC rechazado">
              {submission.reviewNotes || 'La documentación no pudo ser validada. Corrige los datos e intenta nuevamente.'}
            </Alert>
          )}
          {!approved && !pending && (
            <Card>
              <h2>Datos de identidad</h2>
              <form onSubmit={submit} className="form-stack">
                <Field label="Nombre completo (como figura en el documento)" required>
                  <Input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required />
                </Field>
                <div className="field-grid">
                  <Field label="Tipo de documento" required>
                    <select className="input" value={form.documentType} onChange={(event) => setForm({ ...form, documentType: event.target.value })}>
                      <option value="CEDULA">Cédula de identidad</option>
                      <option value="PASSPORT">Pasaporte</option>
                      <option value="RIF">RIF</option>
                    </select>
                  </Field>
                  <Field label="Número de documento" required>
                    <Input value={form.documentNumber} onChange={(event) => setForm({ ...form, documentNumber: event.target.value })} placeholder="V-12345678" required />
                  </Field>
                </div>
                <div className="field-grid">
                  <Field label="RIF (si aplica)">
                    <Input value={form.rif} onChange={(event) => setForm({ ...form, rif: event.target.value })} placeholder="J-12345678-9" />
                  </Field>
                  <Field label="Fecha de nacimiento">
                    <Input type="date" value={form.birthDate} onChange={(event) => setForm({ ...form, birthDate: event.target.value })} />
                  </Field>
                </div>
                <Field label="Dirección">
                  <Textarea rows={2} value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} />
                </Field>

                <h3>Documentos</h3>
                <div className="upload-grid">
                  <UploadBox
                    label="Documento frontal"
                    required
                    uploaded={Boolean(files.front)}
                    loading={uploading === 'front'}
                    onFile={(file) => upload('KYC_DOCUMENT', 'front', file)}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                  />
                  <UploadBox
                    label="Documento posterior"
                    uploaded={Boolean(files.back)}
                    loading={uploading === 'back'}
                    onFile={(file) => upload('KYC_DOCUMENT', 'back', file)}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                  />
                  <UploadBox
                    label="Selfie con documento"
                    required
                    uploaded={Boolean(files.selfie)}
                    loading={uploading === 'selfie'}
                    onFile={(file) => upload('SELFIE', 'selfie', file)}
                    accept="image/jpeg,image/png,image/webp"
                  />
                </div>
                <Alert tone="info">
                  Asegúrate de que las fotos sean legibles y que tu rostro se vea claramente. Los datos se cifran con AES-256.
                </Alert>
                <Button type="submit" loading={busy} className="btn-block">
                  <ShieldCheck size={17} /> Enviar verificación
                </Button>
              </form>
            </Card>
          )}
        </div>
        <aside>
          <Card className="kyc-info-card">
            <h2>¿Por qué verificamos?</h2>
            <ul className="check-list">
              <li><CheckCircle2 /> Protegemos compradores y vendedores de fraude.</li>
              <li><CheckCircle2 /> Cumplimos normas de prevención de lavado.</li>
              <li><CheckCircle2 /> El QR de retiro queda ligado a tu identidad.</li>
              <li><CheckCircle2 /> Los datos bancarios se guardan cifrados.</li>
            </ul>
            <h3>Datos protegidos</h3>
            <p>Tu número de documento y RIF se almacenan cifrados. Solo el equipo autorizado puede revisarlos.</p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

function UploadBox({
  label,
  required,
  uploaded,
  loading,
  onFile,
  accept,
}: {
  label: string;
  required?: boolean;
  uploaded: boolean;
  loading: boolean;
  onFile: (file: File) => void;
  accept: string;
}) {
  return (
    <label className={`upload-box ${uploaded ? 'uploaded' : ''}`}>
      {uploaded ? <CheckCircle2 size={22} /> : loading ? <span className="spinner" /> : <Upload size={22} />}
      <strong>{label}{required ? ' *' : ''}</strong>
      <small>{uploaded ? 'Archivo cargado' : loading ? 'Subiendo…' : 'Haz clic para seleccionar'}</small>
      <input
        type="file"
        accept={accept}
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onFile(file);
        }}
      />
    </label>
  );
}
