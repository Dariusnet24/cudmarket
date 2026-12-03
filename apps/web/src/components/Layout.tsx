import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  ShoppingBag,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { api } from '../lib/api';
import { formatRate } from '../lib/format';
import { useRate } from '../lib/rate';
import { initials } from '../lib/format';
import { Button } from './ui';

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <Link to="/" className={`logo ${light ? 'logo-light' : ''}`} aria-label="CUDMarket inicio">
      <span className="logo-mark">C</span>
      <span className="logo-text">
        CUD<span>Market</span>
      </span>
    </Link>
  );
}

export function PublicLayout() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState('');
  const { user } = useAuth();
  const { rate } = useRate();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setMenuOpen(false);
  }, [location.pathname]);

  function submitSearch(event: React.FormEvent) {
    event.preventDefault();
    navigate(`/marketplace?q=${encodeURIComponent(search)}`);
  }

  return (
    <div className="site-shell">
      <header className="public-header">
        <div className="container header-inner">
          <Logo />
          <nav className={`public-nav ${menuOpen ? 'open' : ''}`}>
            <NavLink to="/marketplace">Explorar</NavLink>
            <NavLink to="/how-it-works">Cómo funciona</NavLink>
            <NavLink to="/forum">Foro e ideas</NavLink>
            <NavLink to="/security">Seguridad</NavLink>
          </nav>
          <form className="header-search" onSubmit={submitSearch}>
            <Search size={16} />
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Busca con IA: “laptop para diseño”"
              aria-label="Buscar productos"
            />
          </form>
          <div className="header-actions">
            {rate && (
              <span className="bcv-chip" title={`Tasa BCV del ${rate.effectiveDate}`}>
                <span>BCV</span> Bs. {formatRate(rate.rate)}
              </span>
            )}
            {user ? (
              <Link to="/app" className="btn btn-primary btn-sm">
                <ShoppingBag size={16} /> Mi panel
              </Link>
            ) : (
              <>
                <Link to="/login" className="header-link">
                  Entrar
                </Link>
                <Link to="/register" className="btn btn-primary btn-sm">
                  Crear cuenta
                </Link>
              </>
            )}
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setMenuOpen((v) => !v)}
              aria-label="Abrir menú"
            >
              {menuOpen ? <X size={22} /> : <Menu size={22} />}
            </button>
          </div>
        </div>
        {menuOpen && (
          <div className="mobile-nav">
            <NavLink to="/marketplace">Explorar</NavLink>
            <NavLink to="/how-it-works">Cómo funciona</NavLink>
            <NavLink to="/forum">Foro e ideas</NavLink>
            <NavLink to="/security">Seguridad</NavLink>
            {!user && <NavLink to="/login">Entrar</NavLink>}
          </div>
        )}
      </header>
      <main className="site-main">
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container footer-grid">
          <div>
            <Logo light />
            <p className="footer-tagline">
              El marketplace donde tu dinero y tu producto están protegidos hasta la entrega.
            </p>
            <div className="footer-trust">
              <ShieldCheck size={16} /> Custodia con ledger auditable · QR cifrado AES-256
            </div>
          </div>
          <div>
            <h4>Comprar</h4>
            <Link to="/marketplace">Explorar productos</Link>
            <Link to="/how-it-works">Cómo funciona</Link>
            <Link to="/security">Seguridad y custodia</Link>
          </div>
          <div>
            <h4>Vender</h4>
            <Link to="/register">Crear cuenta</Link>
            <Link to="/app/seller/apply">Ser vendedor</Link>
            <Link to="/forum">Foro de mejoras</Link>
          </div>
          <div>
            <h4>Legal</h4>
            <Link to="/terms">Términos y condiciones</Link>
            <Link to="/privacy">Política de privacidad</Link>
            <a href="mailto:soporte@cudmarket.com">soporte@cudmarket.com</a>
          </div>
        </div>
        <div className="container footer-bottom">
          <span>© {new Date().getFullYear()} CUDMarket. Todos los derechos reservados.</span>
          <span>Hecho para Venezuela · Operaciones en USD y VES</span>
        </div>
      </footer>
    </div>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const { rate } = useRate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const [notifications, setNotifications] = useState(0);
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    setSidebarOpen(false);
    setUserMenu(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    async function load() {
      try {
        const result = await api.get<{ meta: { unread: number } }>(
          '/api/v1/users/notifications?pageSize=1',
        );
        if (!cancelled) setNotifications(result.meta?.unread ?? 0);
      } catch {
        // silencioso
      }
    }
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [user, location.pathname]);

  if (!user) return null;
  const role = user.role;
  const isAdmin = role === 'MASTER' || role === 'SUBADMIN';

  const sellerLinks = [
    { to: '/app', label: 'Resumen', icon: 'dashboard' },
    { to: '/app/seller/products', label: 'Mis productos', icon: 'store' },
    { to: '/app/orders?role=seller', label: 'Ventas', icon: 'package' },
    { to: '/app/wallet', label: 'Wallet', icon: 'wallet' },
    { to: '/app/appeals', label: 'Apelaciones', icon: 'alert' },
    { to: '/app/kyc', label: 'KYC', icon: 'shield' },
    { to: '/app/profile', label: 'Perfil', icon: 'user' },
  ];
  const buyerLinks = [
    { to: '/app', label: 'Resumen', icon: 'dashboard' },
    { to: '/app/orders', label: 'Mis compras', icon: 'package' },
    { to: '/app/wallet', label: 'Wallet', icon: 'wallet' },
    { to: '/app/agencies', label: 'Mis agencias', icon: 'pin' },
    { to: '/app/appeals', label: 'Apelaciones', icon: 'alert' },
    { to: '/app/kyc', label: 'KYC', icon: 'shield' },
    { to: '/app/profile', label: 'Perfil', icon: 'user' },
  ];
  const partnerLinks = [
    { to: '/app', label: 'Resumen', icon: 'dashboard' },
    { to: '/app/partner/scan', label: 'Escáner QR', icon: 'scan' },
    { to: '/app/partner/orders', label: 'Órdenes', icon: 'package' },
    { to: '/app/partner/branches', label: 'Sucursales', icon: 'pin' },
    { to: '/app/profile', label: 'Perfil', icon: 'user' },
  ];
  const adminBase = [
    { to: '/app', label: 'Resumen', icon: 'dashboard' },
    { to: '/app/admin/kyc', label: 'KYC', icon: 'shield', permission: 'kyc.review' },
    { to: '/app/admin/deposits', label: 'Depósitos', icon: 'bank', permission: 'deposit.review' },
    { to: '/app/admin/withdrawals', label: 'Retiros', icon: 'cash', permission: 'withdrawal.review' },
    { to: '/app/admin/orders', label: 'Órdenes', icon: 'package', permission: 'order.view_all' },
    { to: '/app/admin/users', label: 'Usuarios', icon: 'users', permission: 'user.manage' },
    { to: '/app/admin/products', label: 'Productos', icon: 'store', permission: 'product.moderate' },
    { to: '/app/admin/sellers', label: 'Vendedores', icon: 'badge', permission: 'seller.manage' },
    { to: '/app/admin/appeals', label: 'Apelaciones', icon: 'alert', permission: 'appeal.resolve' },
    { to: '/app/admin/partners', label: 'Aliados', icon: 'pin', permission: 'partner.manage' },
    { to: '/app/admin/forum', label: 'Foro + IA', icon: 'forum', permission: 'forum.moderate' },
    { to: '/app/admin/audit', label: 'Auditoría', icon: 'audit', permission: 'audit.view' },
    { to: '/app/admin/settings', label: 'Configuración', icon: 'settings', masterOnly: true },
  ];

  const links = isAdmin
    ? adminBase.filter(
        (link) =>
          role === 'MASTER' ||
          !link.permission ||
          user.permissions?.includes(link.permission),
      )
    : role === 'PARTNER'
      ? partnerLinks
      : role === 'SELLER'
        ? sellerLinks
        : buyerLinks;

  async function handleLogout() {
    await logout();
    navigate('/');
  }

  return (
    <div className="app-shell">
      <aside className={`app-sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-head">
          <Logo light />
          <button className="icon-btn sidebar-close" onClick={() => setSidebarOpen(false)}>
            <X size={20} />
          </button>
        </div>
        <div className="sidebar-role">
          <span>{role === 'MASTER' ? 'Administrador Master' : role === 'SUBADMIN' ? 'Sub-administrador' : role === 'SELLER' ? 'Vendedor' : role === 'PARTNER' ? 'Aliado comercial' : 'Cliente'}</span>
          <strong>{user.fullName}</strong>
        </div>
        <nav className="sidebar-nav">
          {links.map((link) => (
            <NavLink
              key={link.to}
              to={link.to}
              end={link.to === '/app'}
              className={({ isActive }) => (isActive ? 'active' : '')}
            >
              <SidebarIcon name={link.icon} />
              {link.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-foot">
          <Link to="/marketplace" className="sidebar-market">
            <ShoppingBag size={17} /> Ir al marketplace
          </Link>
          <button type="button" className="sidebar-logout" onClick={handleLogout}>
            <LogOut size={17} /> Cerrar sesión
          </button>
        </div>
      </aside>
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}
      <div className="app-content">
        <header className="app-topbar">
          <button className="icon-btn mobile-only" onClick={() => setSidebarOpen(true)} aria-label="Menú">
            <Menu size={22} />
          </button>
          <div className="topbar-search">
            <Search size={16} />
            <Link to="/marketplace">Buscar en CUDMarket…</Link>
          </div>
          <div className="topbar-actions">
            {rate && (
              <span className="bcv-chip app-rate" title={`BCV ${rate.effectiveDate}`}>
                <span>BCV</span> Bs. {formatRate(rate.rate)}
              </span>
            )}
            <Link to="/app/notifications" className="icon-btn notification-btn" aria-label="Notificaciones">
              <Bell size={20} />
              {notifications > 0 && <span className="notif-dot">{notifications > 9 ? '9+' : notifications}</span>}
            </Link>
            <div className="user-menu-wrap">
              <button type="button" className="user-pill" onClick={() => setUserMenu((v) => !v)}>
                <span className="avatar">{initials(user.fullName)}</span>
                <span className="user-pill-text">
                  <strong>{user.fullName.split(' ')[0]}</strong>
                  <small>{role === 'MASTER' ? 'Master' : role === 'SUBADMIN' ? 'Sub-admin' : role === 'PARTNER' ? 'Aliado' : role === 'SELLER' ? 'Vendedor' : 'Cliente'}</small>
                </span>
                <ChevronDown size={14} />
              </button>
              {userMenu && (
                <div className="user-dropdown">
                  <Link to="/app/profile">
                    <UserIcon size={16} /> Mi perfil
                  </Link>
                  <Link to="/app/kyc">
                    <ShieldCheck size={16} /> Verificación KYC
                  </Link>
                  <button type="button" onClick={handleLogout}>
                    <LogOut size={16} /> Cerrar sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>
        <main className="app-main">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

function SidebarIcon({ name }: { name: string }) {
  const paths: Record<string, ReactNode> = {
    dashboard: <path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z" />,
    store: <><path d="M3 9l2-5h14l2 5" /><path d="M4 9v11h16V9" /><path d="M9 20v-6h6v6" /></>,
    package: <><path d="M21 8l-9-5-9 5v8l9 5 9-5z" /><path d="M3 8l9 5 9-5M12 13v8" /></>,
    wallet: <><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M16 12h3M3 9h18" /></>,
    alert: <><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>,
    shield: <><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="M9 12l2 2 4-4" /></>,
    user: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></>,
    pin: <><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0116 0z" /><circle cx="12" cy="10" r="3" /></>,
    scan: <><path d="M3 7V5a2 2 0 012-2h2M17 3h2a2 2 0 012 2v2M21 17v2a2 2 0 01-2 2h-2M7 21H5a2 2 0 01-2-2v-2" /><path d="M7 12h10" /></>,
    bank: <><path d="M3 21h18M3 10h18M5 10V21M9 10V21M15 10V21M19 10V21M12 3l9 5H3z" /></>,
    cash: <><rect x="2" y="6" width="20" height="12" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01M18 12h.01" /></>,
    users: <><circle cx="9" cy="8" r="4" /><path d="M2 21a7 7 0 0114 0M17 4a4 4 0 010 8M22 21a7 7 0 00-5-6.7" /></>,
    badge: <><circle cx="12" cy="9" r="6" /><path d="M8.5 14L7 22l5-3 5 3-1.5-8" /></>,
    forum: <><path d="M21 12a8 8 0 01-8 8H7l-4 3V12a8 8 0 018-8h2a8 8 0 018 8z" /><path d="M8 11h8M8 15h5" /></>,
    audit: <><path d="M9 3H5a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2V5a2 2 0 00-2-2h-4" /><rect x="9" y="1" width="6" height="4" rx="1" /><path d="M8 12h8M8 16h5" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 00.3 1.9l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.9-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.9.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.9 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.9l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.9.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.9-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.9V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z" /></>,
  };
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {paths[name] ?? paths.dashboard}
    </svg>
  );
}

export function ProtectedRoute({ children, roles }: { children: ReactNode; roles?: string[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <div className="full-loader">
        <span className="spinner" />
        Verificando sesión…
      </div>
    );
  }
  if (!user) {
    return <NavigateToLogin from={location.pathname} />;
  }
  if (roles && !roles.includes(user.role)) {
    return (
      <div className="full-loader">
        <h2>Acceso no autorizado</h2>
        <p>Tu rol no tiene acceso a esta sección.</p>
        <Button onClick={() => window.history.back()}>Volver</Button>
      </div>
    );
  }
  return <>{children}</>;
}

function NavigateToLogin({ from }: { from: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(`/login?next=${encodeURIComponent(from)}`, { replace: true });
  }, [navigate, from]);
  return <div className="full-loader">Redirigiendo…</div>;
}
