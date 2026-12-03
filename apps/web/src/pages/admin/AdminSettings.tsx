import { useEffect, useState } from 'react';
import {
  Banknote,
  Building2,
  KeyRound,
  Percent,
  Plus,
  Save,
  Settings2,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../../lib/api';
import { useToast } from '../../lib/toast';
import { money, ves, formatRate, date, PERMISSION_LABELS, statusLabel } from '../../lib/format';
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Spinner, Tabs, Textarea } from '../../components/ui';

interface Settings {
  min_deposit_cents: number;
  min_withdrawal_cents: number;
  deposit_fee_min_bps: number;
  deposit_fee_max_bps: number;
  default_seller_commission_bps: number;
  escrow_qr_ttl_hours: number;
  platform_name: string;
  support_email: string;
  order_auto_cancel_hours: number;
}

interface FeeTier {
  id: string;
  label: string;
  minAmountCents: number;
  maxAmountCents: number | null;
  feeBps: number;
  isActive: boolean;
}

interface Bank {
  id: string;
  currency: 'USD' | 'VES';
  bankName: string;
  accountHolder: string;
  accountNumber: string;
  accountNumberLast4: string;
  accountType: string;
  rif?: string;
  instructions?: string;
  isActive: boolean;
}

interface Level {
  id: string;
  name: string;
  badge: string;
  color: string;
  minVolumeCents: number;
  minRating: number;
  minCompletedOrders: number;
  commissionBps: number;
  benefits?: string;
  sortOrder: number;
  isActive: boolean;
}

interface SubAdmin {
  id: string;
  email: string;
  fullName: string;
  status: string;
  createdAt: string;
  adminPermissions: Array<{ permission: string }>;
}

export default function AdminSettingsPage() {
  const { toast } = useToast();
  const [tab, setTab] = useState('general');
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tiers, setTiers] = useState<FeeTier[]>([]);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [levels, setLevels] = useState<Level[]>([]);
  const [admins, setAdmins] = useState<SubAdmin[]>([]);
  const [permissions, setPermissions] = useState<Array<{ permission: string; label: string }>>([]);
  const [busy, setBusy] = useState(false);

  const [tierModal, setTierModal] = useState(false);
  const [tierForm, setTierForm] = useState({ label: '', min: '', max: '', fee: '0.30' });
  const [bankModal, setBankModal] = useState(false);
  const [bankForm, setBankForm] = useState({ currency: 'USD', bankName: '', accountHolder: '', accountNumber: '', accountType: 'CORRIENTE', rif: '', instructions: '' });
  const [levelModal, setLevelModal] = useState(false);
  const [levelForm, setLevelForm] = useState({ name: '', badge: '', color: '#C9A227', minVolume: '', minRating: '', minOrders: '', commission: '', benefits: '', sortOrder: '1' });
  const [adminModal, setAdminModal] = useState(false);
  const [adminForm, setAdminForm] = useState({ fullName: '', email: '', password: '', permissions: [] as string[] });
  const [editAdmin, setEditAdmin] = useState<SubAdmin | null>(null);
  const [editPermissions, setEditPermissions] = useState<string[]>([]);
  const [tempPassword, setTempPassword] = useState('');
  const [rateData, setRateData] = useState<{ current: any; history: any[] } | null>(null);
  const [rateModal, setRateModal] = useState(false);
  const [rateForm, setRateForm] = useState({ rate: '', effectiveDate: new Date().toISOString().slice(0, 10), reason: '' });
  const [rateBusy, setRateBusy] = useState(false);

  async function load() {
    try {
      const [settingsResult, tierResult, bankResult, levelResult, adminResult, permissionResult, rateResult] = await Promise.all([
        api.get<{ data: Settings }>('/api/v1/admin/config/settings'),
        api.get<{ data: FeeTier[] }>('/api/v1/admin/config/fee-tiers'),
        api.get<{ data: Bank[] }>('/api/v1/admin/config/bank-accounts'),
        api.get<{ data: Level[] }>('/api/v1/admin/config/seller-levels'),
        api.get<{ data: SubAdmin[] }>('/api/v1/admin/config/subadmins'),
        api.get<{ data: Array<{ permission: string; label: string }> }>('/api/v1/admin/config/permissions'),
        api.get<{ data: { current: any; history: any[] } }>('/api/v1/admin/config/exchange-rate'),
      ]);
      setSettings(settingsResult.data);
      setTiers(tierResult.data);
      setBanks(bankResult.data);
      setLevels(levelResult.data);
      setAdmins(adminResult.data);
      setPermissions(permissionResult.data);
      setRateData(rateResult.data);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cargar configuración', 'error');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function saveSettings(event: React.FormEvent) {
    event.preventDefault();
    if (!settings) return;
    setBusy(true);
    try {
      const result = await api.patch<{ data: Settings }>('/api/v1/admin/config/settings', settings);
      setSettings(result.data);
      toast('Configuración actualizada');
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo guardar', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function exchangeRateRefresh() {
    setRateBusy(true);
    try {
      const result = await api.post<{ data: any }>('/api/v1/admin/config/exchange-rate/refresh');
      await load();
      toast(`Tasa actualizada: Bs. ${formatRate(result.data.rate)} / USD`);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar la tasa', 'error');
    } finally {
      setRateBusy(false);
    }
  }

  async function saveManualRate(event: React.FormEvent) {
    event.preventDefault();
    setRateBusy(true);
    try {
      await api.post('/api/v1/admin/config/exchange-rate/manual', {
        rate: Number(rateForm.rate),
        effectiveDate: rateForm.effectiveDate,
        reason: rateForm.reason,
      });
      toast('Tasa manual registrada con auditoría');
      setRateModal(false);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo guardar la tasa', 'error');
    } finally {
      setRateBusy(false);
    }
  }

  async function createTier(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/admin/config/fee-tiers', {
        label: tierForm.label,
        minAmountCents: Math.round(Number(tierForm.min || 0) * 100),
        maxAmountCents: tierForm.max ? Math.round(Number(tierForm.max) * 100) : null,
        feeBps: Math.round(Number(tierForm.fee) * 100),
      });
      toast('Banda creada');
      setTierModal(false);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function disableTier(id: string) {
    await api.delete(`/api/v1/admin/config/fee-tiers/${id}`);
    await load();
  }

  async function createBank(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/admin/config/bank-accounts', bankForm);
      toast('Cuenta oficial creada');
      setBankModal(false);
      setBankForm({ currency: 'USD', bankName: '', accountHolder: '', accountNumber: '', accountType: 'CORRIENTE', rif: '', instructions: '' });
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function disableBank(id: string) {
    await api.delete(`/api/v1/admin/config/bank-accounts/${id}`);
    await load();
  }

  async function createLevel(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/admin/config/seller-levels', {
        name: levelForm.name,
        badge: levelForm.badge,
        color: levelForm.color,
        minVolumeCents: Math.round(Number(levelForm.minVolume || 0) * 100),
        minRating: Number(levelForm.minRating || 0),
        minCompletedOrders: Number(levelForm.minOrders || 0),
        commissionBps: Math.round(Number(levelForm.commission) * 100),
        benefits: levelForm.benefits || undefined,
        sortOrder: Number(levelForm.sortOrder || 1),
      });
      toast('Nivel creado');
      setLevelModal(false);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function createAdmin(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api.post<{ meta?: { temporaryPassword: string } }>('/api/v1/admin/config/subadmins', {
        fullName: adminForm.fullName,
        email: adminForm.email,
        password: adminForm.password || undefined,
        permissions: adminForm.permissions,
      });
      if (result.meta?.temporaryPassword) setTempPassword(result.meta.temporaryPassword);
      else setAdminModal(false);
      toast('Sub-administrador creado');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo crear', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function savePermissions() {
    if (!editAdmin) return;
    setBusy(true);
    try {
      await api.patch(`/api/v1/admin/config/subadmins/${editAdmin.id}/permissions`, { permissions: editPermissions });
      toast('Permisos actualizados');
      setEditAdmin(null);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function revokeAdmin(id: string) {
    if (!window.confirm('¿Revocar este sub-administrador?')) return;
    await api.delete(`/api/v1/admin/config/subadmins/${id}`);
    await load();
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div><span className="eyebrow">Administración Master</span><h1>Configuración crítica</h1><p>Parámetros financieros, cuentas oficiales, niveles y permisos.</p></div>
        <Badge tone="gold"><ShieldCheck size={13} /> Solo Master</Badge>
      </div>
      <Alert tone="warn">
        Los cambios aquí afectan directamente las operaciones y los fees. Cada modificación queda registrada en auditoría.
      </Alert>
      <div className="tabs-row">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { value: 'general', label: 'General' },
            { value: 'rate', label: 'Tasa BCV' },
            { value: 'fees', label: 'Fees', count: tiers.length },
            { value: 'banks', label: 'Bancos', count: banks.filter((bank) => bank.isActive).length },
            { value: 'levels', label: 'Niveles', count: levels.length },
            { value: 'admins', label: 'Sub-admins', count: admins.length },
          ]}
        />
      </div>

      {tab === 'general' && settings && (
        <Card>
          <h2><Settings2 size={19} /> Parámetros generales</h2>
          <form onSubmit={saveSettings} className="form-stack">
            <div className="field-grid">
              <Field label="Nombre de la plataforma"><Input value={settings.platform_name} onChange={(event) => setSettings({ ...settings, platform_name: event.target.value })} /></Field>
              <Field label="Correo de soporte"><Input type="email" value={settings.support_email} onChange={(event) => setSettings({ ...settings, support_email: event.target.value })} /></Field>
            </div>
            <div className="field-grid">
              <Field label="Depósito mínimo (USD)" hint="Se guarda en centavos">
                <Input type="number" step="0.01" value={(settings.min_deposit_cents / 100).toFixed(2)} onChange={(event) => setSettings({ ...settings, min_deposit_cents: Math.round(Number(event.target.value) * 100) })} />
              </Field>
              <Field label="Retiro mínimo (USD)">
                <Input type="number" step="0.01" value={(settings.min_withdrawal_cents / 100).toFixed(2)} onChange={(event) => setSettings({ ...settings, min_withdrawal_cents: Math.round(Number(event.target.value) * 100) })} />
              </Field>
            </div>
            <div className="field-grid">
              <Field label="Fee mínimo depósito (%)" hint="Ej. 0.15">
                <Input type="number" step="0.01" value={(settings.deposit_fee_min_bps / 100).toFixed(2)} onChange={(event) => setSettings({ ...settings, deposit_fee_min_bps: Math.round(Number(event.target.value) * 100) })} />
              </Field>
              <Field label="Fee máximo depósito (%)">
                <Input type="number" step="0.01" value={(settings.deposit_fee_max_bps / 100).toFixed(2)} onChange={(event) => setSettings({ ...settings, deposit_fee_max_bps: Math.round(Number(event.target.value) * 100) })} />
              </Field>
            </div>
            <div className="field-grid">
              <Field label="Comisión por defecto (%)">
                <Input type="number" step="0.01" value={(settings.default_seller_commission_bps / 100).toFixed(2)} onChange={(event) => setSettings({ ...settings, default_seller_commission_bps: Math.round(Number(event.target.value) * 100) })} />
              </Field>
              <Field label="Vigencia QR (horas)">
                <Input type="number" value={settings.escrow_qr_ttl_hours} onChange={(event) => setSettings({ ...settings, escrow_qr_ttl_hours: Number(event.target.value) })} />
              </Field>
            </div>
            <Field label="Autocancelación de órdenes (horas)">
              <Input type="number" value={settings.order_auto_cancel_hours} onChange={(event) => setSettings({ ...settings, order_auto_cancel_hours: Number(event.target.value) })} />
            </Field>
            <Button type="submit" loading={busy}><Save size={16} /> Guardar configuración</Button>
          </form>
        </Card>
      )}

      {tab === 'rate' && (
        <Card>
          <div className="card-head">
            <h2><Percent size={19} /> Tasa oficial BCV (Cotizave)</h2>
            <div className="button-row">
              <Button variant="secondary" loading={rateBusy} onClick={exchangeRateRefresh}>Actualizar ahora</Button>
              <Button onClick={() => { setRateForm((prev) => ({ ...prev, rate: String(rateData?.current?.rate ?? '') })); setRateModal(true); }}>Fijar manual</Button>
            </div>
          </div>
          {rateData?.current ? (
            <>
              <div className="rate-admin-hero">
                <div><span>Tasa actual</span><strong>Bs. {formatRate(rateData.current.rate)}</strong><small>por 1 USD · {rateData.current.source}</small></div>
                <div><span>Fecha efectiva</span><strong>{rateData.current.effectiveDate}</strong><small>{rateData.current.stale ? 'Última tasa conocida' : 'Actualizada'}</small></div>
                <div><span>Fuente</span><strong>Cotizave · BCV</strong><small>{date(rateData.current.fetchedAt, true)}</small></div>
              </div>
              <Alert tone="info">
                La tasa se consulta automáticamente cada pocas horas y se guarda un histórico. Cada orden o depósito en Bs congela la tasa del momento; los cambios posteriores no alteran operaciones existentes.
              </Alert>
              <div className="table-scroll">
                <table className="data-table">
                  <thead><tr><th>Fecha efectiva</th><th>Tasa</th><th>Fuente</th><th>Consultada</th></tr></thead>
                  <tbody>
                    {rateData.history.map((row: any) => (
                      <tr key={row.id ?? `${row.fetchedAt}-${row.rate}`}>
                        <td>{row.effectiveDate}</td>
                        <td>Bs. {formatRate(row.rate)}</td>
                        <td><Badge tone={row.isManual ? 'warn' : 'info'}>{row.source}</Badge></td>
                        <td>{date(row.fetchedAt, true)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <Alert tone="warn">No hay tasa BCV disponible. Usa “Actualizar ahora” o fija una tasa manual.</Alert>
          )}
        </Card>
      )}

      {tab === 'fees' && (
        <Card>
          <div className="card-head"><h2><Percent size={19} /> Bandas de fee de depósito</h2><Button size="sm" onClick={() => setTierModal(true)}><Plus size={14} /> Nueva banda</Button></div>
          <p className="muted">El fee se cobra sobre el monto depositado y se descuenta del neto acreditado. Las bandas no pueden solaparse.</p>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Banda</th><th>Desde</th><th>Hasta</th><th>Fee</th><th>Estado</th><th /></tr></thead>
              <tbody>
                {tiers.map((tier) => (
                  <tr key={tier.id}>
                    <td>{tier.label}</td>
                    <td>{money(tier.minAmountCents)}</td>
                    <td>{tier.maxAmountCents ? money(tier.maxAmountCents) : 'Sin límite'}</td>
                    <td>{(tier.feeBps / 100).toFixed(2)}%</td>
                    <td><Badge tone={tier.isActive ? 'success' : 'neutral'}>{tier.isActive ? 'Activa' : 'Inactiva'}</Badge></td>
                    <td>{tier.isActive && <Button variant="ghost" size="sm" onClick={() => disableTier(tier.id)}><Trash2 size={14} /></Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'banks' && (
        <Card>
          <div className="card-head"><h2><Building2 size={19} /> Cuentas bancarias oficiales</h2><Button size="sm" onClick={() => setBankModal(true)}><Plus size={14} /> Nueva cuenta</Button></div>
          <div className="official-banks admin-banks">
            {banks.map((bank) => (
              <div key={bank.id} className="official-bank">
                <Building2 size={20} />
                <div>
                  <strong>{bank.bankName} {!bank.isActive && <Badge tone="neutral">Inactiva</Badge>}</strong>
                  <span>{bank.accountHolder}</span>
                  <code>{bank.accountNumber}</code>
                  <small>{bank.accountType} · {bank.rif ?? 'sin RIF'} · {bank.currency}</small>
                </div>
                {bank.isActive && <Button variant="ghost" size="sm" onClick={() => disableBank(bank.id)}><Trash2 size={14} /></Button>}
              </div>
            ))}
            {banks.length === 0 && <p className="muted">No hay cuentas oficiales configuradas. Los usuarios no podrán depositar.</p>}
          </div>
        </Card>
      )}

      {tab === 'levels' && (
        <Card>
          <div className="card-head"><h2><ShieldCheck size={19} /> Niveles de vendedor</h2><Button size="sm" onClick={() => setLevelModal(true)}><Plus size={14} /> Nuevo nivel</Button></div>
          <div className="table-scroll">
            <table className="data-table">
              <thead><tr><th>Nivel</th><th>Volumen mínimo</th><th>Rating mínimo</th><th>Órdenes</th><th>Comisión</th><th>Estado</th></tr></thead>
              <tbody>
                {levels.map((level) => (
                  <tr key={level.id}>
                    <td><span style={{ color: level.color }}>●</span> {level.name}</td>
                    <td>{money(level.minVolumeCents)}</td>
                    <td>{level.minRating.toFixed(1)}</td>
                    <td>{level.minCompletedOrders}</td>
                    <td>{(level.commissionBps / 100).toFixed(2)}%</td>
                    <td><Badge tone={level.isActive ? 'success' : 'neutral'}>{level.isActive ? 'Activo' : 'Inactivo'}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === 'admins' && (
        <Card>
          <div className="card-head"><h2><Users size={19} /> Sub-administradores</h2><Button size="sm" onClick={() => setAdminModal(true)}><Plus size={14} /> Nuevo sub-admin</Button></div>
          <div className="admin-table-card">
            {admins.map((admin) => (
              <div key={admin.id} className="subadmin-row">
                <div><strong>{admin.fullName}</strong><small>{admin.email} · {statusLabel(admin.status)}</small></div>
                <div className="permission-chips">
                  {admin.adminPermissions.map((permission) => <span key={permission.permission}>{PERMISSION_LABELS[permission.permission] ?? permission.permission}</span>)}
                </div>
                <div className="row-actions">
                  <Button variant="secondary" size="sm" onClick={() => { setEditAdmin(admin); setEditPermissions(admin.adminPermissions.map((p) => p.permission)); }}>Permisos</Button>
                  <Button variant="ghost" size="sm" onClick={() => revokeAdmin(admin.id)}><Trash2 size={14} /></Button>
                </div>
              </div>
            ))}
            {admins.length === 0 && <p className="muted">No hay sub-administradores.</p>}
          </div>
        </Card>
      )}

      <Modal open={tierModal} onClose={() => setTierModal(false)} title="Nueva banda de fee" size="sm">
        <form onSubmit={createTier} className="form-stack">
          <Field label="Etiqueta" required><Input value={tierForm.label} onChange={(event) => setTierForm({ ...tierForm, label: event.target.value })} required /></Field>
          <div className="field-grid">
            <Field label="Desde (USD)" required><Input type="number" step="0.01" value={tierForm.min} onChange={(event) => setTierForm({ ...tierForm, min: event.target.value })} required /></Field>
            <Field label="Hasta (USD)"><Input type="number" step="0.01" value={tierForm.max} onChange={(event) => setTierForm({ ...tierForm, max: event.target.value })} /></Field>
          </div>
          <Field label="Fee (%)" required hint="Entre 0.15% y 0.30%"><Input type="number" step="0.01" value={tierForm.fee} onChange={(event) => setTierForm({ ...tierForm, fee: event.target.value })} required /></Field>
          <Button type="submit" loading={busy}>Crear banda</Button>
        </form>
      </Modal>

      <Modal open={bankModal} onClose={() => setBankModal(false)} title="Nueva cuenta oficial" size="md">
        <form onSubmit={createBank} className="form-stack">
          <Field label="Moneda de la cuenta" required>
            <Select value={bankForm.currency} onChange={(event) => setBankForm({ ...bankForm, currency: event.target.value })}>
              <option value="USD">USD — dólares</option>
              <option value="VES">VES — bolívares</option>
            </Select>
          </Field>
          <div className="field-grid">
            <Field label="Banco" required><Input value={bankForm.bankName} onChange={(event) => setBankForm({ ...bankForm, bankName: event.target.value })} required /></Field>
            <Field label="Tipo" required>
              <Select value={bankForm.accountType} onChange={(event) => setBankForm({ ...bankForm, accountType: event.target.value })}>
                <option value="CORRIENTE">Corriente</option>
                <option value="AHORRO">Ahorro</option>
              </Select>
            </Field>
          </div>
          <Field label="Titular" required><Input value={bankForm.accountHolder} onChange={(event) => setBankForm({ ...bankForm, accountHolder: event.target.value })} required /></Field>
          <Field label="Número de cuenta" required><Input value={bankForm.accountNumber} onChange={(event) => setBankForm({ ...bankForm, accountNumber: event.target.value })} required /></Field>
          <div className="field-grid">
            <Field label="RIF"><Input value={bankForm.rif} onChange={(event) => setBankForm({ ...bankForm, rif: event.target.value })} /></Field>
            <Field label="Instrucciones"><Input value={bankForm.instructions} onChange={(event) => setBankForm({ ...bankForm, instructions: event.target.value })} /></Field>
          </div>
          <Button type="submit" loading={busy}>Crear cuenta</Button>
        </form>
      </Modal>

      <Modal open={rateModal} onClose={() => setRateModal(false)} title="Fijar tasa BCV manual" size="md">
        <form onSubmit={saveManualRate} className="form-stack">
          <Alert tone="warn">
            Usa esta opción solo para corregir una incidencia del proveedor. Queda auditada y afecta nuevas operaciones, no las ya congeladas.
          </Alert>
          <Field label="Bolívares por 1 USD" required>
            <Input type="number" step="0.0001" min="0.0001" value={rateForm.rate} onChange={(event) => setRateForm({ ...rateForm, rate: event.target.value })} required />
          </Field>
          <Field label="Fecha efectiva" required>
            <Input type="date" value={rateForm.effectiveDate} onChange={(event) => setRateForm({ ...rateForm, effectiveDate: event.target.value })} required />
          </Field>
          <Field label="Motivo" required>
            <Textarea rows={3} value={rateForm.reason} onChange={(event) => setRateForm({ ...rateForm, reason: event.target.value })} required />
          </Field>
          <Button type="submit" loading={rateBusy} disabled={rateForm.reason.trim().length < 10}>Guardar tasa manual</Button>
        </form>
      </Modal>

      <Modal open={levelModal} onClose={() => setLevelModal(false)} title="Nuevo nivel de vendedor" size="md">
        <form onSubmit={createLevel} className="form-stack">
          <div className="field-grid">
            <Field label="Nombre" required><Input value={levelForm.name} onChange={(event) => setLevelForm({ ...levelForm, name: event.target.value })} required /></Field>
            <Field label="Insignia" required><Input value={levelForm.badge} onChange={(event) => setLevelForm({ ...levelForm, badge: event.target.value })} required /></Field>
          </div>
          <div className="field-grid">
            <Field label="Color" required><Input type="color" value={levelForm.color} onChange={(event) => setLevelForm({ ...levelForm, color: event.target.value })} /></Field>
            <Field label="Orden"><Input type="number" value={levelForm.sortOrder} onChange={(event) => setLevelForm({ ...levelForm, sortOrder: event.target.value })} /></Field>
          </div>
          <div className="field-grid">
            <Field label="Volumen mínimo (USD)"><Input type="number" step="0.01" value={levelForm.minVolume} onChange={(event) => setLevelForm({ ...levelForm, minVolume: event.target.value })} /></Field>
            <Field label="Rating mínimo"><Input type="number" step="0.1" max="5" value={levelForm.minRating} onChange={(event) => setLevelForm({ ...levelForm, minRating: event.target.value })} /></Field>
          </div>
          <div className="field-grid">
            <Field label="Órdenes mínimas"><Input type="number" value={levelForm.minOrders} onChange={(event) => setLevelForm({ ...levelForm, minOrders: event.target.value })} /></Field>
            <Field label="Comisión (%)" required><Input type="number" step="0.01" value={levelForm.commission} onChange={(event) => setLevelForm({ ...levelForm, commission: event.target.value })} required /></Field>
          </div>
          <Field label="Beneficios"><Textarea rows={2} value={levelForm.benefits} onChange={(event) => setLevelForm({ ...levelForm, benefits: event.target.value })} /></Field>
          <Button type="submit" loading={busy}>Crear nivel</Button>
        </form>
      </Modal>

      <Modal open={adminModal} onClose={() => { setAdminModal(false); setTempPassword(''); }} title="Nuevo sub-administrador" size="md">
        {tempPassword ? (
          <div className="form-stack">
            <Alert tone="success">Sub-administrador creado. Guarda esta contraseña temporal, no se volverá a mostrar.</Alert>
            <code className="temp-password">{tempPassword}</code>
            <Button onClick={() => { setAdminModal(false); setTempPassword(''); }}>Entendido</Button>
          </div>
        ) : (
          <form onSubmit={createAdmin} className="form-stack">
            <Field label="Nombre completo" required><Input value={adminForm.fullName} onChange={(event) => setAdminForm({ ...adminForm, fullName: event.target.value })} required /></Field>
            <Field label="Correo" required><Input type="email" value={adminForm.email} onChange={(event) => setAdminForm({ ...adminForm, email: event.target.value })} required /></Field>
            <Field label="Contraseña temporal" hint="Opcional. Se genera automáticamente."><Input value={adminForm.password} onChange={(event) => setAdminForm({ ...adminForm, password: event.target.value })} /></Field>
            <Field label="Permisos" required>
              <div className="permission-grid">
                {permissions.map((permission) => (
                  <label key={permission.permission} className="checkbox">
                    <input
                      type="checkbox"
                      checked={adminForm.permissions.includes(permission.permission)}
                      onChange={(event) =>
                        setAdminForm({
                          ...adminForm,
                          permissions: event.target.checked
                            ? [...adminForm.permissions, permission.permission]
                            : adminForm.permissions.filter((item) => item !== permission.permission),
                        })
                      }
                    />
                    {permission.label}
                  </label>
                ))}
              </div>
            </Field>
            <Button type="submit" loading={busy} disabled={adminForm.permissions.length === 0}>Crear sub-admin</Button>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(editAdmin)} onClose={() => setEditAdmin(null)} title="Editar permisos" size="md">
        {editAdmin && (
          <div className="form-stack">
            <p><strong>{editAdmin.fullName}</strong><br /><span className="muted">{editAdmin.email}</span></p>
            <div className="permission-grid">
              {permissions.map((permission) => (
                <label key={permission.permission} className="checkbox">
                  <input
                    type="checkbox"
                    checked={editPermissions.includes(permission.permission)}
                    onChange={(event) =>
                      setEditPermissions(
                        event.target.checked
                          ? [...editPermissions, permission.permission]
                          : editPermissions.filter((item) => item !== permission.permission),
                      )
                    }
                  />
                  {permission.label}
                </label>
              ))}
            </div>
            <Button loading={busy} disabled={editPermissions.length === 0} onClick={savePermissions}><KeyRound size={15} /> Guardar permisos</Button>
          </div>
        )}
      </Modal>
    </div>
  );
}
