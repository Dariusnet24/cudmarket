import { Link } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  Fingerprint,
  LockKeyhole,
  QrCode,
  ScanLine,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { Card } from '../components/ui';

export function HowItWorksPage() {
  return (
    <div className="info-page">
      <section className="info-hero">
        <div className="container">
          <span className="eyebrow light">Cómo funciona</span>
          <h1>El viaje de una compra protegida</h1>
          <p>
            CUDMarket conecta comprador, vendedor y aliado comercial. La custodia y los códigos QR
            cierran el círculo de confianza.
          </p>
        </div>
      </section>
      <div className="container page-pad">
        <div className="flow-timeline">
          {[
            {
              n: '01',
              icon: <Wallet size={22} />,
              title: 'El comprador paga en custodia',
              text: 'Al confirmar la compra, el monto total se descuenta del saldo disponible y se retiene en la wallet escrow. El vendedor recibe la orden pero no el dinero.',
              detail: 'Estados: ESCROW_HELD → AWAITING_DROPOFF',
            },
            {
              n: '02',
              icon: <FileCheck2 size={22} />,
              title: 'El vendedor prepara y despacha',
              text: 'Elige una sucursal aliada, genera su QR de despacho (AES-256 + HMAC) y lleva el producto. El QR contiene los datos de envío cifrados.',
              detail: 'El QR del vendedor solo se revela al aliado autorizado',
            },
            {
              n: '03',
              icon: <ScanLine size={22} />,
              title: 'El aliado inspecciona el producto',
              text: 'Escanea el QR, valida la orden y certifica si el producto coincide con las imágenes, si presenta daños y si es nuevo o usado.',
              detail: 'Estados: IN_INSPECTION → IN_TRANSIT / READY_FOR_PICKUP',
            },
            {
              n: '04',
              icon: <QrCode size={22} />,
              title: 'El comprador retira con su QR',
              text: 'En la sucursal, el aliado escanea el QR único del comprador, confirma la titularidad y marca la orden como finalizada.',
              detail: 'La entrega exige el QR emitido al comprador titular',
            },
            {
              n: '05',
              icon: <ShieldCheck size={22} />,
              title: 'Liberación automática de fondos',
              text: 'El sistema libera el escrow: abona la ganancia neta a la wallet del vendedor y registra la comisión de la plataforma en el ledger.',
              detail: 'Estados: COMPLETED · Escrow RELEASED',
            },
          ].map((step) => (
            <div className="flow-step" key={step.n}>
              <div className="flow-marker"><span>{step.n}</span>{step.icon}</div>
              <Card className="flow-card">
                <h2>{step.title}</h2>
                <p>{step.text}</p>
                <small>{step.detail}</small>
              </Card>
            </div>
          ))}
        </div>

        <div className="info-two-col">
          <Card>
            <h2>Reglas de dinero claras</h2>
            <ul className="check-list">
              <li><CheckCircle2 /> Los depósitos se hacen solo a las cuentas oficiales de CUDMarket.</li>
              <li><CheckCircle2 /> El fee de depósito es escalonado entre 0.15% y 0.30%.</li>
              <li><CheckCircle2 /> Solo se puede retirar saldo de ventas completadas o créditos verificados.</li>
              <li><CheckCircle2 /> Cada movimiento queda en un ledger inmutable y auditable.</li>
              <li><CheckCircle2 /> Los retiros se procesan manualmente con revisión administrativa.</li>
            </ul>
          </Card>
          <Card>
            <h2>Niveles de vendedor</h2>
            <p>La reputación se construye con ventas completadas, volumen y calificaciones.</p>
            <div className="level-table">
              {[
                ['Bronce', '0', '8.0%'],
                ['Plata', '$1,000', '6.5%'],
                ['Oro', '$5,000', '5.0%'],
                ['Platino', '$20,000', '3.5%'],
                ['Diamante', '$75,000', '2.5%'],
              ].map(([name, volume, fee]) => (
                <div key={name}><strong>{name}</strong><span>desde {volume}</span><span>{fee} comisión</span></div>
              ))}
            </div>
          </Card>
        </div>

        <div className="cta-band">
          <div><h2>¿Listo para operar con protección?</h2><p>Crea tu cuenta y completa el KYC en minutos.</p></div>
          <Link to="/register" className="btn btn-gold">Crear cuenta <ArrowRight size={16} /></Link>
        </div>
      </div>
    </div>
  );
}

export function SecurityPage() {
  return (
    <div className="info-page">
      <section className="info-hero">
        <div className="container">
          <span className="eyebrow light">Seguridad</span>
          <h1>Confianza construida en cada capa</h1>
          <p>
            Desde la identidad hasta el último centavo, cada operación de CUDMarket está protegida,
            cifrada y registrada.
          </p>
        </div>
      </section>
      <div className="container page-pad">
        <div className="security-grid">
          {[
            { icon: <LockKeyhole />, title: 'Cifrado AES-256-GCM', text: 'Datos sensibles y QR protegidos con cifrado autenticado. Las claves viven fuera de la base de datos.' },
            { icon: <Fingerprint />, title: 'KYC con documentos', text: 'Cédula, RIF, selfie y validación administrativa. Los números se guardan cifrados y enmascarados.' },
            { icon: <QrCode />, title: 'QR firmados y de un solo uso', text: 'HMAC-SHA256 + AES-256, expiración, jti en base de datos y validación de titularidad.' },
            { icon: <ShieldCheck />, title: 'Ledger inmutable', text: 'Cada crédito o débito financiero genera un asiento con saldo resultante e idempotencia.' },
            { icon: <FileCheck2 />, title: 'Auditoría total', text: 'Acciones administrativas, financieras y de moderación registradas con actor, IP y request ID.' },
            { icon: <ScanLine />, title: 'Doble verificación en sucursal', text: 'El aliado valida el QR del vendedor y el del comprador. Sin ambos, no hay liberación de fondos.' },
          ].map((item) => (
            <Card key={item.title} className="security-card">
              <span className="security-icon">{item.icon}</span>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </Card>
          ))}
        </div>
        <div className="info-two-col">
          <Card>
            <h2>Protección técnica</h2>
            <ul className="check-list">
              <li><CheckCircle2 /> Hashing de contraseñas con Argon2id.</li>
              <li><CheckCircle2 /> Sesiones con refresh tokens rotativos y detección de reutilización.</li>
              <li><CheckCircle2 /> Rate limiting distribuido y cabeceras Helmet/CORS/CORP dinámicas.</li>
              <li><CheckCircle2 /> Validación estricta de esquemas y consultas parametrizadas.</li>
              <li><CheckCircle2 /> Carga de archivos con validación de firma y acceso autorizado.</li>
            </ul>
          </Card>
          <Card>
            <h2>Protección operativa</h2>
            <ul className="check-list">
              <li><CheckCircle2 /> Deposits y withdrawals con revisión humana.</li>
              <li><CheckCircle2 /> Retiros solo desde ganancias o créditos verificados.</li>
              <li><CheckCircle2 /> Apelaciones con evidencia y resolución auditada.</li>
              <li><CheckCircle2 /> Roles granulares y permisos de sub-administrador.</li>
              <li><CheckCircle2 /> Videos obligatorios para vendedores persona natural.</li>
            </ul>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function TermsPage() {
  return <LegalPage title="Términos y condiciones" updated="3 de diciembre de 2026" sections={[
    ['1. Naturaleza del servicio', 'CUDMarket es una plataforma tecnológica que facilita la compraventa de artículos nuevos y usados y actúa como intermediaria en la custodia de fondos. CUDMarket no es el vendedor del producto ni transporta directamente la mercancía.'],
    ['2. Cuenta y KYC', 'Para operar con custodia el usuario debe completar la verificación de identidad (KYC). Los datos deben ser veraces. CUDMarket puede suspender cuentas con información falsa o actividad sospechosa.'],
    ['3. Custodia de fondos', 'El pago se retiene en una wallet escrow. Los fondos se liberan al vendedor cuando el comprador retira el producto con su QR y el aliado comercial confirma la entrega, o cuando una resolución administrativa lo disponga.'],
    ['4. Depósitos y retiros', 'Los depósitos se realizan únicamente a las cuentas oficiales publicadas en la plataforma. Los retiros solo proceden de ganancias de ventas completadas o créditos verificados. Los retiros están sujetos a revisión manual y a los montos mínimos vigentes.'],
    ['5. Fees y comisiones', 'CUDMarket cobra un fee de depósito escalonado entre 0.15% y 0.30% y una comisión por venta según el nivel de reputación del vendedor. Las tarifas vigentes se muestran en el panel y pueden actualizarse con aviso.'],
    ['6. Producto y verificación', 'El vendedor es responsable de la veracidad del anuncio. Los vendedores persona natural deben cargar un video mostrando el producto, la fecha de publicación y el nombre CUDMarket. El aliado comercial verifica el estado en sucursal.'],
    ['7. Apelaciones', 'Los usuarios pueden abrir apelaciones por pedidos o reputación con evidencia. Las resoluciones administrativas son vinculantes dentro de la plataforma.'],
    ['8. Uso prohibido', 'Se prohíbe el lavado de activos, fraude, suplantación, productos ilícitos, manipulación de QR, uso de cuentas de terceros y cualquier conducta que afecte la seguridad de la plataforma.'],
    ['9. Limitación de responsabilidad', 'CUDMarket no responde por retrasos del transportista, fuerza mayor o información falsa suministrada por usuarios, sin perjuicio de los mecanismos de apelación y reembolso.'],
    ['10. Ley aplicable', 'Estos términos se rigen por las leyes de la República Bolivariana de Venezuela.'],
  ]} />;
}

export function PrivacyPage() {
  return <LegalPage title="Política de privacidad" updated="3 de diciembre de 2026" sections={[
    ['1. Datos que recopilamos', 'Datos de identificación (nombre, cédula/RIF, fecha de nacimiento), contacto, datos bancarios, documentación KYC, información de órdenes, imágenes/videos de productos y registros de uso.'],
    ['2. Finalidades', 'Verificar identidad, procesar compras y custodia, prevenir fraude, cumplir obligaciones legales, brindar soporte y mejorar la plataforma.'],
    ['3. Cifrado', 'Los números de documento, cuentas bancarias y datos de envío incluidos en los QR se almacenan cifrados con AES-256-GCM. Las contraseñas se protegen con Argon2id.'],
    ['4. Compartición', 'Compartimos la información estrictamente necesaria con aliados comerciales para la entrega, con transportadoras y con autoridades cuando exista obligación legal.'],
    ['5. Conservación', 'Conservamos registros financieros y de auditoría durante los plazos legales aplicables. Los documentos KYC se conservan mientras la cuenta esté activa y por el período legal exigido.'],
    ['6. Derechos', 'Puedes solicitar acceso, rectificación, actualización o eliminación de tus datos escribiendo a soporte@cudmarket.com. Algunas retenciones son obligatorias por ley.'],
    ['7. Cookies', 'Usamos cookies estrictamente necesarias para la sesión y protección CSRF. No usamos cookies publicitarias de terceros.'],
    ['8. Seguridad', 'Aplicamos controles de acceso por roles, auditoría, rate limiting, cifrado en tránsito y en reposo, y revisiones administrativas de operaciones sensibles.'],
    ['9. Contacto', 'Para consultas de privacidad: soporte@cudmarket.com.'],
  ]} />;
}

function LegalPage({
  title,
  updated,
  sections,
}: {
  title: string;
  updated: string;
  sections: Array<[string, string]>;
}) {
  return (
    <div className="container page-pad legal-page">
      <span className="eyebrow">Legal</span>
      <h1>{title}</h1>
      <p className="legal-updated">Última actualización: {updated}</p>
      {sections.map(([heading, body]) => (
        <section key={heading}>
          <h2>{heading}</h2>
          <p>{body}</p>
        </section>
      ))}
    </div>
  );
}

export function NotFoundPage() {
  return (
    <div className="container page-pad">
      <div className="empty-state not-found">
        <span className="not-found-code">404</span>
        <h2>Esta página no existe</h2>
        <p>Puede que el enlace haya cambiado o que el producto ya no esté disponible.</p>
        <div className="button-row">
          <Link to="/" className="btn btn-primary">Ir al inicio</Link>
          <Link to="/marketplace" className="btn btn-secondary">Explorar marketplace</Link>
        </div>
      </div>
    </div>
  );
}
