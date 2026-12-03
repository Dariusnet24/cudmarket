import { useEffect, useMemo, useState } from 'react';
import { MapPin, Plus, Store, Trash2, Truck } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Branch } from '../types';
import { Alert, Button, Card, EmptyState, Field, Input, Modal, Select, Spinner } from '../components/ui';

interface Agency {
  id: string;
  label?: string | null;
  isDefault: boolean;
  branch: Branch;
}

export default function AgenciesPage() {
  const { toast } = useToast();
  const [agencies, setAgencies] = useState<Agency[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [loading, setLoading] = useState(true);
  const [modal, setModal] = useState(false);
  const [branchId, setBranchId] = useState('');
  const [label, setLabel] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const [agencyResult, branchResult] = await Promise.all([
      api.get<{ data: Agency[] }>('/api/v1/users/agencies'),
      api.get<{ data: Branch[] }>('/api/v1/catalog/branches'),
    ]);
    setAgencies(agencyResult.data);
    setBranches(branchResult.data);
    if (branchResult.data[0]) setBranchId(branchResult.data[0].id);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  const available = useMemo(
    () =>
      branches.filter(
        (branch) =>
          !agencies.some((agency) => agency.branch.id === branch.id) &&
          (!search ||
            `${branch.name} ${branch.city} ${branch.state} ${branch.address}`
              .toLowerCase()
              .includes(search.toLowerCase())),
      ),
    [branches, agencies, search],
  );

  async function add(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.post('/api/v1/users/agencies', { branchId, label: label || undefined });
      toast('Agencia agregada a tu perfil');
      setModal(false);
      setLabel('');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo agregar la agencia', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function remove(branchIdToRemove: string) {
    try {
      await api.delete(`/api/v1/users/agencies/${branchIdToRemove}`);
      toast('Agencia eliminada');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo eliminar', 'error');
    }
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Logística personal</span>
          <h1>Mis agencias</h1>
          <p>Selecciona las sucursales aliadas donde enviarás o recibirás tus pedidos.</p>
        </div>
        <Button onClick={() => setModal(true)}><Plus size={17} /> Agregar agencia</Button>
      </div>
      <Alert tone="info">
        Al comprar, seleccionas una de estas agencias para recibir o retirar el producto. El aliado escaneará tu QR en la sucursal.
      </Alert>

      {agencies.length === 0 ? (
        <EmptyState
          icon={<Store size={32} />}
          title="Aún no tienes agencias guardadas"
          description="Agrega una sucursal aliada para agilizar tus compras y retiros."
          action={<Button onClick={() => setModal(true)}>Agregar agencia</Button>}
        />
      ) : (
        <div className="agency-grid">
          {agencies.map((agency) => (
            <Card key={agency.id} className="agency-card">
              <div className="agency-head">
                <span className="agency-icon"><MapPin size={20} /></span>
                <div>
                  <h3>{agency.label || agency.branch.name}</h3>
                  <small>{agency.branch.partner?.businessName}</small>
                </div>
                {agency.isDefault && <span className="badge badge-gold">Principal</span>}
              </div>
              <p>{agency.branch.name}</p>
              <p className="muted">{agency.branch.address}, {agency.branch.city}, {agency.branch.state}</p>
              <div className="agency-meta">
                <span>Código {agency.branch.code}</span>
                {agency.branch.phone && <span>{agency.branch.phone}</span>}
              </div>
              <div className="agency-carriers">
                <Truck size={14} /> {agency.branch.carriers?.map((item) => item.carrier.name).join(', ') || 'Retiro en sucursal'}
              </div>
              <Button variant="secondary" size="sm" onClick={() => remove(agency.branch.id)}>
                <Trash2 size={14} /> Quitar
              </Button>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modal} onClose={() => setModal(false)} title="Agregar agencia aliada" size="md">
        <form onSubmit={add} className="form-stack">
          <Field label="Buscar sucursal">
            <Input placeholder="Ciudad, nombre o dirección" value={search} onChange={(event) => setSearch(event.target.value)} />
          </Field>
          <Field label="Sucursal" required>
            <Select value={branchId} onChange={(event) => setBranchId(event.target.value)} required>
              {available.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name} · {branch.city} ({branch.code})
                </option>
              ))}
              {available.length === 0 && <option value="">No hay sucursales disponibles</option>}
            </Select>
          </Field>
          <Field label="Etiqueta personal" hint="Ej. Agencia cerca del trabajo">
            <Input value={label} maxLength={80} onChange={(event) => setLabel(event.target.value)} />
          </Field>
          <Button type="submit" loading={busy} disabled={!branchId}>Guardar agencia</Button>
        </form>
      </Modal>
    </div>
  );
}
