import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { getComplaints, getMeta } from '../api';
import { STATUSES, CATEGORIES, BUREAUS, REGIONS, WRITE_ROLES } from '../constants';
import { useAuth } from '../context/AuthContext';
import StatusBadge from '../components/StatusBadge';
import { PageHeader, Button, Card, CardBody, Select, EmptyState, Badge, SkeletonTable } from '../components/ui';
import { FilePlus, Search, X, FileText, Download } from 'lucide-react';

const EMPTY = {
  search: '', status: '', bureau: '', region: '', category: '',
  date_from: '', date_to: '', overdue: '', due_soon: '', unassigned: '',
};

export default function ComplaintsList() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ bureaus: BUREAUS, regions: REGIONS });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({
    ...EMPTY,
    search: searchParams.get('search') || '',
    status: searchParams.get('status') || '',
    overdue: searchParams.get('overdue') || '',
    due_soon: searchParams.get('due_soon') || '',
    unassigned: searchParams.get('unassigned') || '',
    bureau: searchParams.get('bureau') || '',
  });

  useEffect(() => {
    getMeta().then((r) => setMeta(r.data)).catch(() => {});
  }, []);

  const query = useMemo(() => {
    const q = {};
    Object.entries(filters).forEach(([k, v]) => { if (v) q[k] = v; });
    return q;
  }, [filters]);

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    getComplaints(query)
      .then((r) => setRows(r.data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load cases.'))
      .finally(() => setLoading(false));
  }, [query]);

  useEffect(() => { load(); }, [load]);

  const f = (key, val) => {
    setFilters((prev) => ({ ...prev, [key]: val }));
    const next = { ...Object.fromEntries(searchParams), [key]: val };
    Object.keys(next).forEach((k) => { if (!next[k]) delete next[k]; });
    setSearchParams(next, { replace: true });
  };

  const clear = () => { setFilters({ ...EMPTY }); setSearchParams({}, { replace: true }); };
  const activeCount = Object.entries(filters).filter(([k, v]) => v && k !== 'search').length;

  const exportCsv = () => {
    const header = ['Case ID', 'Institution', 'AICTE ID', 'Bureau', 'Status', 'Category', 'Officer', 'Received', 'Due', 'Overdue'];
    const lines = rows.map((r) => [
      r.case_id, r.institution_name, r.aicte_id, r.assigned_bureau, r.status, r.category,
      r.officer_name || 'Unassigned', r.date_of_receipt?.slice(0, 10), r.expected_disposal_date?.slice(0, 10),
      r.sla_breached ? 'Yes' : 'No',
    ].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'case-register.csv';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div>
      <PageHeader
        title="All Cases"
        subtitle={`${rows.length} case${rows.length === 1 ? '' : 's'} in your scope`}
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'All Cases' }]}
        actions={(
          <>
            <Button variant="secondary" onClick={exportCsv} disabled={rows.length === 0}>
              <Download size={15} /> Export CSV
            </Button>
            {WRITE_ROLES.includes(user?.role) && (
              <Button onClick={() => navigate('/complaints/new')}>
                <FilePlus size={15} /> Register New Case
              </Button>
            )}
          </>
        )}
      />

      <Card className="mb-4">
        <CardBody className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[240px] flex-1">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gov-muted" />
              <input
                aria-label="Search cases"
                placeholder="Search institution, AICTE ID, case ID or category"
                value={filters.search}
                onChange={(e) => f('search', e.target.value)}
                className="w-full rounded-btn border border-gov-line py-2 pl-8 pr-3 text-sm focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue"
              />
            </div>
            <Select aria-label="Status" value={filters.status} onChange={(e) => f('status', e.target.value)} className="w-auto">
              <option value="">All statuses</option>
              {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
            </Select>
            <Select aria-label="Bureau" value={filters.bureau} onChange={(e) => f('bureau', e.target.value)} className="w-auto">
              <option value="">All bureaus</option>
              {meta.bureaus.map((b) => <option key={b} value={b}>{b}</option>)}
            </Select>
            <Select aria-label="Region" value={filters.region} onChange={(e) => f('region', e.target.value)} className="w-auto">
              <option value="">All regions</option>
              {meta.regions.map((r) => <option key={r} value={r}>{r}</option>)}
            </Select>
            <Select aria-label="Category" value={filters.category} onChange={(e) => f('category', e.target.value)} className="w-auto">
              <option value="">All categories</option>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
            {activeCount > 0 && (
              <Button variant="ghost" onClick={clear}><X size={14} /> Clear ({activeCount})</Button>
            )}
          </div>

          <div className="flex flex-wrap items-end gap-2 border-t border-gov-line pt-3">
            <label className="text-xs text-gov-muted">
              Received from
              <input type="date" value={filters.date_from} onChange={(e) => f('date_from', e.target.value)}
                className="ml-2 rounded-btn border border-gov-line px-2 py-1 text-sm" />
            </label>
            <label className="text-xs text-gov-muted">
              to
              <input type="date" value={filters.date_to} onChange={(e) => f('date_to', e.target.value)}
                className="ml-2 rounded-btn border border-gov-line px-2 py-1 text-sm" />
            </label>
            <span className="mx-1 h-5 w-px bg-gov-line" />
            {[
              { key: 'overdue', label: 'Overdue only' },
              { key: 'due_soon', label: 'Due in 3 days' },
              { key: 'unassigned', label: 'Unassigned' },
            ].map((t) => (
              <button
                key={t.key}
                onClick={() => f(t.key, filters[t.key] ? '' : 'true')}
                className={`rounded-sm border px-2.5 py-1 text-xs font-medium ${
                  filters[t.key] ? 'border-gov-blue bg-gov-blue text-white' : 'border-gov-line bg-white text-gov-muted hover:border-gov-blue'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </CardBody>
      </Card>

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {loading ? (
        <SkeletonTable rows={6} />
      ) : rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No cases match these filters"
          message="Adjust the filters or clear them to see the full register."
          action={<Button variant="secondary" onClick={clear}>Clear filters</Button>}
        />
      ) : (
        <div className="overflow-x-auto border border-gov-line bg-white">
          <table className="gov-table">
            <thead>
              <tr>
                <th>Case ID</th>
                <th>Institution</th>
                <th>Bureau</th>
                <th>Status</th>
                <th>Officer</th>
                <th>Received</th>
                <th>Due</th>
                <th>Flags</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link to={`/complaints/${c.id}`} className="gov-link-plain font-medium">{c.case_id}</Link>
                    <span className="block text-[11px] text-gov-muted">{c.category}</span>
                  </td>
                  <td className="max-w-[260px]">
                    <span className="block truncate font-medium text-gov-ink">{c.institution_name}</span>
                    <span className="block text-[11px] text-gov-muted">{c.aicte_id} · {c.inst_region}</span>
                  </td>
                  <td className="whitespace-nowrap">{c.assigned_bureau}</td>
                  <td><StatusBadge status={c.status} /></td>
                  <td className="whitespace-nowrap text-xs">
                    {c.officer_name || <span className="font-medium text-gov-red">Unassigned</span>}
                  </td>
                  <td className="whitespace-nowrap text-xs text-gov-muted">
                    {c.date_of_receipt ? new Date(c.date_of_receipt).toLocaleDateString() : '—'}
                  </td>
                  <td className={`whitespace-nowrap text-xs ${c.sla_breached ? 'font-semibold text-gov-red' : 'text-gov-muted'}`}>
                    {c.expected_disposal_date ? new Date(c.expected_disposal_date).toLocaleDateString() : '—'}
                  </td>
                  <td>
                    <span className="flex flex-wrap gap-1">
                      {c.sla_breached && <Badge color="red">Overdue</Badge>}
                      {c.has_overlap && <Badge color="orange">Overlap</Badge>}
                      {c.transfer_count > 0 && <Badge color="purple">{c.transfer_count} transfer{c.transfer_count > 1 ? 's' : ''}</Badge>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
