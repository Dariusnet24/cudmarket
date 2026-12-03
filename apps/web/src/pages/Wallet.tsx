import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  CheckCircle2,
  Copy,
  FileText,
  Plus,
  ShieldCheck,
  Upload,
  Wallet as WalletIcon,
} from 'lucide-react';
import { api, assetUrl } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Wallet } from '../types';
import { date, money, statusLabel } from '../lib/format';
import {
  Alert,
  Badge,
  Button,
  Card,
  Field,
  Input,
  Modal,
  Select,
  Spinner,
  StatCard,
  Tabs,
} from '../components/ui';

interface Bank {
  id: string;
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  accountType: string;
  rif?: string;
  currency: string;
  instructions?: string;
}

interface FeeTier {
  id: string;
  label: string;
  minAmountCents: number;
  maxAmountCents: number | null;
  feeBps: number;
}

interface DepositInfo {
  minDepositCents: number;
  minWithdrawalCents: number;
  feeRange: { minBps: number; maxBps: number };
  tiers: FeeTier[];
  banks: Bank[];
}

interface LedgerEntry {
  id: string;
  type: string;
  direction: string;
  amountCents: number;
  description: string;
  createdAt: string;
  availableAfterCents: number;
}

interface Deposit {
  id: string;
  amountCents: number;
  feeCents: number;
  netCents: number;
  status: string;
  bankReference: string;
  createdAt: string;
}

interface Withdrawal {
  id: string;
  amountCents: number;
  netCents: number;
  status: string;
  bankName: string;
  accountNumberLast4: string;
  createdAt: string;
}

export default function WalletPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [info, setInfo] = useState<DepositInfo | null>(null);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [tab, setTab] = useState('movimientos');
  const [modal, setModal] = useState<'deposit' | 'withdraw' | null>(null);
  const [bankAccounts, setBankAccounts] = useState<Array<{ id: string; bankName: string; accountNumberLast4: string; isDefault: boolean }>>([]);
  const [bankModal, setBankModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const [depositAmount, setDepositAmount] = useState('');
  const [quote, setQuote] = useState<{ feeBps: number; feeCents: number; netCents: number } | null>(null);
  const [bankAccountId, setBankAccountId] = useState('');
  const [senderName, setSenderName] = useState('');
  const [senderBank, setSenderBank] = useState('');
  const [senderAccount, setSenderAccount] = useState('');
  const [bankReference, setBankReference] = useState('');
  const [proofFileId, setProofFileId] = useState('');
  const [proofName, setProofName] = useState('');
  const [uploading, setUploading] = useState(false);

  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [withdrawAccountId, setWithdrawAccountId] = useState('');

  const [newBank, setNewBank] = useState({
    bankName: '',
    accountHolder: '',
    accountNumber: '',
    accountType: 'AHORRO',
    documentId: '',
    isDefault: true,
  });

  async function load() {
    setLoading(true);
    try {
      const [walletResult, ledgerResult, infoResult, depositsResult, withdrawalsResult, banksResult] =
        await Promise.all([
          api.get<{ data: { wallet: Wallet; recent: LedgerEntry[] } }>('/api/v1/wallet'),
          api.get<{ data: LedgerEntry[] }>('/api/v1/wallet/ledger?pageSize=30'),
          api.get<{ data: DepositInfo }>('/api/v1/wallet/deposit-info'),
          api.get<{ data: Deposit[] }>('/api/v1/wallet/deposits?pageSize=20'),
          api.get<{ data: Withdrawal[] }>('/api/v1/wallet/withdrawals?pageSize=20'),
          api.get<{ data: Array<{ id: string; bankName: string; accountNumberLast4: string; isDefault: boolean }> }>('/api/v1/users/bank-accounts'),
        ]);
      setWallet(walletResult.data.wallet);
      setLedger(ledgerResult.data);
      setInfo(infoResult.data);
      setDeposits(depositsResult.data);
      setWithdrawals(withdrawalsResult.data);
      setBankAccounts(banksResult.data);
      if (infoResult.data.banks[0]) setBankAccountId(infoResult.data.banks[0].id);
      if (banksResult.data[0]) setWithdrawAccountId(banksResult.data.find((b) => b.isDefault)?.id ?? banksResult.data[0].id);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const feeQuote = useMemo(() => {
    const amount = Math.round(Number(depositAmount) * 100);
    if (!amount || !quote) return null;
    return { amount, ...quote };
  }, [depositAmount, quote]);

  useEffect(() => {
    const amount = Math.round(Number(depositAmount) * 100);
    if (!amount || amount < (info?.minDepositCents ?? 0)) {
      setQuote(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .post<{ data: { feeBps: number; feeCents: number; netCents: number } }>('/api/v1/wallet/deposit-quote', { amountCents: amount })
        .then((result) => setQuote(result.data))
        .catch(() => setQuote(null));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [depositAmount, info?.minDepositCents]);

  async function uploadProof(file: File) {
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('kind', 'DEPOSIT_PROOF');
      const result = await api.upload<{ data: { id: string } }>('/api/v1/files', formData);
      setProofFileId(result.data.id);
      setProofName(file.name);
      toast('Comprobante cargado');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo subir el comprobante', 'error');
    } finally {
      setUploading(false);
    }
  }

  async function submitDeposit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/wallet/deposits', {
        amountCents: Math.round(Number(depositAmount) * 100),
        bankAccountId,
        senderName,
        senderBank,
        senderAccount,
        bankReference,
        proofFileId: proofFileId || undefined,
      });
      toast('Depósito registrado. Un administrador verificará la transferencia.');
      setModal(null);
      setDepositAmount('');
      setSenderName('');
      setSenderBank('');
      setSenderAccount('');
      setBankReference('');
      setProofFileId('');
      setProofName('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo registrar el depósito', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function submitWithdraw(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/wallet/withdrawals', {
        amountCents: Math.round(Number(withdrawAmount) * 100),
        bankAccountId: withdrawAccountId,
      });
      toast('Solicitud de retiro enviada. Será revisada por un administrador.');
      setModal(null);
      setWithdrawAmount('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo solicitar el retiro', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addBankAccount(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/users/bank-accounts', newBank);
      toast('Cuenta bancaria agregada');
      setBankModal(false);
      setNewBank({ bankName: '', accountHolder: '', accountNumber: '', accountType: 'AHORRO', documentId: '', isDefault: true });
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo agregar la cuenta', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  const selectedBank = info?.banks.find((bank) => bank.id === bankAccountId);

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Finanzas</span>
          <h1>Mi wallet</h1>
          <p>Gestiona tu saldo, depósitos y retiros con trazabilidad completa.</p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setModal('withdraw')}><ArrowUpRight size={16} /> Retirar</Button>
          <Button onClick={() => setModal('deposit')}><ArrowDownLeft size={16} /> Depositar</Button>
        </div>
      </div>

      <div className="stats-grid stats-grid-4">
        <StatCard label="Disponible" value={money(wallet?.availableCents)} icon={<WalletIcon size={19} />} tone="gold" hint="Para comprar en CUDMarket" />
        <StatCard label="Retirable" value={money(wallet?.withdrawableCents)} icon={<Banknote size={19} />} tone="green" hint="Solo ventas y créditos" />
        <StatCard label="En custodia" value={money(wallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Órdenes activas" />
        <StatCard label="Pendiente" value={money(wallet?.pendingCents)} icon={<FileText size={19} />} hint="Retiros en revisión" />
      </div>

      <div className="wallet-note">
        <ShieldCheck size={18} />
        <div>
          <strong>Regla de retiro</strong>
          <p>Solo puedes retirar saldo proveniente de ventas completadas o créditos verificados por un administrador. Los depósitos se usan para compras dentro de CUDMarket.</p>
        </div>
      </div>

      <div className="tabs-row">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'movimientos', label: 'Movimientos', count: ledger.length },
            { value: 'depositos', label: 'Depósitos', count: deposits.length },
            { value: 'retiros', label: 'Retiros', count: withdrawals.length },
          ]}
        />
      </div>

      {tab === 'movimientos' && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Tipo</th><th>Descripción</th><th>Monto</th><th>Saldo disponible</th></tr></thead>
              <tbody>
                {ledger.map((entry) => (
                  <tr key={entry.id}>
                    <td>{date(entry.createdAt, true)}</td>
                    <td><Badge tone={entry.direction === 'CREDIT' ? 'success' : 'neutral'}>{entry.type}</Badge></td>
                    <td>{entry.description}</td>
                    <td className={entry.direction === 'CREDIT' ? 'amount-positive' : 'amount-negative'}>
                      {entry.direction === 'CREDIT' ? '+' : '−'}{money(entry.amountCents)}
                    </td>
                    <td>{money(entry.availableAfterCents)}</td>
                  </tr>
                ))}
                {ledger.length === 0 && <tr><td colSpan={5} className="muted">Sin movimientos todavía.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'depositos' && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Referencia</th><th>Monto</th><th>Fee</th><th>Neto</th><th>Estado</th></tr></thead>
              <tbody>
                {deposits.map((deposit) => (
                  <tr key={deposit.id}>
                    <td>{date(deposit.createdAt)}</td>
                    <td>{deposit.bankReference}</td>
                    <td>{money(deposit.amountCents)}</td>
                    <td>{money(deposit.feeCents)}</td>
                    <td>{money(deposit.netCents)}</td>
                    <td><Badge tone={deposit.status === 'APPROVED' ? 'success' : deposit.status === 'REJECTED' ? 'danger' : 'warn'}>{statusLabel(deposit.status)}</Badge></td>
                  </tr>
                ))}
                {deposits.length === 0 && <tr><td colSpan={6} className="muted">No has registrado depósitos.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'retiros' && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Banco</th><th>Cuenta</th><th>Monto</th><th>Estado</th></tr></thead>
              <tbody>
                {withdrawals.map((withdrawal) => (
                  <tr key={withdrawal.id}>
                    <td>{date(withdrawal.createdAt)}</td>
                    <td>{withdrawal.bankName}</td>
                    <td>•••• {withdrawal.accountNumberLast4}</td>
                    <td>{money(withdrawal.netCents)}</td>
                    <td><Badge tone={withdrawal.status === 'PAID' ? 'success' : withdrawal.status === 'REJECTED' ? 'danger' : 'warn'}>{statusLabel(withdrawal.status)}</Badge></td>
                  </tr>
                ))}
                {withdrawals.length === 0 && <tr><td colSpan={5} className="muted">No has solicitado retiros.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal open={modal === 'deposit'} onClose={() => setModal(null)} title="Registrar depósito" size="lg">
        <div className="deposit-instructions">
          <h3>1. Transfiere a una cuenta oficial</h3>
          {info?.banks.length === 0 && <Alert tone="warn">No hay cuentas oficiales publicadas. Contacta a soporte.</Alert>}
          <div className="official-banks">
            {info?.banks.map((bank) => (
              <div key={bank.id} className={`official-bank ${bankAccountId === bank.id ? 'selected' : ''}`} onClick={() => setBankAccountId(bank.id)}>
                <Building2 size={20} />
                <div>
                  <strong>{bank.bankName}</strong>
                  <span>{bank.accountHolder}</span>
                  <code>{bank.accountNumber}</code>
                  <small>{bank.accountType} · {bank.rif}</small>
                </div>
                <button type="button" className="icon-btn" onClick={(event) => { event.stopPropagation(); void navigator.clipboard?.writeText(bank.accountNumber); toast('Cuenta copiada'); }}>
                  <Copy size={16} />
                </button>
              </div>
            ))}
          </div>
          {selectedBank?.instructions && <p className="muted">{selectedBank.instructions}</p>}
          <h3>2. Registra los datos de tu transferencia</h3>
          <Alert tone="info">
            Fee escalonado según el monto ({(info?.feeRange.minBps ?? 15) / 100}% – {(info?.feeRange.maxBps ?? 30) / 100}%). El fee se descuenta del monto depositado.
          </Alert>
          <form onSubmit={submitDeposit} className="form-stack">
            <div className="field-grid">
              <Field label="Monto transferido (USD)" required hint={`Mínimo ${money(info?.minDepositCents)}`}>
                <Input type="number" min={(info?.minDepositCents ?? 500) / 100} step="0.01" value={depositAmount} onChange={(event) => setDepositAmount(event.target.value)} required />
              </Field>
              <Field label="Referencia bancaria" required>
                <Input value={bankReference} onChange={(event) => setBankReference(event.target.value)} placeholder="Número de referencia" required />
              </Field>
            </div>
            {feeQuote && (
              <div className="fee-summary">
                <div><span>Monto</span><strong>{money(feeQuote.amount)}</strong></div>
                <div><span>Fee ({(feeQuote.feeBps / 100).toFixed(2)}%)</span><strong>−{money(feeQuote.feeCents)}</strong></div>
                <div className="total"><span>Neto a acreditar</span><strong>{money(feeQuote.netCents)}</strong></div>
              </div>
            )}
            <div className="field-grid">
              <Field label="Nombre del titular" required>
                <Input value={senderName} onChange={(event) => setSenderName(event.target.value)} required />
              </Field>
              <Field label="Banco emisor" required>
                <Input value={senderBank} onChange={(event) => setSenderBank(event.target.value)} required />
              </Field>
            </div>
            <Field label="Número de cuenta emisora" required>
              <Input value={senderAccount} onChange={(event) => setSenderAccount(event.target.value)} inputMode="numeric" required />
            </Field>
            <Field label="Comprobante" hint="JPG, PNG, WEBP o PDF. Máximo 25MB.">
              <label className="upload-dropzone">
                <Upload size={18} />
                <span>{proofName || (uploading ? 'Subiendo…' : 'Adjuntar comprobante')}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadProof(file); }} />
              </label>
            </Field>
            <Button type="submit" loading={busy} className="btn-block">Enviar a verificación</Button>
          </form>
        </div>
      </Modal>

      <Modal open={modal === 'withdraw'} onClose={() => setModal(null)} title="Solicitar retiro" size="md">
        <div className="form-stack">
          <div className="available-pill">Disponible para retiro: <strong>{money(wallet?.withdrawableCents)}</strong></div>
          {bankAccounts.length === 0 ? (
            <Alert tone="warn">Agrega una cuenta bancaria para recibir tus retiros.</Alert>
          ) : (
            <form onSubmit={submitWithdraw} className="form-stack">
              <Field label="Monto a retirar (USD)" required hint={`Mínimo ${money(info?.minWithdrawalCents)}`}>
                <Input type="number" step="0.01" min={(info?.minWithdrawalCents ?? 1000) / 100} value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} required />
              </Field>
              <Field label="Cuenta destino" required>
                <Select value={withdrawAccountId} onChange={(event) => setWithdrawAccountId(event.target.value)}>
                  {bankAccounts.map((account) => (
                    <option key={account.id} value={account.id}>{account.bankName} · ••••{account.accountNumberLast4}{account.isDefault ? ' (principal)' : ''}</option>
                  ))}
                </Select>
              </Field>
              <Button type="submit" loading={busy} className="btn-block">Solicitar retiro</Button>
            </form>
          )}
          <Button variant="secondary" onClick={() => setBankModal(true)}><Plus size={16} /> Agregar cuenta bancaria</Button>
        </div>
      </Modal>

      <Modal open={bankModal} onClose={() => setBankModal(false)} title="Agregar cuenta bancaria" size="md">
        <form onSubmit={addBankAccount} className="form-stack">
          <Field label="Banco" required><Input value={newBank.bankName} onChange={(event) => setNewBank({ ...newBank, bankName: event.target.value })} required /></Field>
          <Field label="Titular" required><Input value={newBank.accountHolder} onChange={(event) => setNewBank({ ...newBank, accountHolder: event.target.value })} required /></Field>
          <div className="field-grid">
            <Field label="Número de cuenta" required><Input value={newBank.accountNumber} onChange={(event) => setNewBank({ ...newBank, accountNumber: event.target.value })} inputMode="numeric" required /></Field>
            <Field label="Tipo" required>
              <Select value={newBank.accountType} onChange={(event) => setNewBank({ ...newBank, accountType: event.target.value })}>
                <option value="AHORRO">Ahorro</option>
                <option value="CORRIENTE">Corriente</option>
              </Select>
            </Field>
          </div>
          <Field label="Documento de identidad"><Input value={newBank.documentId} onChange={(event) => setNewBank({ ...newBank, documentId: event.target.value })} /></Field>
          <Button type="submit" loading={busy}>Guardar cuenta</Button>
        </form>
      </Modal>
    </div>
  );
}
