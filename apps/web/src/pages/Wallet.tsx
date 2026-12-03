import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Building2,
  Copy,
  FileText,
  Plus,
  ShieldCheck,
  Upload,
  Wallet as WalletIcon,
} from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Currency, VesWallet, Wallet } from '../types';
import {
  date,
  formatRate,
  money,
  moneyIn,
  statusLabel,
  usdToVesCents,
  ves,
  vesToUsdCents,
} from '../lib/format';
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
  currency: Currency;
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
  rate?: {
    rate: number;
    effectiveDate: string;
    source: string;
    stale: boolean;
  };
}

interface LedgerEntry {
  id: string;
  type: string;
  direction: string;
  amountCents: number;
  description: string;
  createdAt: string;
  availableAfterCents: number;
  exchangeRate?: string | number | null;
}

interface Deposit {
  id: string;
  currency: Currency;
  amountCents: number;
  feeCents: number;
  netCents: number;
  exchangeRate?: string | number | null;
  usdEquivalentCents?: number | null;
  status: string;
  bankReference: string;
  createdAt: string;
}

interface Withdrawal {
  id: string;
  currency: Currency;
  amountCents: number;
  netCents: number;
  status: string;
  bankName: string;
  accountNumberLast4: string;
  createdAt: string;
}

interface BankAccount {
  id: string;
  currency: Currency;
  bankName: string;
  accountNumberLast4: string;
  isDefault: boolean;
}

interface Quote {
  feeBps: number;
  feeCents: number;
  netCents: number;
  usdEquivalentCents?: number;
  exchangeRate?: number;
  currency: Currency;
}

export default function WalletPage() {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [wallet, setWallet] = useState<Wallet | null>(null);
  const [vesWallet, setVesWallet] = useState<VesWallet | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [vesLedger, setVesLedger] = useState<LedgerEntry[]>([]);
  const [info, setInfo] = useState<DepositInfo | null>(null);
  const [deposits, setDeposits] = useState<Deposit[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [tab, setTab] = useState('movimientos');
  const [modal, setModal] = useState<'deposit' | 'withdraw' | null>(null);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [bankModal, setBankModal] = useState(false);
  const [busy, setBusy] = useState(false);

  const [depositAmount, setDepositAmount] = useState('');
  const [quote, setQuote] = useState<Quote | null>(null);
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
    currency: 'USD' as Currency,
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
      const [walletResult, ledgerResult, vesLedgerResult, infoResult, depositsResult, withdrawalsResult, banksResult] =
        await Promise.all([
          api.get<{ data: { wallet: Wallet; vesWallet: VesWallet; rate?: DepositInfo['rate'] } }>('/api/v1/wallet'),
          api.get<{ data: LedgerEntry[] }>('/api/v1/wallet/ledger?pageSize=30'),
          api.get<{ data: LedgerEntry[] }>('/api/v1/wallet/ves-ledger?pageSize=30'),
          api.get<{ data: DepositInfo }>('/api/v1/wallet/deposit-info'),
          api.get<{ data: Deposit[] }>('/api/v1/wallet/deposits?pageSize=20'),
          api.get<{ data: Withdrawal[] }>('/api/v1/wallet/withdrawals?pageSize=20'),
          api.get<{ data: BankAccount[] }>('/api/v1/users/bank-accounts'),
        ]);
      setWallet(walletResult.data.wallet);
      setVesWallet(walletResult.data.vesWallet);
      setLedger(ledgerResult.data);
      setVesLedger(vesLedgerResult.data);
      setInfo(infoResult.data);
      setDeposits(depositsResult.data);
      setWithdrawals(withdrawalsResult.data);
      setBankAccounts(banksResult.data);
      if (infoResult.data.banks[0]) setBankAccountId(infoResult.data.banks[0].id);
      if (banksResult.data[0]) {
        setWithdrawAccountId(
          banksResult.data.find((b) => b.isDefault)?.id ?? banksResult.data[0].id,
        );
      }
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cargar la wallet', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const selectedDepositBank = info?.banks.find((bank) => bank.id === bankAccountId);
  const depositCurrency: Currency = selectedDepositBank?.currency ?? 'USD';
  const selectedWithdrawAccount = bankAccounts.find((account) => account.id === withdrawAccountId);
  const withdrawCurrency: Currency = selectedWithdrawAccount?.currency ?? 'USD';
  const rate = info?.rate?.rate ?? 0;

  const feeQuote = useMemo(() => {
    const amount = Math.round(Number(depositAmount) * 100);
    if (!amount || !quote) return null;
    return { amount, ...quote };
  }, [depositAmount, quote]);

  useEffect(() => {
    const amount = Math.round(Number(depositAmount) * 100);
    if (!amount) {
      setQuote(null);
      return;
    }
    const timer = window.setTimeout(() => {
      api
        .post<{ data: Quote }>('/api/v1/wallet/deposit-quote', {
          amountCents: amount,
          currency: depositCurrency,
        })
        .then((result) => setQuote(result.data))
        .catch(() => setQuote(null));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [depositAmount, depositCurrency]);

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
    if (!selectedDepositBank) {
      toast('Selecciona una cuenta oficial', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/v1/wallet/deposits', {
        amountCents: Math.round(Number(depositAmount) * 100),
        bankAccountId: selectedDepositBank.id,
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
    if (!selectedWithdrawAccount) {
      toast('Selecciona una cuenta bancaria', 'error');
      return;
    }
    setBusy(true);
    try {
      await api.post('/api/v1/wallet/withdrawals', {
        amountCents: Math.round(Number(withdrawAmount) * 100),
        bankAccountId: selectedWithdrawAccount.id,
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
      setNewBank({
        currency: 'USD',
        bankName: '',
        accountHolder: '',
        accountNumber: '',
        accountType: 'AHORRO',
        documentId: '',
        isDefault: true,
      });
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo agregar la cuenta', 'error');
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  const usdAvailableVes = rate ? usdToVesCents(wallet?.availableCents, rate) : 0;
  const vesAvailableUsd = rate ? vesToUsdCents(vesWallet?.availableCents, rate) : 0;
  const withdrawBalance =
    withdrawCurrency === 'VES' ? vesWallet?.withdrawableCents ?? 0 : wallet?.withdrawableCents ?? 0;
  const activeLedger = tab === 'movimientos_bs' ? vesLedger : ledger;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Finanzas multimoneda</span>
          <h1>Mi wallet</h1>
          <p>Gestiona saldos en dólares y bolívares con tasas BCV congeladas por operación.</p>
        </div>
        <div className="page-actions">
          <Button variant="secondary" onClick={() => setModal('withdraw')}>
            <ArrowUpRight size={16} /> Retirar
          </Button>
          <Button onClick={() => setModal('deposit')}>
            <ArrowDownLeft size={16} /> Depositar
          </Button>
        </div>
      </div>

      <div className="rate-banner">
        <div>
          <span className="mini-label">Tasa oficial BCV</span>
          <strong>{rate ? `Bs. ${formatRate(rate)} / USD` : 'No disponible'}</strong>
          <small>
            {info?.rate?.effectiveDate ? `Vigente ${info.rate.effectiveDate}` : 'Sin tasa configurada'}
            {info?.rate?.stale ? ' · última tasa conocida' : ''}
          </small>
        </div>
        <div className="rate-banner-note">
          <ShieldCheck size={18} />
          <p>
            El precio en Bs se congela al crear cada orden o depósito. Si la tasa cambia después,
            la operación mantiene la tasa original.
          </p>
        </div>
      </div>

      <div className="wallet-section-title">
        <h2>Saldo en dólares (USD)</h2>
        <span>Para compras y ventas cobradas en USD</span>
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="Disponible USD" value={money(wallet?.availableCents)} icon={<WalletIcon size={19} />} tone="gold" hint={rate ? `≈ ${ves(usdAvailableVes)}` : 'Para comprar'} />
        <StatCard label="Retirable USD" value={money(wallet?.withdrawableCents)} icon={<Banknote size={19} />} tone="green" hint="Solo ventas y créditos" />
        <StatCard label="En custodia USD" value={money(wallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Órdenes activas" />
        <StatCard label="Pendiente USD" value={money(wallet?.pendingCents)} icon={<FileText size={19} />} hint="Retiros en revisión" />
      </div>

      <div className="wallet-section-title">
        <h2>Saldo en bolívares (VES)</h2>
        <span>Lo que depositaste en Bs y tus ventas cobradas en Bs</span>
      </div>
      <div className="stats-grid stats-grid-4">
        <StatCard label="Disponible Bs" value={ves(vesWallet?.availableCents)} icon={<WalletIcon size={19} />} tone="gold" hint={rate ? `≈ ${money(vesAvailableUsd)}` : 'Para compras en Bs'} />
        <StatCard label="Retirable Bs" value={ves(vesWallet?.withdrawableCents)} icon={<Banknote size={19} />} tone="green" hint="Solo ventas y créditos en Bs" />
        <StatCard label="En custodia Bs" value={ves(vesWallet?.escrowCents)} icon={<ShieldCheck size={19} />} tone="blue" hint="Órdenes pagadas en Bs" />
        <StatCard label="Pendiente Bs" value={ves(vesWallet?.pendingCents)} icon={<FileText size={19} />} hint="Retiros en revisión" />
      </div>

      <div className="wallet-note">
        <ShieldCheck size={18} />
        <div>
          <strong>Regla de retiro</strong>
          <p>
            Solo puedes retirar saldo proveniente de ventas completadas o créditos verificados por un
            administrador. Los depósitos en Bs se usan para compras dentro de CUDMarket.
          </p>
        </div>
      </div>

      <div className="tabs-row">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'movimientos', label: 'Movimientos USD', count: ledger.length },
            { value: 'movimientos_bs', label: 'Movimientos Bs', count: vesLedger.length },
            { value: 'depositos', label: 'Depósitos', count: deposits.length },
            { value: 'retiros', label: 'Retiros', count: withdrawals.length },
          ]}
        />
      </div>

      {(tab === 'movimientos' || tab === 'movimientos_bs') && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Tipo</th>
                  <th>Descripción</th>
                  <th>Monto</th>
                  <th>Saldo disponible</th>
                </tr>
              </thead>
              <tbody>
                {activeLedger.map((entry) => (
                  <tr key={entry.id}>
                    <td>{date(entry.createdAt, true)}</td>
                    <td><Badge tone={entry.direction === 'CREDIT' ? 'success' : 'neutral'}>{entry.type}</Badge></td>
                    <td>{entry.description}</td>
                    <td className={entry.direction === 'CREDIT' ? 'amount-positive' : 'amount-negative'}>
                      {entry.direction === 'CREDIT' ? '+' : '−'}
                      {moneyIn(tab === 'movimientos_bs' ? 'VES' : 'USD', entry.amountCents)}
                    </td>
                    <td>{moneyIn(tab === 'movimientos_bs' ? 'VES' : 'USD', entry.availableAfterCents)}</td>
                  </tr>
                ))}
                {activeLedger.length === 0 && (
                  <tr><td colSpan={5} className="muted">Sin movimientos todavía.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'depositos' && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Moneda</th><th>Referencia</th><th>Monto</th><th>Fee</th><th>Neto</th><th>Estado</th></tr></thead>
              <tbody>
                {deposits.map((deposit) => (
                  <tr key={deposit.id}>
                    <td>{date(deposit.createdAt)}</td>
                    <td><Badge tone={deposit.currency === 'VES' ? 'gold' : 'info'}>{deposit.currency}</Badge></td>
                    <td>{deposit.bankReference}</td>
                    <td>{moneyIn(deposit.currency, deposit.amountCents)}</td>
                    <td>{moneyIn(deposit.currency, deposit.feeCents)}</td>
                    <td>{moneyIn(deposit.currency, deposit.netCents)}</td>
                    <td><Badge tone={deposit.status === 'APPROVED' ? 'success' : deposit.status === 'REJECTED' ? 'danger' : 'warn'}>{statusLabel(deposit.status)}</Badge></td>
                  </tr>
                ))}
                {deposits.length === 0 && <tr><td colSpan={7} className="muted">No has registrado depósitos.</td></tr>}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'retiros' && (
        <Card className="table-card">
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Fecha</th><th>Moneda</th><th>Banco</th><th>Cuenta</th><th>Monto</th><th>Estado</th></tr></thead>
              <tbody>
                {withdrawals.map((withdrawal) => (
                  <tr key={withdrawal.id}>
                    <td>{date(withdrawal.createdAt)}</td>
                    <td><Badge tone={withdrawal.currency === 'VES' ? 'gold' : 'info'}>{withdrawal.currency}</Badge></td>
                    <td>{withdrawal.bankName}</td>
                    <td>•••• {withdrawal.accountNumberLast4}</td>
                    <td>{moneyIn(withdrawal.currency, withdrawal.netCents)}</td>
                    <td><Badge tone={withdrawal.status === 'PAID' ? 'success' : withdrawal.status === 'REJECTED' ? 'danger' : 'warn'}>{statusLabel(withdrawal.status)}</Badge></td>
                  </tr>
                ))}
                {withdrawals.length === 0 && <tr><td colSpan={6} className="muted">No has solicitado retiros.</td></tr>}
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
                  <strong>{bank.bankName} <Badge tone={bank.currency === 'VES' ? 'gold' : 'info'}>{bank.currency}</Badge></strong>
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
          {selectedDepositBank?.instructions && <p className="muted">{selectedDepositBank.instructions}</p>}
          <h3>2. Registra los datos de tu transferencia</h3>
          <Alert tone="info">
            Fee escalonado {(info?.feeRange.minBps ?? 15) / 100}% – {((info?.feeRange.maxBps ?? 30) / 100).toFixed(2)}% sobre el depósito.
            {depositCurrency === 'VES' && rate > 0 && ` Tasa BCV usada: Bs. ${formatRate(rate)} por USD; queda congelada al registrar.`}
          </Alert>
          <form onSubmit={submitDeposit} className="form-stack">
            <div className="field-grid">
              <Field
                label={`Monto transferido (${depositCurrency === 'VES' ? 'Bs.' : 'USD'})`}
                required
                hint={
                  depositCurrency === 'VES' && rate
                    ? `Mínimo ≈ ${ves((info?.minDepositCents ?? 500) * rate)}`
                    : `Mínimo ${money(info?.minDepositCents)}`
                }
              >
                <Input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={depositAmount}
                  onChange={(event) => setDepositAmount(event.target.value)}
                  required
                />
              </Field>
              <Field label="Referencia bancaria" required>
                <Input value={bankReference} onChange={(event) => setBankReference(event.target.value)} placeholder="Número de referencia" required />
              </Field>
            </div>
            {feeQuote && (
              <div className="fee-summary">
                <div><span>Monto</span><strong>{moneyIn(depositCurrency, feeQuote.amount)}</strong></div>
                <div><span>Fee ({(feeQuote.feeBps / 100).toFixed(2)}%)</span><strong>−{moneyIn(depositCurrency, feeQuote.feeCents)}</strong></div>
                <div className="total"><span>Neto a acreditar en {depositCurrency}</span><strong>{moneyIn(depositCurrency, feeQuote.netCents)}</strong></div>
                {depositCurrency === 'VES' && feeQuote.usdEquivalentCents !== undefined && (
                  <div><span>Equivalente USD</span><span>{money(feeQuote.usdEquivalentCents)}</span></div>
                )}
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
          <div className="available-pill">
            Disponible para retiro: <strong>{moneyIn(withdrawCurrency, withdrawBalance)}</strong>
          </div>
          {bankAccounts.length === 0 ? (
            <Alert tone="warn">Agrega una cuenta bancaria para recibir tus retiros.</Alert>
          ) : (
            <form onSubmit={submitWithdraw} className="form-stack">
              <Field label="Cuenta destino" required>
                <Select value={withdrawAccountId} onChange={(event) => setWithdrawAccountId(event.target.value)}>
                  {bankAccounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.currency} · {account.bankName} · ••••{account.accountNumberLast4}
                      {account.isDefault ? ' (principal)' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label={`Monto a retirar (${withdrawCurrency === 'VES' ? 'Bs.' : 'USD'})`}
                required
                hint={
                  withdrawCurrency === 'VES' && rate
                    ? `Mínimo ≈ ${ves((info?.minWithdrawalCents ?? 1000) * rate)}`
                    : `Mínimo ${money(info?.minWithdrawalCents)}`
                }
              >
                <Input type="number" step="0.01" min="0.01" value={withdrawAmount} onChange={(event) => setWithdrawAmount(event.target.value)} required />
              </Field>
              <Alert tone="info">
                Recibirás exactamente el monto en {withdrawCurrency} indicado. No se aplica reconversión al pagar.
              </Alert>
              <Button type="submit" loading={busy} className="btn-block">Solicitar retiro</Button>
            </form>
          )}
          <Button variant="secondary" onClick={() => setBankModal(true)}><Plus size={16} /> Agregar cuenta bancaria</Button>
        </div>
      </Modal>

      <Modal open={bankModal} onClose={() => setBankModal(false)} title="Agregar cuenta bancaria" size="md">
        <form onSubmit={addBankAccount} className="form-stack">
          <Field label="Moneda de la cuenta" required>
            <Select value={newBank.currency} onChange={(event) => setNewBank({ ...newBank, currency: event.target.value as Currency })}>
              <option value="USD">USD — dólares</option>
              <option value="VES">VES — bolívares</option>
            </Select>
          </Field>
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
