import { useEffect, useState } from 'react';
import { FileCheck2, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { date, statusLabel } from '../../lib/format';
import { openProtectedFile } from '../../lib/files';
import { Badge, Button, Card, EmptyState, Field, Modal, Spinner, Textarea } from '../../components/ui';

interface Kyc {
  id: string;
  fullName: string;
  documentType: string;
  documentNumberLast4: string;
  address?: string;
  rifEncrypted?: string | null;
  status: string;
  submittedAt: string;
  user: { id: string; email: string; fullName: string; phone?: string; role: string; createdAt: string; isLegalEntity: boolean; companyName?: string };
  documentFrontUrl: string;
  documentBackUrl?: string;
  selfieUrl: string;
}

export default function AdminKycPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<Kyc[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Kyc | null>(null);
  const [approve, setApprove] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const result = await api.get<{ data: Kyc[] }>('/api/v1/admin/kyc?status=PENDING&pageSize=50');
      setItems(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function review() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/kyc/${selected.id}/review`, { approve, notes });
      toast(approve ? 'KYC aprobado' : 'KYC rechazado');
      setSelected(null);
      setNotes('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo revisar', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Cumplimiento</span><h1>Verificaciones KYC</h1><p>Revisa documentos, identidad y datos antes de aprobar.</p></div>
        <Badge tone="warn">{items.length} pendientes</Badge>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<ShieldCheck size={32} />} title="No hay KYC pendientes" description="Las nuevas verificaciones aparecerán aquí." />
      ) : (
        <div className="admin-review-grid">
          {items.map((kyc) => (
            <Card key={kyc.id} className="review-item-card">
              <div className="review-item-head">
                <div className="avatar large">{kyc.user.fullName.slice(0, 2).toUpperCase()}</div>
                <div>
                  <h3>{kyc.user.fullName}</h3>
                  <small>{kyc.user.email} · {kyc.user.phone ?? 'sin teléfono'}</small>
                </div>
                <Badge tone="warn">{statusLabel(kyc.status)}</Badge>
              </div>
              <div className="review-data">
                <div><span>Documento</span><strong>{kyc.documentType} ••••{kyc.documentNumberLast4}</strong></div>
                <div><span>Enviado</span><strong>{date(kyc.submittedAt, true)}</strong></div>
                <div><span>Cuenta</span><strong>{kyc.user.role}</strong></div>
                <div><span>Tipo</span><strong>{kyc.user.isLegalEntity ? kyc.user.companyName : 'Persona natural'}</strong></div>
              </div>
              <div className="document-links">
                <Button variant="secondary" size="sm" onClick={() => openProtectedFile(kyc.documentFrontUrl)}><FileCheck2 size={14} /> Documento frontal</Button>
                {kyc.documentBackUrl && <Button variant="secondary" size="sm" onClick={() => openProtectedFile(kyc.documentBackUrl!)}>Documento posterior</Button>}
                <Button variant="secondary" size="sm" onClick={() => openProtectedFile(kyc.selfieUrl)}>Selfie</Button>
              </div>
              <div className="button-row">
                <Button onClick={() => { setSelected(kyc); setApprove(true); }}>Revisar</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Revisión KYC" size="md">
        {selected && (
          <div className="form-stack">
            <p>Revisa la documentación de <strong>{selected.user.fullName}</strong> antes de decidir.</p>
            <div className="document-links">
              <Button variant="secondary" size="sm" onClick={() => openProtectedFile(selected.documentFrontUrl)}>Ver documento</Button>
              <Button variant="secondary" size="sm" onClick={() => openProtectedFile(selected.selfieUrl)}>Ver selfie</Button>
            </div>
            <div className="inspection-decision">
              <button type="button" className={approve ? 'active' : ''} onClick={() => setApprove(true)}><ShieldCheck size={17} /> Aprobar</button>
              <button type="button" className={!approve ? 'active danger' : ''} onClick={() => setApprove(false)}><XCircle size={17} /> Rechazar</button>
            </div>
            <Field label="Notas de revisión" required hint="Visible para el usuario si se rechaza.">
              <Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={review} disabled={notes.trim().length < 5}>{approve ? 'Aprobar KYC' : 'Rechazar KYC'}</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
