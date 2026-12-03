import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Alert, Button, Field, Input } from '../components/ui';
import { Logo } from '../components/Layout';

export default function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [terms, setTerms] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const passwordChecks = [
    password.length >= 12,
    /[A-Z]/.test(password),
    /[a-z]/.test(password),
    /[0-9]/.test(password),
    /[^A-Za-z0-9]/.test(password),
  ];

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Las contraseñas no coinciden');
      return;
    }
    if (!passwordChecks.every(Boolean)) {
      setError('La contraseña no cumple todos los requisitos de seguridad');
      return;
    }
    if (!terms) {
      setError('Debes aceptar los términos y la política de privacidad');
      return;
    }
    setLoading(true);
    try {
      await register({ fullName, email, phone: phone || undefined, password });
      navigate(params.get('next') || '/app', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear la cuenta');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page register-page">
      <div className="auth-aside">
        <Link to="/" className="auth-logo"><Logo light /></Link>
        <div className="auth-aside-copy">
          <span className="hero-kicker light"><ShieldCheck size={15} /> Únete a CUDMarket</span>
          <h1>Compra seguro. Vende con confianza.</h1>
          <p>
            Crea tu cuenta en minutos y activa la protección de custodia en cada operación.
          </p>
          <ul className="auth-checklist">
            <li><CheckCircle2 size={17} /> Dinero protegido hasta que retiras</li>
            <li><CheckCircle2 size={17} /> Sucursales aliadas en todo el país</li>
            <li><CheckCircle2 size={17} /> Vendedores verificados con KYC</li>
            <li><CheckCircle2 size={17} /> Apelaciones y soporte humano</li>
          </ul>
        </div>
        <p className="auth-aside-foot">cudmarket.com · Marketplace con escrow</p>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <Link to="/" className="mobile-auth-logo"><Logo /></Link>
          <span className="eyebrow">Crear cuenta</span>
          <h2>Empieza a operar con protección</h2>
          <p className="auth-sub">Solo necesitas tus datos básicos. El KYC se completa después.</p>
          {error && <Alert tone="danger">{error}</Alert>}
          <form onSubmit={submit} className="auth-form">
            <Field label="Nombre completo" required>
              <Input
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                placeholder="Nombre y apellido"
                autoComplete="name"
                required
              />
            </Field>
            <div className="field-grid">
              <Field label="Correo electrónico" required>
                <Input
                  type="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="tu@correo.com"
                  autoComplete="email"
                  required
                />
              </Field>
              <Field label="Teléfono" hint="Con código de país">
                <Input
                  value={phone}
                  onChange={(event) => setPhone(event.target.value)}
                  placeholder="+58 412 000 0000"
                  autoComplete="tel"
                />
              </Field>
            </div>
            <Field label="Contraseña" required>
              <Input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Mínimo 12 caracteres"
                autoComplete="new-password"
                required
              />
            </Field>
            <div className="password-checks">
              {[
                ['12+ caracteres', passwordChecks[0]],
                ['Mayúscula', passwordChecks[1]],
                ['Minúscula', passwordChecks[2]],
                ['Número', passwordChecks[3]],
                ['Símbolo', passwordChecks[4]],
              ].map(([label, ok]) => (
                <span key={String(label)} className={ok ? 'ok' : ''}>
                  <CheckCircle2 size={12} /> {label}
                </span>
              ))}
            </div>
            <Field label="Confirmar contraseña" required>
              <Input
                type="password"
                value={confirm}
                onChange={(event) => setConfirm(event.target.value)}
                autoComplete="new-password"
                required
              />
            </Field>
            <label className="checkbox terms-check">
              <input type="checkbox" checked={terms} onChange={(event) => setTerms(event.target.checked)} />
              <span>
                Acepto los <Link to="/terms">términos y condiciones</Link> y la{' '}
                <Link to="/privacy">política de privacidad</Link>.
              </span>
            </label>
            <Button type="submit" className="btn-block btn-lg" loading={loading}>
              Crear cuenta <ArrowRight size={17} />
            </Button>
          </form>
          <p className="auth-switch">
            ¿Ya tienes cuenta? <Link to="/login">Iniciar sesión</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
