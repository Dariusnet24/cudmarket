import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowUp, MessageSquare, Plus, Sparkles, ThumbsUp } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import type { Pagination } from '../types';
import { relativeDate, statusLabel } from '../lib/format';
import { Badge, Button, Card, EmptyState, Field, Input, Modal, Select, Spinner, Textarea } from '../components/ui';

interface Suggestion {
  id: string;
  title: string;
  body: string;
  category: string;
  status: string;
  upvotes: number;
  aiCluster?: string | null;
  aiPriority?: number;
  aiSummary?: string | null;
  isPinned: boolean;
  createdAt: string;
  author: { fullName: string; avatarUrl?: string | null };
  _count?: { comments: number };
  hasVoted?: boolean;
}

interface SuggestionComment {
  id: string;
  body: string;
  createdAt: string;
  author: { fullName: string };
}

interface SuggestionDetail extends Suggestion {
  comments: SuggestionComment[];
}

export function ForumPage() {
  const { user } = useAuth();
  const { toast } = useToast();
  const navigate = useNavigate();
  const [items, setItems] = useState<Suggestion[]>([]);
  const [meta, setMeta] = useState<Pagination | null>(null);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState('top');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(false);
  const [form, setForm] = useState({ title: '', body: '', category: 'GENERAL' });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams({ sort, pageSize: '20' });
      if (status) params.set('status', status);
      const result = await api.get<{ data: Suggestion[]; meta: Pagination }>(
        `/api/v1/forum?${params}`,
      );
      setItems(result.data);
      setMeta(result.meta);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [sort, status]);

  async function vote(id: string, event: React.MouseEvent) {
    event.preventDefault();
    if (!user) {
      navigate('/login?next=/forum');
      return;
    }
    try {
      const result = await api.post<{ data: { voted: boolean; upvotes: number } }>(
        `/api/v1/forum/${id}/vote`,
      );
      setItems((prev) =>
        prev.map((item) =>
          item.id === id
            ? { ...item, upvotes: result.data.upvotes, hasVoted: result.data.voted }
            : item,
        ),
      );
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo votar', 'error');
    }
  }

  async function create(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await api.post<{ data: Suggestion }>('/api/v1/forum', form);
      toast('Sugerencia publicada. ¡Gracias por ayudar a mejorar CUDMarket!');
      setModal(false);
      setForm({ title: '', body: '', category: 'GENERAL' });
      navigate(`/forum/${result.data.id}`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo publicar', 'error');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="forum-page">
      <div className="forum-hero">
        <div className="container">
          <div className="forum-hero-grid">
            <div>
              <span className="hero-kicker"><Sparkles size={15} /> Comunidad + inteligencia artificial</span>
              <h1>Tu voz construye CUDMarket</h1>
              <p>
                Propón mejoras, vota las ideas que más te importan y deja que la IA agrupe las
                sugerencias repetidas para priorizarlas.
              </p>
              <Button onClick={() => (user ? setModal(true) : navigate('/login?next=/forum'))}>
                <Plus size={17} /> Proponer una mejora
              </Button>
            </div>
            <Card className="forum-ai-card">
              <span className="mini-label"><Sparkles size={13} /> IA de priorización</span>
              <h3>Las ideas más repetidas suben primero</h3>
              <p>
                El equipo administrador analiza clústeres de sugerencias, votos y temas recurrentes
                para decidir el roadmap.
              </p>
              <div className="forum-ai-bars">
                <div><span>Pagos</span><span style={{ width: '82%' }} /></div>
                <div><span>Envíos</span><span style={{ width: '64%' }} /></div>
                <div><span>Búsqueda</span><span style={{ width: '48%' }} /></div>
              </div>
            </Card>
          </div>
        </div>
      </div>
      <div className="container page-pad">
        <div className="forum-toolbar">
          <div className="tabs">
            {[
              ['', 'Todas'],
              ['OPEN', 'Abiertas'],
              ['PLANNED', 'Planificadas'],
              ['IN_PROGRESS', 'En progreso'],
              ['COMPLETED', 'Completadas'],
            ].map(([value, label]) => (
              <button
                key={label}
                type="button"
                className={status === value ? 'active' : ''}
                onClick={() => setStatus(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <Select value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="top">Más votadas</option>
            <option value="recent">Más recientes</option>
          </Select>
        </div>
        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <EmptyState
            icon={<MessageSquare size={32} />}
            title="Sé el primero en proponer una idea"
            description="Tu sugerencia puede definir la próxima mejora de CUDMarket."
            action={<Button onClick={() => setModal(true)}>Crear sugerencia</Button>}
          />
        ) : (
          <div className="suggestion-list">
            {items.map((item) => (
              <Card key={item.id} className={`suggestion-card ${item.isPinned ? 'pinned' : ''}`}>
                <button
                  type="button"
                  className={`vote-btn ${item.hasVoted ? 'voted' : ''}`}
                  onClick={(event) => vote(item.id, event)}
                >
                  <ArrowUp size={18} />
                  <span>{item.upvotes}</span>
                </button>
                <div className="suggestion-body">
                  <div className="suggestion-meta">
                    <Badge tone={item.status === 'COMPLETED' ? 'success' : item.status === 'REJECTED' ? 'danger' : 'info'}>
                      {statusLabel(item.status)}
                    </Badge>
                    <span>{item.category}</span>
                    {item.aiCluster && <span className="ai-chip"><Sparkles size={11} /> {item.aiCluster}</span>}
                  </div>
                  <Link to={`/forum/${item.id}`}>
                    <h3>{item.title}</h3>
                    <p>{item.body.slice(0, 220)}{item.body.length > 220 ? '…' : ''}</p>
                  </Link>
                  <div className="suggestion-foot">
                    <span>Por {item.author.fullName} · {relativeDate(item.createdAt)}</span>
                    <Link to={`/forum/${item.id}`}><MessageSquare size={14} /> {item._count?.comments ?? 0} comentarios</Link>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
        {meta && meta.pages > 1 && (
          <p className="pagination-note">Mostrando {items.length} de {meta.total} sugerencias</p>
        )}
      </div>

      <Modal open={modal} onClose={() => setModal(false)} title="Proponer una mejora">
        <form onSubmit={create} className="form-stack">
          <Field label="Título" required>
            <Input
              value={form.title}
              maxLength={180}
              minLength={8}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder="Resume tu idea en una frase"
              required
            />
          </Field>
          <Field label="Categoría">
            <Select value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
              <option value="GENERAL">General</option>
              <option value="PAGOS">Pagos y retiros</option>
              <option value="ENVIOS">Envíos y logística</option>
              <option value="BUSQUEDA">Búsqueda y catálogo</option>
              <option value="SEGURIDAD">Seguridad</option>
              <option value="UX">Experiencia de uso</option>
              <option value="SOPORTE">Soporte</option>
            </Select>
          </Field>
          <Field label="Cuéntanos tu idea" required hint="Mínimo 20 caracteres. Sé específico para que podamos priorizarla.">
            <Textarea
              rows={6}
              minLength={20}
              maxLength={5000}
              value={form.body}
              onChange={(event) => setForm({ ...form, body: event.target.value })}
              required
            />
          </Field>
          <Button type="submit" loading={saving}>Publicar sugerencia</Button>
        </form>
      </Modal>
    </div>
  );
}

export function ForumDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const { toast } = useToast();
  const [suggestion, setSuggestion] = useState<SuggestionDetail | null>(null);
  const [comment, setComment] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  async function load() {
    try {
      const result = await api.get<{ data: SuggestionDetail }>(
        `/api/v1/forum/${id}`,
      );
      setSuggestion(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [id]);

  async function vote() {
    if (!suggestion) return;
    if (!user) return navigate('/login');
    const result = await api.post<{ data: { voted: boolean; upvotes: number } }>(
      `/api/v1/forum/${suggestion.id}/vote`,
    );
    setSuggestion({ ...suggestion, upvotes: result.data.upvotes, hasVoted: result.data.voted });
  }

  async function addComment(event: React.FormEvent) {
    event.preventDefault();
    if (!suggestion) return;
    try {
      await api.post(`/api/v1/forum/${suggestion.id}/comments`, { body: comment });
      setComment('');
      toast('Comentario publicado');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo comentar', 'error');
    }
  }

  if (loading) return <div className="container page-pad"><Spinner /></div>;
  if (!suggestion) return <div className="container page-pad">Sugerencia no encontrada.</div>;

  return (
    <div className="container page-pad forum-detail">
      <Link to="/forum" className="back-link">← Volver al foro</Link>
      <div className="forum-detail-grid">
        <div>
          <Card className="forum-main-card">
            <div className="suggestion-meta">
              <Badge tone="info">{statusLabel(suggestion.status)}</Badge>
              <span>{suggestion.category}</span>
              {suggestion.aiCluster && <span className="ai-chip"><Sparkles size={11} /> {suggestion.aiCluster}</span>}
            </div>
            <h1>{suggestion.title}</h1>
            <div className="suggestion-foot">
              <span>Por {suggestion.author.fullName} · {relativeDate(suggestion.createdAt)}</span>
            </div>
            <p className="forum-body">{suggestion.body}</p>
            <Button variant="secondary" onClick={vote}>
              <ThumbsUp size={16} /> {suggestion.hasVoted ? 'Quitar voto' : 'Apoyar'} ({suggestion.upvotes})
            </Button>
          </Card>
          <Card className="comments-card">
            <h2>Conversación</h2>
            {suggestion.comments.length === 0 && <p>Aún no hay comentarios. Inicia la conversación.</p>}
            {suggestion.comments.map((item) => (
              <div key={item.id} className="comment">
                <span className="comment-avatar">{item.author.fullName[0]}</span>
                <div>
                  <strong>{item.author.fullName} <small>{relativeDate(item.createdAt)}</small></strong>
                  <p>{item.body}</p>
                </div>
              </div>
            ))}
            {user ? (
              <form onSubmit={addComment} className="comment-form">
                <Textarea
                  rows={3}
                  value={comment}
                  onChange={(event) => setComment(event.target.value)}
                  placeholder="Añade contexto, una variante de la idea o tu experiencia…"
                  required
                />
                <Button type="submit">Comentar</Button>
              </form>
            ) : (
              <Link className="btn btn-secondary" to="/login">Inicia sesión para comentar</Link>
            )}
          </Card>
        </div>
        <aside>
          <Card className="forum-side-card">
            <Sparkles size={20} />
            <h3>Priorización con IA</h3>
            <p>
              Las sugerencias repetidas se agrupan por tema y reciben una prioridad. Los
              administradores usan este análisis para el roadmap.
            </p>
            {suggestion.aiSummary && (
              <>
                <h4>Análisis</h4>
                <p>{suggestion.aiSummary}</p>
              </>
            )}
            {suggestion.aiPriority ? <Badge tone="gold">Prioridad {suggestion.aiPriority}/5</Badge> : null}
          </Card>
        </aside>
      </div>
    </div>
  );
}
