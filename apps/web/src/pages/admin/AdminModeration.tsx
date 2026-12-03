import { useEffect, useState } from 'react';
import { AlertTriangle, Building2, CheckCircle2, Plus, RefreshCw, Sparkles, Truck } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { date, money, statusLabel } from '../../lib/format';
import { openProtectedFile } from '../../lib/files';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Spinner, Textarea } from '../../components/ui';

interface AdminAppeal {
  id: string;
  reference: string;
  type: string;
  subject: string;
  description: string;
  status: string;
  createdAt: string;
  order?: { id: string; orderNumber: string; status: string; totalCents: number; escrowStatus: string } | null;
  openedBy: { fullName: string; email: string; role: string };
  against?: { fullName: string; email: string } | null;
  evidence: Array<{ id: string; url: string }>;
  _count?: { messages: number };
}

export function AdminAppealsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<AdminAppeal[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<AdminAppeal | null>(null);
  const [outcome, setOutcome] = useState<'BUYER' | 'SELLER' | 'REJECTED'>('BUYER');
  const [resolution, setResolution] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api.get<{ data: AdminAppeal[] }>('/api/v1/admin/appeals?pageSize=50');
    setItems(result.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function resolve() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/appeals/${selected.id}/resolve`, { outcome, resolution });
      toast('Apelación resuelta');
      setSelected(null);
      setResolution('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo resolver', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Resolución</span><h1>Apelaciones</h1><p>Analiza evidencias y decide sobre la liberación del escrow.</p></div>
        <Badge tone="danger">{items.filter((item) => ['OPEN', 'UNDER_REVIEW'].includes(item.status)).length} abiertas</Badge>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<CheckCircle2 size={32} />} title="Sin apelaciones" description="No hay disputas registradas." />
      ) : (
        <div className="appeals-list">
          {items.map((appeal) => (
            <Card key={appeal.id} className="admin-appeal-card">
              <div className="review-item-head">
                <span className="appeal-icon"><AlertTriangle size={20} /></span>
                <div><h3>{appeal.subject}</h3><small>{appeal.reference} · {appeal.type} · {date(appeal.createdAt, true)}</small></div>
                <Badge tone={appeal.status.startsWith('RESOLVED') || appeal.status === 'REJECTED' ? 'success' : 'warn'}>{statusLabel(appeal.status)}</Badge>
              </div>
              <p>{appeal.description.slice(0, 350)}…</p>
              <div className="order-meta-row">
                <span>Abierta por {appeal.openedBy.fullName} ({appeal.openedBy.role})</span>
                {appeal.against && <span>Contra {appeal.against.fullName}</span>}
                {appeal.order && <span>Orden {appeal.order.orderNumber} · {money(appeal.order.totalCents)} · Escrow {appeal.order.escrowStatus}</span>}
              </div>
              <div className="document-links">
                {appeal.evidence.map((evidence) => (
                  <Button key={evidence.id} variant="secondary" size="sm" onClick={() => openProtectedFile(evidence.url)}>Ver evidencia</Button>
                ))}
                {['OPEN', 'UNDER_REVIEW'].includes(appeal.status) && (
                  <Button size="sm" onClick={() => { setSelected(appeal); setOutcome(appeal.type === 'ORDER' ? 'BUYER' : 'REJECTED'); }}>Resolver</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Resolver apelación" size="md">
        {selected && (
          <div className="form-stack">
            <p><strong>{selected.subject}</strong></p>
            <div className="inspection-decision three">
              <button type="button" className={outcome === 'BUYER' ? 'active' : ''} onClick={() => setOutcome('BUYER')}>A favor del comprador</button>
              <button type="button" className={outcome === 'SELLER' ? 'active' : ''} onClick={() => setOutcome('SELLER')}>A favor del vendedor</button>
              <button type="button" className={outcome === 'REJECTED' ? 'active danger' : ''} onClick={() => setOutcome('REJECTED')}>Rechazar apelación</button>
            </div>
            <Alert tone="warn">
              {outcome === 'BUYER'
                ? 'Se reembolsará el total custodiado al comprador.'
                : outcome === 'SELLER'
                  ? 'Se liberarán los fondos al vendedor y la orden se completará.'
                  : 'No se moverán fondos. La orden vuelve a su estado anterior.'}
            </Alert>
            <Field label="Resolución / fundamento" required>
              <Textarea rows={5} value={resolution} onChange={(event) => setResolution(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={resolve} disabled={resolution.trim().length < 10}>Confirmar resolución</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

interface Partner {
  id: string;
  businessName: string;
  rif?: string;
  status: string;
  createdAt: string;
  user: { fullName: string; email: string; phone?: string; status: string };
  branches: Array<{ id: string; name: string; code: string; city: string; state: string; isActive: boolean }>;
}

interface Carrier {
  id: string;
  name: string;
  code: string;
  phone?: string;
  baseFeeCents: number;
  isActive: boolean;
}

export function AdminPartnersPage() {
  const { toast } = useToast();
  const [partners, setPartners] = useState<Partner[]>([]);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState<'partner' | 'carrier' | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    businessName: '',
    rif: '',
    phone: '',
    branchName: '',
    branchCode: '',
    branchAddress: '',
    branchCity: '',
    branchState: '',
  });
  const [carrierForm, setCarrierForm] = useState({ name: '', code: '', phone: '', baseFee: '5.00' });

  async function load() {
    const [partnerResult, carrierResult] = await Promise.all([
      api.get<{ data: Partner[] }>('/api/v1/admin/config/partners'),
      api.get<{ data: Carrier[] }>('/api/v1/admin/config/carriers'),
    ]);
    setPartners(partnerResult.data);
    setCarriers(carrierResult.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function createPartner(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api.post<{ meta?: { temporaryPassword: string } }>('/api/v1/admin/config/partners', {
        fullName: form.fullName,
        email: form.email,
        password: form.password || undefined,
        businessName: form.businessName,
        rif: form.rif || undefined,
        phone: form.phone || undefined,
        branch: {
          name: form.branchName,
          code: form.branchCode.toUpperCase(),
          address: form.branchAddress,
          city: form.branchCity,
          state: form.branchState,
        },
      });
      if (result.meta?.temporaryPassword) {
        window.alert(`Aliado creado. Contraseña temporal (cópiala ahora):\n\n${result.meta.temporaryPassword}`);
      }
      toast('Aliado comercial creado');
      setModal(null);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear el aliado', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function createCarrier(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/admin/config/carriers', {
        name: carrierForm.name,
        code: carrierForm.code.toUpperCase(),
        phone: carrierForm.phone || undefined,
        baseFeeCents: Math.round(Number(carrierForm.baseFee) * 100),
      });
      toast('Transportadora creada');
      setModal(null);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Red aliada</span><h1>Aliados y transportadoras</h1><p>Administra sucursales, cuentas operativas y empresas de envío.</p></div>
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setModal('carrier')}><Truck size={16} /> Transportadora</Button>
          <Button onClick={() => setModal('partner')}><Plus size={16} /> Nuevo aliado</Button>
        </div>
      </div>
      <div className="partner-admin-grid">
        <div>
          <h2>Aliados comerciales</h2>
          {partners.map((partner) => (
            <Card key={partner.id} className="partner-admin-card">
              <div className="review-item-head">
                <span className="branch-icon"><Building2 size={19} /></span>
                <div><h3>{partner.businessName}</h3><small>{partner.user.fullName} · {partner.user.email}</small></div>
                <Badge tone={partner.status === 'ACTIVE' ? 'success' : 'warn'}>{statusLabel(partner.status)}</Badge>
              </div>
              <div className="branch-list-mini">
                {partner.branches.map((branch) => <span key={branch.id}>{branch.name} · {branch.city} ({branch.code})</span>)}
              </div>
            </Card>
          ))}
        </div>
        <div>
          <h2>Transportadoras</h2>
          {carriers.map((carrier) => (
            <Card key={carrier.id} className="carrier-admin-card">
              <div><strong>{carrier.name}</strong><small>{carrier.code} · {money(carrier.baseFeeCents)} base</small></div>
              <Badge tone={carrier.isActive ? 'success' : 'neutral'}>{carrier.isActive ? 'Activa' : 'Inactiva'}</Badge>
            </Card>
          ))}
        </div>
      </div>

      <Modal open={modal === 'partner'} onClose={() => setModal(null)} title="Crear aliado comercial" size="lg">
        <form onSubmit={createPartner} className="form-stack">
          <h3>Datos de la cuenta</h3>
          <div className="field-grid">
            <Field label="Nombre del responsable" required><Input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required /></Field>
            <Field label="Correo de acceso" required><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} required /></Field>
          </div>
          <div className="field-grid">
            <Field label="Contraseña temporal" hint="Opcional. Si se omite, se genera una y se muestra una vez."><Input type="text" value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} /></Field>
            <Field label="Teléfono"><Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
          </div>
          <h3>Negocio</h3>
          <div className="field-grid">
            <Field label="Razón comercial" required><Input value={form.businessName} onChange={(event) => setForm({ ...form, businessName: event.target.value })} required /></Field>
            <Field label="RIF"><Input value={form.rif} onChange={(event) => setForm({ ...form, rif: event.target.value })} /></Field>
          </div>
          <h3>Primera sucursal</h3>
          <div className="field-grid">
            <Field label="Nombre" required><Input value={form.branchName} onChange={(event) => setForm({ ...form, branchName: event.target.value })} required /></Field>
            <Field label="Código" required hint="Mayúsculas, sin espacios"><Input value={form.branchCode} onChange={(event) => setForm({ ...form, branchCode: event.target.value.toUpperCase() })} required /></Field>
          </div>
          <Field label="Dirección" required><Input value={form.branchAddress} onChange={(event) => setForm({ ...form, branchAddress: event.target.value })} required /></Field>
          <div className="field-grid">
            <Field label="Ciudad" required><Input value={form.branchCity} onChange={(event) => setForm({ ...form, branchCity: event.target.value })} required /></Field>
            <Field label="Estado" required><Input value={form.branchState} onChange={(event) => setForm({ ...form, branchState: event.target.value })} required /></Field>
          </div>
          <Button type="submit" loading={busy}>Crear aliado</Button>
        </form>
      </Modal>

      <Modal open={modal === 'carrier'} onClose={() => setModal(null)} title="Nueva transportadora" size="md">
        <form onSubmit={createCarrier} className="form-stack">
          <Field label="Nombre" required><Input value={carrierForm.name} onChange={(event) => setCarrierForm({ ...carrierForm, name: event.target.value })} required /></Field>
          <Field label="Código" required><Input value={carrierForm.code} onChange={(event) => setCarrierForm({ ...carrierForm, code: event.target.value.toUpperCase() })} required /></Field>
          <div className="field-grid">
            <Field label="Teléfono"><Input value={carrierForm.phone} onChange={(event) => setCarrierForm({ ...carrierForm, phone: event.target.value })} /></Field>
            <Field label="Tarifa base (USD)" required><Input type="number" step="0.01" value={carrierForm.baseFee} onChange={(event) => setCarrierForm({ ...carrierForm, baseFee: event.target.value })} required /></Field>
          </div>
          <Button type="submit" loading={busy}>Crear transportadora</Button>
        </form>
      </Modal>
    </div>
  );
}

interface ForumItem {
  id: string;
  title: string;
  body: string;
  category: string;
  status: string;
  upvotes: number;
  aiCluster?: string;
  aiPriority?: number;
  aiSummary?: string;
  createdAt: string;
  author: { fullName: string; email: string };
}

export function AdminForumPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<ForumItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<any>(null);

  async function load() {
    const result = await api.get<{ data: ForumItem[] }>('/api/v1/admin/config/forum?pageSize=100');
    setItems(result.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function analyze() {
    setAnalyzing(true);
    try {
      const result = await api.post<{ data: any }>('/api/v1/admin/config/forum/analyze');
      setAnalysis(result.data);
      toast('Análisis de IA generado');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo analizar', 'error');
    } finally {
      setAnalyzing(false);
    }
  }

  async function update(id: string, status: string) {
    await api.patch(`/api/v1/admin/config/forum/${id}`, { status });
    await load();
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Comunidad</span><h1>Foro + IA</h1><p>Agrupa sugerencias, prioriza temas y actualiza el roadmap.</p></div>
        <Button onClick={analyze} loading={analyzing}><Sparkles size={16} /> Analizar con IA</Button>
      </div>
      {analysis && (
        <Card className="ai-analysis-card">
          <h2><Sparkles size={18} /> Último análisis</h2>
          <p>{analysis.summary}</p>
          <div className="ai-clusters">
            {analysis.clusters?.map((cluster: any) => (
              <div key={cluster.theme}>
                <strong>{cluster.theme}</strong>
                <Badge tone="warn">Prioridad {cluster.priority}/5</Badge>
                <span>{cluster.count} sugerencias</span>
                <p>{cluster.recommendation}</p>
              </div>
            ))}
          </div>
          <small className="muted">Generado por {analysis.generatedBy === 'deepseek' ? 'DeepSeek' : 'clustering local'}</small>
        </Card>
      )}
      <div className="admin-table-card">
        {items.map((item) => (
          <Card key={item.id} className="suggestion-admin-row">
            <div>
              <div className="order-title-row"><strong>{item.title}</strong><Badge tone="neutral">{item.category}</Badge>{item.aiCluster && <Badge tone="gold">{item.aiCluster}</Badge>}</div>
              <small>{item.author.fullName} · {item.upvotes} votos · {date(item.createdAt)}</small>
              <p>{item.body.slice(0, 220)}</p>
              {item.aiSummary && <p className="muted"><Sparkles size={12} /> {item.aiSummary}</p>}
            </div>
            <Select value={item.status} onChange={(event) => update(item.id, event.target.value)}>
              <option value="OPEN">Abierta</option>
              <option value="PLANNED">Planificada</option>
              <option value="IN_PROGRESS">En progreso</option>
              <option value="COMPLETED">Completada</option>
              <option value="REJECTED">Rechazada</option>
            </Select>
          </Card>
        ))}
        {items.length === 0 && <EmptyState icon={<Sparkles size={30} />} title="Sin sugerencias" description="La comunidad aún no ha publicado ideas." />}
      </div>
    </div>
  );
}

interface AuditLog {
  id: string;
  action: string;
  entityType: string;
  entityId?: string;
  actor?: { fullName: string; email: string; role: string };
  ip?: string;
  createdAt: string;
  after?: unknown;
}

export function AdminAuditPage() {
  const [items, setItems] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState('');

  useEffect(() => {
    setLoading(true);
    const params = new URLSearchParams({ pageSize: '100' });
    if (action) params.set('action', action);
    api
      .get<{ data: AuditLog[] }>(`/api/v1/admin/config/audit-logs?${params}`)
      .then((result) => setItems(result.data))
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, [action]);

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Trazabilidad</span><h1>Auditoría</h1><p>Registro inmutable de acciones financieras y administrativas.</p></div>
        <Input placeholder="Filtrar por acción" value={action} onChange={(event) => setAction(event.target.value)} />
      </div>
      {loading ? <Spinner /> : (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Actor</th><th>Acción</th><th>Entidad</th><th>IP</th></tr></thead>
              <tbody>
                {items.map((log) => (
                  <tr key={log.id}>
                    <td>{date(log.createdAt, true)}</td>
                    <td>{log.actor ? `${log.actor.fullName} (${log.actor.role})` : 'Sistema'}</td>
                    <td><Badge tone="neutral">{log.action}</Badge></td>
                    <td>{log.entityType}{log.entityId ? ` · ${log.entityId.slice(0, 8)}…` : ''}</td>
                    <td>{log.ip ?? '—'}</td>
                  </tr>
                ))}
                {items.length === 0 && <tr><td colSpan={5} className="muted">Sin registros.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
