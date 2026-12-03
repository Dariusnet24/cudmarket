import { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { api } from '../lib/api';
import { relativeDate } from '../lib/format';
import { Button, Card, EmptyState, Spinner } from '../components/ui';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  readAt?: string | null;
  createdAt: string;
  data?: { orderId?: string; appealId?: string; productId?: string; depositId?: string; withdrawalId?: string };
}

export default function NotificationsPage() {
  const [items, setItems] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    try {
      const result = await api.get<{ data: Notification[] }>('/api/v1/users/notifications?pageSize=50');
      setItems(result.data);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function markAll() {
    await api.post('/api/v1/users/notifications/read', {});
    setItems((prev) => prev.map((item) => ({ ...item, readAt: new Date().toISOString() })));
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Actividad</span>
          <h1>Notificaciones</h1>
          <p>Actualizaciones de tus órdenes, wallet y verificaciones.</p>
        </div>
        <Button variant="secondary" onClick={markAll}><CheckCheck size={16} /> Marcar todas como leídas</Button>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<Bell size={30} />} title="No tienes notificaciones" description="Aquí verás los cambios importantes de tu cuenta." />
      ) : (
        <div className="notification-list">
          {items.map((item) => (
            <Card key={item.id} className={`notification-card ${item.readAt ? '' : 'unread'}`}>
              <span className="notification-icon"><Bell size={18} /></span>
              <div>
                <div className="notification-head">
                  <strong>{item.title}</strong>
                  <small>{relativeDate(item.createdAt)}</small>
                </div>
                <p>{item.body}</p>
              </div>
              {!item.readAt && <span className="unread-dot" />}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
