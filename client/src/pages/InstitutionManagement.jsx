import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { getInstitutions, createInstitution, updateInstitution } from '../api';
import { REGIONS } from '../constants';
import { PageHeader, Card, Button, Modal, Input, Select, Textarea, DataTable, Badge } from '../components/ui';
import { SkeletonTable } from '../components/ui/LoadingSkeleton';
import toast from 'react-hot-toast';
import { Plus, Pencil, Search, Building2 } from 'lucide-react';

const TYPES = ['Engineering', 'Management', 'Architecture', 'Pharmacy', 'Hotel Management', 'Applied Arts', 'MCA', 'MBA', 'Polytechnic', 'Other'];
const emptyForm = { aicte_id: '', name: '', address: '', region: '', state: '', type: '' };

export default function InstitutionManagement() {
  const [institutions, setInstitutions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = async (q = '') => {
    setLoading(true);
    try {
      const res = await getInstitutions(q ? { search: q } : {});
      setInstitutions(res.data);
    } catch {
      toast.error('Failed to load institutions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const t = setTimeout(() => load(search), 300);
    return () => clearTimeout(t);
  }, [search]);

  const openAdd = () => {
    setForm(emptyForm);
    setEditingId(null);
    setShowForm(true);
  };

  const openEdit = (inst) => {
    setForm({
      aicte_id: inst.aicte_id, name: inst.name, address: inst.address || '',
      region: inst.region || '', state: inst.state || '', type: inst.type || '',
    });
    setEditingId(inst.id);
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (editingId) {
        const { aicte_id, ...data } = form;
        await updateInstitution(editingId, data);
        toast.success('Institution updated');
      } else {
        await createInstitution(form);
        toast.success('Institution added');
      }
      setShowForm(false);
      setEditingId(null);
      load(search);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Operation failed');
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      key: 'aicte_id', label: 'AICTE ID',
      render: (r) => <span className="font-mono text-xs text-slate-500">{r.aicte_id}</span>,
    },
    {
      key: 'name', label: 'Institution',
      render: (r) => (
        <Link to={`/institutions/${r.id}`} className="font-medium text-gov-blue hover:text-gov-navy hover:underline">
          {r.name}
        </Link>
      ),
    },
    { key: 'region', label: 'Region', render: (r) => r.region || '—' },
    { key: 'state', label: 'State', render: (r) => r.state || '—' },
    {
      key: 'type', label: 'Type',
      render: (r) => r.type ? <Badge color="blue">{r.type}</Badge> : '—',
    },
    {
      key: 'actions', label: '', sortable: false,
      render: (r) => (
        <button
          onClick={(e) => { e.stopPropagation(); openEdit(r); }}
          className="p-1.5 rounded-md text-slate-400 hover:text-gov-blue hover:bg-gov-sky transition-colors"
          aria-label="Edit institution"
        >
          <Pencil size={14} />
        </button>
      ),
    },
  ];

  return (
    <div className="max-w-6xl mx-auto animate-fade-in">
      <PageHeader
        title="Institution Management"
        subtitle={`${institutions.length} institution${institutions.length !== 1 ? 's' : ''}`}
        actions={
          <Button onClick={openAdd}>
            <Plus size={16} /> Add Institution
          </Button>
        }
      />

      <div className="relative mb-5">
        <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          placeholder="Search by institution name or AICTE ID..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="w-full pl-9 pr-3 py-2.5 border border-slate-300 rounded-btn text-sm focus:outline-none focus:ring-2 focus:ring-gov-blue/40 focus:border-gov-blue transition-colors"
        />
      </div>

      {loading ? (
        <SkeletonTable rows={8} cols={5} />
      ) : (
        <DataTable
          columns={columns}
          data={institutions}
          pageSize={15}
          emptyTitle="No institutions found"
          emptyMessage="Try adjusting your search"
        />
      )}

      <Modal
        open={showForm}
        onClose={() => { setShowForm(false); setEditingId(null); }}
        title={editingId ? 'Edit Institution' : 'Add New Institution'}
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="AICTE Permanent ID"
            required
            disabled={!!editingId}
            value={form.aicte_id}
            onChange={(e) => setForm({ ...form, aicte_id: e.target.value })}
            placeholder="e.g. 1-123456789"
            className={editingId ? 'opacity-60' : ''}
          />
          <Input
            label="Institution Name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Region"
              value={form.region}
              onChange={(e) => setForm({ ...form, region: e.target.value })}
            >
              <option value="">Select region</option>
              {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
            <Input
              label="State"
              value={form.state}
              onChange={(e) => setForm({ ...form, state: e.target.value })}
              placeholder="e.g. Tamil Nadu"
            />
          </div>
          <Select
            label="Institution Type"
            value={form.type}
            onChange={(e) => setForm({ ...form, type: e.target.value })}
          >
            <option value="">Select type</option>
            {TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
          </Select>
          <Textarea
            label="Address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            placeholder="Full address"
          />
          <div className="flex justify-end gap-3 pt-2">
            <Button variant="secondary" type="button" onClick={() => { setShowForm(false); setEditingId(null); }}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving...' : editingId ? 'Update' : 'Add Institution'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
