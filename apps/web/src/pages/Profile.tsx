import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, CheckCircle2, LockKeyhole, LogOut, ShieldCheck, Store, UserRound } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { date, statusLabel } from '../lib/format';
import type { SellerProfile } from '../types';
import { Alert, Badge, Button, Card, Field, Input, Modal, Select, Spinner, Textarea } from '../components/ui';

interface ProfileData {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: string;
  status: string;
  kycStatus: string;
  isLegalEntity: boolean;
  companyName?: string | null;
  rif?: string | null;
  createdAt: string;
  sellerProfile?: SellerProfile | null;
  partnerProfile?: { businessName: string; status: string };
  kycVerifications: Array<{ status: string; reviewNotes?: string | null }>;
}

export default function ProfilePage() {
  const { user, reload, logout } = useAuth();
  const { toast } = useToast();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [sellerModal, setSellerModal] = useState(false);
  const [passwordModal, setPasswordModal] = useState(false);
  const [sellerForm, setSellerForm] = useState({ storeName: '', sellerType: 'NATURAL', bio: '' });
  const [passwords, setPasswords] = useState({ current: '', next: '', confirm: '' });
  const [form, setForm] = useState({ fullName: '', phone: '', isLegalEntity: false, companyName: '', rif: '' });

  async function load() {
    try {
      const result = await api.get<{ data: ProfileData }>('/api/v1/users/profile');
      setProfile(result.data);
      setForm({
        fullName: result.data.fullName,
        phone: result.data.phone ?? '',
        isLegalEntity: result.data.isLegalEntity,
        companyName: result.data.companyName ?? '',
        rif: result.data.rif ?? '',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.patch('/api/v1/users/profile', {
        fullName: form.fullName,
        phone: form.phone || null,
        isLegalEntity: form.isLegalEntity,
        companyName: form.companyName || null,
        rif: form.rif || null,
      });
      toast('Perfil actualizado');
      await Promise.all([load(), reload()]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar el perfil', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function applySeller(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      await api.post('/api/v1/users/seller-application', { ...sellerForm, acceptedSellerTerms: true });
      toast('Solicitud de vendedor enviada');
      setSellerModal(false);
      await Promise.all([load(), reload()]);
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo enviar la solicitud', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    if (passwords.next !== passwords.confirm) {
      toast('Las contraseñas nuevas no coinciden', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.post('/api/v1/auth/change-password', {
        currentPassword: passwords.current,
        newPassword: passwords.next,
      });
      toast('Contraseña actualizada. Inicia sesión de nuevo.');
      await logout();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo cambiar la contraseña', 'error');
    } finally {
      setSaving(false);
    }
  }

  async function logoutAll() {
    try {
      await api.post('/api/v1/auth/logout-all');
      await logout();
    } catch {
      await logout();
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;
  if (!profile) return null;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Cuenta</span>
          <h1>Mi perfil</h1>
          <p>Gestiona tus datos personales, seguridad y solicitud de vendedor.</p>
        </div>
        <Badge tone={profile.kycStatus === 'APPROVED' ? 'success' : profile.kycStatus === 'PENDING' ? 'warn' : 'neutral'}>
          KYC: {statusLabel(profile.kycStatus)}
        </Badge>
      </div>

      <div className="profile-grid">
        <div>
          <Card>
            <div className="card-head">
              <h2><UserRound size={19} /> Datos personales</h2>
              <span className="muted">Miembro desde {date(profile.createdAt)}</span>
            </div>
            <form onSubmit={save} className="form-stack">
              <div className="field-grid">
                <Field label="Nombre completo" required>
                  <Input value={form.fullName} onChange={(event) => setForm({ ...form, fullName: event.target.value })} required />
                </Field>
                <Field label="Teléfono">
                  <Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
                </Field>
              </div>
              <Field label="Correo electrónico">
                <Input value={profile.email} disabled />
              </Field>
              <label className="checkbox">
                <input type="checkbox" checked={form.isLegalEntity} onChange={(event) => setForm({ ...form, isLegalEntity: event.target.checked })} />
                Opero como persona jurídica / empresa
              </label>
              {form.isLegalEntity && (
                <div className="field-grid">
                  <Field label="Razón social" required>
                    <Input value={form.companyName} onChange={(event) => setForm({ ...form, companyName: event.target.value })} />
                  </Field>
                  <Field label="RIF" required>
                    <Input value={form.rif} onChange={(event) => setForm({ ...form, rif: event.target.value })} />
                  </Field>
                </div>
              )}
              <Button type="submit" loading={saving}>Guardar cambios</Button>
            </form>
          </Card>

          <Card>
            <h2><Store size={19} /> Cuenta de vendedor</h2>
            {profile.sellerProfile ? (
              <div className="seller-status-panel">
                <div>
                  <strong>{profile.sellerProfile.storeName}</strong>
                  <p>{profile.sellerProfile.sellerType === 'LEGAL' ? 'Persona jurídica' : 'Persona natural'}</p>
                </div>
                <Badge tone={profile.sellerProfile.status === 'ACTIVE' ? 'success' : profile.sellerProfile.status === 'PENDING' ? 'warn' : 'danger'}>
                  {statusLabel(profile.sellerProfile.status)}
                </Badge>
              </div>
            ) : (
              <>
                <p className="muted">
                  Publica artículos y cobra con custodia. Necesitas el KYC aprobado y completar la solicitud.
                </p>
                {profile.kycStatus === 'APPROVED' ? (
                  <Button onClick={() => setSellerModal(true)}><Store size={16} /> Solicitar ser vendedor</Button>
                ) : (
                  <Link to="/app/kyc" className="btn btn-secondary">Completar KYC primero</Link>
                )}
              </>
            )}
          </Card>

          <Card>
            <h2><LockKeyhole size={19} /> Seguridad</h2>
            <div className="security-actions">
              <div><strong>Contraseña</strong><span>Usa una contraseña única de al menos 12 caracteres.</span></div>
              <Button variant="secondary" onClick={() => setPasswordModal(true)}>Cambiar contraseña</Button>
            </div>
            <div className="security-actions">
              <div><strong>Dispositivos</strong><span>Cierra todas las sesiones activas en todos tus dispositivos.</span></div>
              <Button variant="secondary" onClick={logoutAll}><LogOut size={15} /> Cerrar todas</Button>
            </div>
          </Card>
        </div>

        <aside>
          <Card className="profile-side-card">
            <h2>Verificación</h2>
            <div className={`kyc-indicator kyc-${profile.kycStatus.toLowerCase()}`}>
              {profile.kycStatus === 'APPROVED' ? <CheckCircle2 size={26} /> : <ShieldCheck size={26} />}
              <strong>{statusLabel(profile.kycStatus)}</strong>
            </div>
            {profile.kycStatus !== 'APPROVED' && (
              <Link to="/app/kyc" className="btn btn-primary btn-block">
                {profile.kycStatus === 'REJECTED' ? 'Reintentar KYC' : 'Completar KYC'}
              </Link>
            )}
            <div className="profile-facts">
              <div><span>Rol</span><strong>{profile.role === 'BUYER' ? 'Cliente' : profile.role === 'SELLER' ? 'Vendedor' : profile.role === 'PARTNER' ? 'Aliado' : profile.role === 'MASTER' ? 'Master' : 'Sub-admin'}</strong></div>
              <div><span>Estado</span><strong>{statusLabel(profile.status)}</strong></div>
              {profile.sellerProfile && <div><span>Nivel</span><strong>{profile.sellerProfile.level?.name ?? '—'}</strong></div>}
              {profile.partnerProfile && <div><span>Aliado</span><strong>{profile.partnerProfile.businessName}</strong></div>}
            </div>
          </Card>
          <Card className="profile-side-card">
            <h3>Enlaces útiles</h3>
            <div className="quick-actions">
              <Link to="/app/agencies"><Store size={17} /> Mis agencias</Link>
              <Link to="/app/wallet"><BadgeCheck size={17} /> Wallet y cuentas</Link>
              <Link to="/app/appeals"><ShieldCheck size={17} /> Apelaciones</Link>
              <Link to="/forum"><Store size={17} /> Foro de sugerencias</Link>
            </div>
          </Card>
        </aside>
      </div>

      <Modal open={sellerModal} onClose={() => setSellerModal(false)} title="Solicitar cuenta de vendedor" size="md">
        <form onSubmit={applySeller} className="form-stack">
          <Field label="Nombre de la tienda" required>
            <Input value={sellerForm.storeName} onChange={(event) => setSellerForm({ ...sellerForm, storeName: event.target.value })} required minLength={3} />
          </Field>
          <Field label="Tipo de vendedor" required>
            <Select value={sellerForm.sellerType} onChange={(event) => setSellerForm({ ...sellerForm, sellerType: event.target.value })}>
              <option value="NATURAL">Persona natural</option>
              <option value="LEGAL">Persona jurídica</option>
            </Select>
          </Field>
          {sellerForm.sellerType === 'NATURAL' && (
            <Alert tone="info">
              Como persona natural, cada anuncio requerirá un video mostrando el producto, la fecha y el nombre CUDMarket.
            </Alert>
          )}
          <Field label="Descripción de tu tienda">
            <Textarea rows={3} maxLength={1000} value={sellerForm.bio} onChange={(event) => setSellerForm({ ...sellerForm, bio: event.target.value })} />
          </Field>
          <label className="checkbox">
            <input type="checkbox" required /> Acepto las políticas de vendedor y la obligación de veracidad del anuncio.
          </label>
          <Button type="submit" loading={saving}>Enviar solicitud</Button>
        </form>
      </Modal>

      <Modal open={passwordModal} onClose={() => setPasswordModal(false)} title="Cambiar contraseña" size="sm">
        <form onSubmit={changePassword} className="form-stack">
          <Field label="Contraseña actual" required>
            <Input type="password" value={passwords.current} onChange={(event) => setPasswords({ ...passwords, current: event.target.value })} required />
          </Field>
          <Field label="Nueva contraseña" required hint="Mínimo 12 caracteres, mayúscula, minúscula, número y símbolo.">
            <Input type="password" value={passwords.next} onChange={(event) => setPasswords({ ...passwords, next: event.target.value })} required />
          </Field>
          <Field label="Confirmar nueva contraseña" required>
            <Input type="password" value={passwords.confirm} onChange={(event) => setPasswords({ ...passwords, confirm: event.target.value })} required />
          </Field>
          <Button type="submit" loading={saving}>Actualizar contraseña</Button>
        </form>
      </Modal>
    </div>
  );
}
