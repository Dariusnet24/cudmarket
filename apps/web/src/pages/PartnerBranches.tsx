import { useEffect, useState } from 'react';
import { Building2, MapPin, Plus, Save, Truck, X } from 'lucide-react';
import { api } from '../lib/api';
import { useToast } from '../lib/toast';
import type { Branch, Carrier } from '../types';
import { Alert, Badge, Button, Card, Field, Input, Select, Spinner } from '../components/ui';

export default function PartnerBranchesPage() {
  const { toast } = useToast();
  const [branches, setBranches] = useState<Branch[]>([]);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({ phone: '', email: '', openingHours: '', acceptsPickup: true, acceptsDropoff: true });
  const [selectedCarrier, setSelectedCarrier] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const [branchResult, carrierResult] = await Promise.all([
      api.get<{ data: Branch[] }>('/api/v1/partner/branches'),
      api.get<{ data: Carrier[] }>('/api/v1/partner/carriers'),
    ]);
    setBranches(branchResult.data);
    setCarriers(carrierResult.data);
    if (carrierResult.data[0]) setSelectedCarrier(carrierResult.data[0].id);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  function startEdit(branch: Branch) {
    setEditing(branch.id);
    setForm({
      phone: branch.phone ?? '',
      email: branch.email ?? '',
      openingHours: branch.openingHours ?? '',
      acceptsPickup: branch.acceptsPickup,
      acceptsDropoff: branch.acceptsDropoff,
    });
  }

  async function save(branchId: string) {
    setBusy(true);
    try {
      await api.patch(`/api/v1/partner/branches/${branchId}`, form);
      toast('Sucursal actualizada');
      setEditing(null);
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo guardar', 'error');
    } finally {
      setBusy(false);
    }
  }

  async function addCarrier(branchId: string) {
    if (!selectedCarrier) return;
    try {
      await api.post(`/api/v1/partner/branches/${branchId}/carriers`, { carrierId: selectedCarrier });
      toast('Transportadora asociada');
      await load();
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo asociar', 'error');
    }
  }

  async function removeCarrier(branchId: string, carrierId: string) {
    await api.delete(`/api/v1/partner/branches/${branchId}/carriers/${carrierId}`);
    await load();
  }

  if (loading) return <div className="page-pad"><Spinner /></div>;

  return (
    <div>
      <div className="page-header">
        <div>
          <span className="eyebrow">Red logística</span>
          <h1>Mis sucursales</h1>
          <p>Configura horarios, modalidades y transportadoras por sucursal.</p>
        </div>
      </div>
      <Alert tone="info">
        Los horarios y teléfonos se muestran al comprador. Las transportadoras asociadas determinan las opciones de envío disponibles para cada sucursal.
      </Alert>
      <div className="branch-grid">
        {branches.map((branch) => (
          <Card key={branch.id} className="branch-card">
            <div className="branch-head">
              <span className="branch-icon"><Building2 size={20} /></span>
              <div>
                <h2>{branch.name}</h2>
                <small>Código {branch.code}</small>
              </div>
              <Badge tone={branch.isActive ? 'success' : 'neutral'}>{branch.isActive ? 'Activa' : 'Inactiva'}</Badge>
            </div>
            <p className="branch-address"><MapPin size={14} /> {branch.address}, {branch.city}, {branch.state}</p>
            <div className="branch-flags">
              <Badge tone={branch.acceptsPickup ? 'success' : 'neutral'}>Retiro {branch.acceptsPickup ? 'sí' : 'no'}</Badge>
              <Badge tone={branch.acceptsDropoff ? 'success' : 'neutral'}>Despacho {branch.acceptsDropoff ? 'sí' : 'no'}</Badge>
            </div>
            {editing === branch.id ? (
              <div className="branch-form">
                <div className="field-grid">
                  <Field label="Teléfono"><Input value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} /></Field>
                  <Field label="Email"><Input type="email" value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} /></Field>
                </div>
                <Field label="Horario"><Input value={form.openingHours} onChange={(event) => setForm({ ...form, openingHours: event.target.value })} placeholder="Lun-Vie 8:00-17:00" /></Field>
                <label className="toggle-row"><input type="checkbox" checked={form.acceptsPickup} onChange={(event) => setForm({ ...form, acceptsPickup: event.target.checked })} /><span>Acepta retiros</span></label>
                <label className="toggle-row"><input type="checkbox" checked={form.acceptsDropoff} onChange={(event) => setForm({ ...form, acceptsDropoff: event.target.checked })} /><span>Acepta despachos</span></label>
                <div className="button-row">
                  <Button loading={busy} onClick={() => save(branch.id)}><Save size={15} /> Guardar</Button>
                  <Button variant="secondary" onClick={() => setEditing(null)}>Cancelar</Button>
                </div>
              </div>
            ) : (
              <>
                <div className="branch-info">
                  <div><span>Teléfono</span><strong>{branch.phone || '—'}</strong></div>
                  <div><span>Horario</span><strong>{branch.openingHours || '—'}</strong></div>
                </div>
                <Button variant="secondary" size="sm" onClick={() => startEdit(branch)}>Editar operación</Button>
              </>
            )}
            <div className="branch-carriers">
              <h3><Truck size={15} /> Transportadoras</h3>
              <div className="carrier-chips">
                {(branch.carriers ?? []).filter((link) => link.isActive).map((link) => (
                  <span key={link.carrier.id} className="carrier-chip">
                    {link.carrier.name}
                    <button type="button" onClick={() => removeCarrier(branch.id, link.carrier.id)}><X size={12} /></button>
                  </span>
                ))}
                {(branch.carriers ?? []).filter((link) => link.isActive).length === 0 && <small>Sin transportadoras asociadas.</small>}
              </div>
              <div className="carrier-add">
                <Select value={selectedCarrier} onChange={(event) => setSelectedCarrier(event.target.value)}>
                  {carriers.map((carrier) => <option key={carrier.id} value={carrier.id}>{carrier.name}</option>)}
                </Select>
                <Button variant="secondary" size="sm" onClick={() => addCarrier(branch.id)}><Plus size={14} /> Asociar</Button>
              </div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
