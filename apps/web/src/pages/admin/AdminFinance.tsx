import { useEffect, useState } from 'react';
import { Banknote, CheckCircle2, FileText, Wallet, XCircle } from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { date, money, moneyIn, ves, statusLabel, formatRate } from '../../lib/format';
import { openProtectedFile } from '../../lib/files';
import { Badge, Button, Card, EmptyState, Field, Modal, Spinner, Tabs, Textarea } from '../../components/ui';

interface Deposit {
  id: string;
  currency: 'USD' | 'VES';
  exchangeRate?: string | number | null;
  usdEquivalentCents?: number | null;
  amountCents: number;
  feeCents: number;
  netCents: number;
  feeBps: number;
  bankReference: string;
  senderName: string;
  senderBank: string;
  senderAccountLast4: string;
  status: string;
  proofUrl?: string | null;
  createdAt: string;
  user: { fullName: string; email: string; phone?: string; kycStatus: string };
  bankAccount?: { bankName: string; accountNumberLast4: string };
}

interface Withdrawal {
  id: string;
  currency: 'USD' | 'VES';
  amountCents: number;
  netCents: number;
  status: string;
  bankName: string;
  accountHolder: string;
  accountNumberLast4: string;
  documentId?: string;
  createdAt: string;
  reviewNotes?: string;
  paymentReference?: string;
  user: { fullName: string; email: string; phone?: string; kycStatus: string };
}

export function AdminDepositsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<Deposit[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Deposit | null>(null);
  const [approve, setApprove] = useState(true);
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api.get<{ data: Deposit[] }>('/api/v1/admin/deposits?status=PENDING&pageSize=50');
    setItems(result.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function review() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/deposits/${selected.id}/review`, { approve, notes });
      toast(approve ? 'Depósito acreditado' : 'Depósito rechazado');
      setSelected(null);
      setNotes('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo procesar', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Tesorería</span><h1>Depósitos por validar</h1><p>Verifica la transferencia contra la cuenta oficial antes de acreditar.</p></div>
        <Badge tone="warn">{items.length} pendientes</Badge>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<Wallet size={32} />} title="Sin depósitos pendientes" description="Todos los depósitos fueron procesados." />
      ) : (
        <div className="admin-table-card">
          {items.map((deposit) => (
            <Card key={deposit.id} className="finance-row">
              <div className="finance-main">
                <div className="order-title-row"><strong>{deposit.user.fullName}</strong><Badge tone={deposit.currency === 'VES' ? 'gold' : 'info'}>{deposit.currency}</Badge><Badge tone="warn">{statusLabel(deposit.status)}</Badge></div>
                <small>{deposit.user.email} · {date(deposit.createdAt, true)}</small>
                <div className="finance-meta">
                  <span>Ref: {deposit.bankReference}</span>
                  <span>{deposit.senderBank} ••••{deposit.senderAccountLast4}</span>
                  <span>Cuenta oficial: {deposit.bankAccount?.bankName} ••••{deposit.bankAccount?.accountNumberLast4}</span>
                </div>
              </div>
              <div className="finance-amount">
                <strong>{moneyIn(deposit.currency, deposit.amountCents)}</strong>
                <span>Fee {moneyIn(deposit.currency, deposit.feeCents)} · Neto {moneyIn(deposit.currency, deposit.netCents)}</span>
              </div>
              <div className="row-actions">
                {deposit.proofUrl && <Button variant="secondary" size="sm" onClick={() => openProtectedFile(deposit.proofUrl!)}><FileText size={14} /> Comprobante</Button>}
                <Button size="sm" onClick={() => { setSelected(deposit); setApprove(true); }}>Revisar</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Validar depósito" size="md">
        {selected && (
          <div className="form-stack">
            <div className="finance-modal-summary">
              <div><span>Usuario</span><strong>{selected.user.fullName}</strong></div>
              <div><span>Monto enviado</span><strong>{moneyIn(selected.currency, selected.amountCents)}</strong></div>
              <div><span>Fee ({(selected.feeBps / 100).toFixed(2)}%)</span><strong>{moneyIn(selected.currency, selected.feeCents)}</strong></div>
              <div><span>Neto a acreditar</span><strong>{moneyIn(selected.currency, selected.netCents)}</strong></div>
              {selected.currency === 'VES' && selected.exchangeRate && (
                <div><span>Tasa congelada</span><strong>Bs. {formatRate(Number(selected.exchangeRate))} / USD</strong></div>
              )}
              {selected.currency === 'VES' && selected.usdEquivalentCents !== undefined && (
                <div><span>Equivalente USD</span><strong>{money(selected.usdEquivalentCents)}</strong></div>
              )}
              <div><span>Referencia</span><strong>{selected.bankReference}</strong></div>
              <div><span>Remitente</span><strong>{selected.senderName} · {selected.senderBank} ••••{selected.senderAccountLast4}</strong></div>
            </div>
            {selected.proofUrl && <Button variant="secondary" onClick={() => openProtectedFile(selected.proofUrl!)}>Abrir comprobante</Button>}
            <div className="inspection-decision">
              <button type="button" className={approve ? 'active' : ''} onClick={() => setApprove(true)}><CheckCircle2 size={17} /> Aprobar y acreditar</button>
              <button type="button" className={!approve ? 'active danger' : ''} onClick={() => setApprove(false)}><XCircle size={17} /> Rechazar</button>
            </div>
            <Field label="Notas de revisión" required>
              <Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={review} disabled={notes.trim().length < 5}>
              {approve ? 'Aprobar depósito' : 'Rechazar depósito'}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}

export function AdminWithdrawalsPage() {
  const { toast } = useToast();
  const [items, setItems] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<Withdrawal | null>(null);
  const [action, setAction] = useState<'APPROVE' | 'REJECT' | 'PAID'>('PAID');
  const [notes, setNotes] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api.get<{ data: Withdrawal[] }>('/api/v1/admin/withdrawals?pageSize=50');
    setItems(result.data);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function review() {
    if (!selected) return;
    setBusy(true);
    try {
      await api.post(`/api/v1/admin/withdrawals/${selected.id}/review`, {
        action,
        notes,
        paymentReference: reference || undefined,
      });
      toast('Retiro actualizado');
      setSelected(null);
      setNotes('');
      setReference('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo procesar', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Tesorería</span><h1>Retiros</h1><p>Procesa transferencias manuales y registra la referencia de pago.</p></div>
        <Badge tone="warn">{items.filter((item) => ['PENDING', 'APPROVED'].includes(item.status)).length} por procesar</Badge>
      </div>
      {items.length === 0 ? (
        <EmptyState icon={<Banknote size={32} />} title="Sin retiros" description="Las solicitudes de retiro aparecerán aquí." />
      ) : (
        <Tabs
          items={[
            { value: 'all', label: 'Todos', count: items.length },
          ]}
          value="all"
          onChange={() => undefined}
        />
      )}
      <div className="admin-table-card">
        {items.map((withdrawal) => (
          <Card key={withdrawal.id} className="finance-row">
            <div className="finance-main">
              <div className="order-title-row"><strong>{withdrawal.user.fullName}</strong><Badge tone={withdrawal.currency === 'VES' ? 'gold' : 'info'}>{withdrawal.currency}</Badge><Badge tone={withdrawal.status === 'PAID' ? 'success' : withdrawal.status === 'REJECTED' ? 'danger' : 'warn'}>{statusLabel(withdrawal.status)}</Badge></div>
              <small>{withdrawal.user.email} · {date(withdrawal.createdAt, true)}</small>
              <div className="finance-meta">
                <span>{withdrawal.bankName} · {withdrawal.accountHolder}</span>
                <span>Cuenta ••••{withdrawal.accountNumberLast4}</span>
                {withdrawal.documentId && <span>Doc: {withdrawal.documentId}</span>}
              </div>
            </div>
            <div className="finance-amount"><strong>{moneyIn(withdrawal.currency, withdrawal.netCents)}</strong><span>{withdrawal.currency} · KYC: {withdrawal.user.kycStatus}</span></div>
            <div className="row-actions">
              {['PENDING', 'APPROVED'].includes(withdrawal.status) && (
                <Button size="sm" onClick={() => { setSelected(withdrawal); setAction('PAID'); }}>Procesar</Button>
              )}
            </div>
          </Card>
        ))}
      </div>
      <Modal open={Boolean(selected)} onClose={() => setSelected(null)} title="Procesar retiro" size="md">
        {selected && (
          <div className="form-stack">
            <div className="finance-modal-summary">
              <div><span>Usuario</span><strong>{selected.user.fullName}</strong></div>
              <div><span>Monto</span><strong>{moneyIn(selected.currency, selected.netCents)}</strong></div>
              <div><span>Banco</span><strong>{selected.bankName}</strong></div>
              <div><span>Cuenta</span><strong>••••{selected.accountNumberLast4} · {selected.accountHolder}</strong></div>
            </div>
            <Field label="Acción" required>
              <select className="input" value={action} onChange={(event) => setAction(event.target.value as typeof action)}>
                <option value="APPROVE">Aprobar (sin pagar todavía)</option>
                <option value="PAID">Marcar como pagado</option>
                <option value="REJECT">Rechazar y devolver saldo</option>
              </select>
            </Field>
            {action === 'PAID' && (
              <Field label="Referencia de pago" required>
                <input className="input" value={reference} onChange={(event) => setReference(event.target.value)} />
              </Field>
            )}
            <Field label="Notas" required>
              <Textarea rows={3} value={notes} onChange={(event) => setNotes(event.target.value)} required />
            </Field>
            <Button loading={busy} onClick={review} disabled={notes.trim().length < 5 || (action === 'PAID' && reference.trim().length < 3)}>
              Confirmar {action === 'PAID' ? 'pago' : action === 'APPROVE' ? 'aprobación' : 'rechazo'}
            </Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
