import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, LockKeyhole, ShieldCheck, Wallet } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { Button, Field, Input, Alert } from '../components/ui';
import { Logo } from '../components/Layout';

export default function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const next = params.get('next') || '/app';

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError('');
    try {
      await login(email, password);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-aside">
        <Link to="/" className="auth-logo">
          <Logo light />
        </Link>
        <div className="auth-aside-copy">
          <span className="hero-kicker light">
            <ShieldCheck size={15} /> Custodia que protege
          </span>
          <h1>Tu próxima compra, sin riesgos.</h1>
          <p>
            CUDMarket retiene el pago, verifica el producto en sucursal y lo libera solo cuando lo
            recibes.
          </p>
          <div className="auth-features">
            <div><Wallet size={20} /><span><strong>Escrow real</strong>Fondos retenidos hasta la entrega.</span></div>
            <div><LockKeyhole size={20} /><span><strong>QR cifrado</strong>Solo el titular retira su pedido.</span></div>
            <div><ShieldCheck size={20} /><span><strong>Aliados verificados</strong>Inspección física en cada despacho.</span></div>
          </div>
        </div>
        <p className="auth-aside-foot">cudmarket.com · Operaciones en USD y VES</p>
      </div>
      <div className="auth-form-side">
        <div className="auth-form-wrap">
          <Link to="/" className="mobile-auth-logo"><Logo /></Link>
          <span className="eyebrow">Bienvenido de vuelta</span>
          <h2>Inicia sesión en CUDMarket</h2>
          <p className="auth-sub">Accede a tu wallet, pedidos y panel de operaciones.</p>
          {error && <Alert tone="danger">{error}</Alert>}
          <form onSubmit={submit} className="auth-form">
            <Field label="Correo electrónico" required>
              <Input
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="tu@correo.com"
                required
              />
            </Field>
            <Field label="Contraseña" required>
              <Input
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Tu contraseña"
                required
              />
            </Field>
            <div className="auth-row">
              <label className="checkbox">
                <input type="checkbox" /> Recordarme
              </label>
              <a href="mailto:soporte@cudmarket.com?subject=Recuperar acceso">¿Olvidaste tu contraseña?</a>
            </div>
            <Button type="submit" className="btn-block btn-lg" loading={loading}>
              Entrar <ArrowRight size={17} />
            </Button>
          </form>
          <p className="auth-switch">
            ¿Aún no tienes cuenta? <Link to="/register">Crear cuenta gratis</Link>
          </p>
          <p className="auth-terms">
            Al continuar aceptas los <Link to="/terms">Términos</Link> y la{' '}
            <Link to="/privacy">Política de privacidad</Link>.
          </p>
        </div>
      </div>
    </div>
  );
}
