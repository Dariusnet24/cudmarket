import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, FileUp, MessageSquare } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Order } from '../types';
import { date, statusLabel } from '../lib/format';
import { Alert, Badge, Button, Card, EmptyState, Field, Input, Select, Spinner, Textarea } from '../components/ui';

interface Appeal {
  id: string;
  reference: string;
  type: string;
  subject: string;
  description: string;
  status: string;
  resolution?: string | null;
  order?: { id: string; orderNumber: string; productTitle: string; totalCents: number; status: string } | null;
  openedBy: { fullName: string };
  against?: { fullName: string } | null;
  evidence: Array<{ id: string; url: string }>;
  messages: Array<{ id: string; body: string; isInternal: boolean; createdAt: string; authorId: string }>;
  createdAt: string;
  resolvedAt?: string | null;
}

export function AppealsPage() {
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api
      .get<{ data: Appeal[] }>('/api/v1/appeals?pageSize=30')
      .then((result) => setAppeals(result.data))
      .catch(() => setAppeals([]))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Resolución de conflictos</span>
          <h1>Apelaciones</h1>
          <p>Abre una disputa por un pedido o por la reputación de un usuario, con evidencia.</p>
        </div>
        <Link to="/app/appeals/new" className="btn btn-primary"><AlertTriangle size={17} /> Nueva apelación</Link>
      </div>
      {appeals.length === 0 ? (
        <EmptyState
          icon={<CheckCircle2 size={32} />}
          title="No tienes apelaciones"
          description="Si algo no coincide con lo anunciado, puedes abrir una apelación con evidencia."
          action={<Link to="/app/appeals/new" className="btn btn-primary">Abrir apelación</Link>}
        />
      ) : (
        <div className="appeals-list">
          {appeals.map((appeal) => (
            <Link to={`/app/appeals/${appeal.id}`} key={appeal.id} className="appeal-row">
              <div className="appeal-icon"><AlertTriangle size={20} /></div>
              <div>
                <div className="order-title-row">
                  <strong>{appeal.subject}</strong>
                  <Badge tone={appeal.status.startsWith('RESOLVED') || appeal.status === 'REJECTED' ? 'success' : 'warn'}>{statusLabel(appeal.status)}</Badge>
                </div>
                <small>{appeal.reference} · {appeal.type === 'ORDER' ? appeal.order?.orderNumber : 'Reputación'} · {date(appeal.createdAt)}</small>
                {appeal.resolution && <p className="muted">{appeal.resolution.slice(0, 200)}</p>}
              </div>
              <MessageSquare size={17} />
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

export function AppealNewPage() {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [orders, setOrders] = useState<Order[]>([]);
  const [type, setType] = useState<'ORDER' | 'REPUTATION'>(params.get('orderId') ? 'ORDER' : 'ORDER');
  const [form, setForm] = useState({
    orderId: params.get('orderId') ?? '',
    againstUserId: '',
    subject: '',
    description: '',
  });
  const [evidence, setEvidence] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get<{ data: Order[] }>('/api/v1/orders?pageSize=50').then((result) => setOrders(result.data));
  }, []);

  async function uploadEvidence(file: File) {
    try {
      const data = new FormData();
      data.append('file', file);
      data.append('kind', 'APPEAL_EVIDENCE');
      const result = await api.upload<{ data: { id: string } }>('/api/v1/files', data);
      setEvidence((prev) => [...prev.slice(0, 7), result.data.id]);
      toast('Evidencia cargada');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cargar la evidencia', 'error');
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api.post<{ data: Appeal }>('/api/v1/appeals', {
        type,
        orderId: type === 'ORDER' ? form.orderId : undefined,
        againstUserId: type === 'REPUTATION' ? form.againstUserId : undefined,
        subject: form.subject,
        description: form.description,
        evidenceFileIds: evidence.length ? evidence : undefined,
      });
      toast('Apelación creada. El equipo la revisará.');
      navigate(`/app/appeals/${result.data.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear la apelación', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <Link to="/app/appeals" className="back-link"><ArrowLeft size={16} /> Volver a apelaciones</Link>
      <div className="page-header">
        <div><span className="eyebrow">Nueva disputa</span><h1>Abrir una apelación</h1><p>Describe el problema con el mayor detalle posible y adjunta evidencia.</p></div>
      </div>
      <div className="appeal-form-grid">
        <Card>
          <form onSubmit={submit} className="form-stack">
            <Field label="Tipo de apelación" required>
              <Select value={type} onChange={(event) => setType(event.target.value as 'ORDER' | 'REPUTATION')}>
                <option value="ORDER">Problema con un pedido</option>
                <option value="REPUTATION">Problema de reputación</option>
              </Select>
            </Field>
            {type === 'ORDER' ? (
              <Field label="Orden" required>
                <Select value={form.orderId} onChange={(event) => setForm({ ...form, orderId: event.target.value })} required>
                  <option value="">Selecciona una orden</option>
                  {orders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} · {order.productTitle}</option>)}
                </Select>
              </Field>
            ) : (
              <Field label="ID del usuario contra quien apelas" required hint="Puedes encontrarlo en su perfil o solicitar soporte.">
                <Input value={form.againstUserId} onChange={(event) => setForm({ ...form, againstUserId: event.target.value })} required />
              </Field>
            )}
            <Field label="Asunto" required>
              <Input value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} minLength={8} maxLength={180} required />
            </Field>
            <Field label="Descripción detallada" required hint="Incluye qué esperabas, qué recibiste y cualquier comunicación relevante.">
              <Textarea rows={7} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} minLength={30} maxLength={5000} required />
            </Field>
            <Field label="Evidencias" hint="Fotos, capturas o documentos. Máximo 8 archivos.">
              <label className="upload-box">
                <FileUp size={22} />
                <strong>Adjuntar evidencia ({evidence.length})</strong>
                <small>JPG, PNG, WEBP o PDF · máx. 25MB</small>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadEvidence(file); }} />
              </label>
            </Field>
            <Alert tone="warn">Las apelaciones sobre órdenes en custodia bloquean la liberación de fondos hasta la resolución.</Alert>
            <Button type="submit" loading={busy} className="btn-block">Enviar apelación</Button>
          </form>
        </Card>
        <aside>
          <Card>
            <h2>Qué incluir</h2>
            <ul className="check-list small">
              <li>Fotos del producto recibido vs. el anuncio.</li>
              <li>Capturas de la conversación con la otra parte.</li>
              <li>Número de orden y fecha de entrega.</li>
              <li>Descripción objetiva de la diferencia.</li>
            </ul>
            <h3>Tiempos</h3>
            <p>El equipo revisa las apelaciones en orden de llegada. Recibirás notificaciones dentro de la plataforma.</p>
          </Card>
        </aside>
      </div>
    </div>
  );
}

export function AppealDetailPage() {
  const { id } = useParams();
  const { toast } = useToast();
  const [appeal, setAppeal] = useState<Appeal | null>(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  async function load() {
    try {
      const result = await api.get<{ data: Appeal }>(`/api/v1/appeals/${id}`);
      setAppeal(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      await api.post(`/api/v1/appeals/${id}/messages`, { body: message });
      setMessage('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo enviar', 'error');
    } finally {
      setSending(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  if (!appeal) return <div className="page-pad">Apelación no encontrada.</div>;

  return (
    <div>
      <Link to="/app/appeals" className="back-link"><ArrowLeft size={16} /> Volver</Link>
      <div className="page-header">
        <div>
          <span className="eyebrow">{appeal.reference}</span>
          <h1>{appeal.subject}</h1>
          <p>{appeal.type === 'ORDER' ? `Orden ${appeal.order?.orderNumber}` : 'Apelación de reputación'} · {date(appeal.createdAt, true)}</p>
        </div>
        <Badge tone={appeal.status.startsWith('RESOLVED') ? 'success' : 'warn'}>{statusLabel(appeal.status)}</Badge>
      </div>
      <div className="appeal-detail-grid">
        <Card>
          <h2>Descripción</h2>
          <p className="long-text">{appeal.description}</p>
          {appeal.evidence.length > 0 && (
            <>
              <h3>Evidencias</h3>
              <div className="evidence-grid">
                {appeal.evidence.map((item) => (
                  <a key={item.id} href={item.url} target="_blank" rel="noreferrer">Ver evidencia</a>
                ))}
              </div>
            </>
          )}
          {appeal.resolution && (
            <div className="resolution-box">
              <h3>Resolución</h3>
              <p>{appeal.resolution}</p>
            </div>
          )}
          <h2>Conversación</h2>
          <div className="appeal-messages">
            {appeal.messages.map((item) => (
              <div key={item.id} className={`appeal-message ${item.isInternal ? 'internal' : ''}`}>
                <p>{item.body}</p>
                <small>{item.isInternal ? 'Nota interna' : 'Mensaje'} · {date(item.createdAt, true)}</small>
              </div>
            ))}
            {appeal.messages.length === 0 && <p className="muted">Sin mensajes aún.</p>}
          </div>
          {['OPEN', 'UNDER_REVIEW'].includes(appeal.status) && (
            <form onSubmit={send} className="comment-form">
              <Textarea rows={3} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Añade información o responde…" required />
              <Button type="submit" loading={sending}>Enviar mensaje</Button>
            </form>
          )}
        </Card>
        <aside>
          <Card>
            <h2>Resumen</h2>
            <div className="profile-facts">
              <div><span>Estado</span><strong>{statusLabel(appeal.status)}</strong></div>
              <div><span>Tipo</span><strong>{appeal.type === 'ORDER' ? 'Pedido' : 'Reputación'}</strong></div>
              {appeal.order && <div><span>Orden</span><strong>{appeal.order.orderNumber}</strong></div>}
              <div><span>Abierta por</span><strong>{appeal.openedBy.fullName}</strong></div>
              {appeal.against && <div><span>Contra</span><strong>{appeal.against.fullName}</strong></div>}
            </div>
          </Card>
        </aside>
      </div>
    </div>
  );
}
