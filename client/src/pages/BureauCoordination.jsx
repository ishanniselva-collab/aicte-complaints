import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getInstitutionOverlaps, recordCoordination, assignCoordinatingOfficer, getOfficers } from '../api';
import { useAuth } from '../context/AuthContext';
import { COORDINATION_ROLES, COORDINATION_STATUSES } from '../constants';
import StatusBadge from '../components/StatusBadge';
import {
  PageHeader, Card, CardBody, CardHeader, Button, Badge, Select, Textarea, EmptyState, SkeletonCard,
} from '../components/ui';
import toast from 'react-hot-toast';
import { AlertTriangle, Building2, CheckCircle2, MessagesSquare, Search } from 'lucide-react';

export default function BureauCoordination() {
  const { user } = useAuth();
  const [data, setData] = useState({ institutions: [], can_coordinate: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('open');
  const [openId, setOpenId] = useState(null);
  const [note, setNote] = useState('');
  const [lead, setLead] = useState('');
  const [coordinator, setCoordinator] = useState('');
  const [coordStatus, setCoordStatus] = useState('open');
  const [officers, setOfficers] = useState([]);
  const [saving, setSaving] = useState(false);

  const canCoordinate = data.can_coordinate || COORDINATION_ROLES.includes(user?.role);

  const load = () => {
    setLoading(true);
    getInstitutionOverlaps()
      .then((r) => { setData(r.data); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load the overlap register.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    getOfficers()
      .then((r) => setOfficers((r.data || []).filter((o) => COORDINATION_ROLES.includes(o.role))))
      .catch(() => setOfficers([]));
  }, []);

  const saveCoordinator = async (inst) => {
    setSaving(true);
    try {
      await assignCoordinatingOfficer(inst.id, {
        coordinator_id: coordinator || null,
        status: coordStatus,
        note: note || undefined,
      });
      toast.success('Coordination updated');
      setNote('');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the coordination');
    } finally {
      setSaving(false);
    }
  };

  const save = async (instId, payload) => {
    setSaving(true);
    try {
      await recordCoordination(instId, payload);
      toast.success('Coordination updated');
      setNote('');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  const rows = (data.institutions || [])
    .filter((i) => (filter === 'all' ? true : filter === 'open' ? i.coordination_status !== 'coordinated' : i.coordination_status === 'coordinated'))
    .filter((i) => !search || i.name.toLowerCase().includes(search.toLowerCase()) || i.aicte_id.toLowerCase().includes(search.toLowerCase()));

  const openCount = (data.institutions || []).filter((i) => i.coordination_status !== 'coordinated').length;
  const doneCount = (data.institutions || []).length - openCount;

  return (
    <div>
      <PageHeader
        title="Bureau Coordination"
        subtitle="Institutions where RB and PGRC both hold active cases"
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Bureau Coordination' }]}
      />

      <div className="mb-4 border-l-4 border-l-gov-saffron bg-[#fdf8ef] px-4 py-3 text-sm">
        <p className="flex items-center gap-2 font-semibold text-[#7a4400]">
          <AlertTriangle size={15} /> Institution-level overlap register
        </p>
        <p className="mt-1 text-xs text-[#8a6224]">
          This register lists institutions where RB and PGRC both hold active cases. RB and PGRC officers,
          administrators and senior management see the whole register; a bureau officer sees only institutions
          their own bureau already handles, and a regional officer only their region. Case details are always
          limited to the bureaus you are authorised to view.
        </p>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[
          { key: 'open', label: `Open (${openCount})` },
          { key: 'coordinated', label: `Coordinated (${doneCount})` },
          { key: 'all', label: `All (${(data.institutions || []).length})` },
        ].map((t) => (
          <button key={t.key} onClick={() => setFilter(t.key)}
            className={`rounded-sm border px-2.5 py-1 text-xs font-medium ${
              filter === t.key ? 'border-gov-blue bg-gov-blue text-white' : 'border-gov-line bg-white text-gov-muted hover:border-gov-blue'
            }`}>
            {t.label}
          </button>
        ))}
        <div className="relative ml-auto w-full max-w-xs">
          <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gov-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder="Search institution or AICTE ID" aria-label="Search institutions"
            className="w-full rounded-btn border border-gov-line py-1.5 pl-8 pr-3 text-sm focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue" />
        </div>
      </div>

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {loading ? (
        <div className="space-y-3"><SkeletonCard /><SkeletonCard /></div>
      ) : rows.length === 0 ? (
        <EmptyState
          icon={CheckCircle2}
          title={filter === 'open' ? 'No open RB and PGRC overlaps' : 'No institutions in this view'}
          message={filter === 'open' ? 'Every institution with RB and PGRC cases has been coordinated.' : undefined}
        />
      ) : (
        <div className="space-y-3">
          {rows.map((inst) => {
            const expanded = openId === inst.id;
            return (
              <Card key={inst.id}>
                <CardBody>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Link to={`/institutions/${inst.id}`} className="text-sm font-semibold text-gov-navy hover:underline">
                          {inst.name}
                        </Link>
                        <span className="text-[11px] text-gov-muted">{inst.aicte_id}</span>
                        {inst.coordination_status === 'coordinated'
                          ? <Badge color="green">Coordinated</Badge>
                          : inst.coordination_status === 'in_progress'
                            ? <Badge color="blue">In progress</Badge>
                            : inst.coordination_status === 'assigned'
                              ? <Badge color="purple">Coordinator assigned</Badge>
                              : <Badge color="amber">Needs coordination</Badge>}
                        {inst.lead_bureau && <Badge color="blue">Lead: {inst.lead_bureau}</Badge>}
                        {inst.coordinating_officer_name && <Badge color="gray">Coordinator: {inst.coordinating_officer_name}</Badge>}
                        {inst.overdue > 0 && <Badge color="red">{inst.overdue} overdue</Badge>}
                      </div>
                      <p className="mt-1 text-xs text-gov-muted">
                        RB cases: {inst.rb_active} · PGRC cases: {inst.pgrc_active} · {inst.region || 'region not recorded'}
                        {inst.hidden_case_count > 0 && ` · ${inst.hidden_case_count} case(s) outside your scope`}
                      </p>
                      {inst.latest_note && (
                        <p className="mt-1 text-xs text-gov-ink">
                          <span className="text-gov-muted">Latest: </span>{inst.latest_note.note}
                          <span className="text-gov-muted"> — {inst.latest_note.created_by_name}, {new Date(inst.latest_note.created_at).toLocaleDateString()}</span>
                        </p>
                      )}
                    </div>
                    <Button variant="secondary" size="sm" onClick={() => {
                      setOpenId(expanded ? null : inst.id);
                      setLead(inst.lead_bureau || '');
                      setCoordinator(inst.coordinating_officer ? String(inst.coordinating_officer) : '');
                      setCoordStatus(inst.coordination_status || 'open');
                    }}>
                      {expanded ? 'Hide details' : 'Review cases'}
                    </Button>
                  </div>

                  {expanded && (
                    <div className="mt-3 space-y-3 border-t border-gov-line pt-3">
                      {inst.cases.length === 0 ? (
                        <p className="text-sm text-gov-muted">
                          No case details available in your scope. Counts above show the overlap.
                        </p>
                      ) : (
                        <div className="overflow-x-auto border border-gov-line">
                          <table className="gov-table">
                            <thead>
                              <tr><th>Case ID</th><th>Bureau</th><th>Status</th><th>Category</th><th>Officer</th><th>Due</th><th>Coordinated</th></tr>
                            </thead>
                            <tbody>
                              {inst.cases.map((c) => (
                                <tr key={c.id}>
                                  <td><Link to={`/complaints/${c.id}`} className="gov-link-plain font-medium">{c.case_id}</Link></td>
                                  <td>{c.assigned_bureau}</td>
                                  <td><StatusBadge status={c.status} /></td>
                                  <td>{c.category}</td>
                                  <td>{c.officer_name || 'Unassigned'}</td>
                                  <td className={`whitespace-nowrap text-xs ${c.sla_breached ? 'font-semibold text-gov-red' : 'text-gov-muted'}`}>
                                    {c.expected_disposal_date ? new Date(c.expected_disposal_date).toLocaleDateString() : '—'}
                                  </td>
                                  <td className="text-xs">{c.is_coordinated ? 'Yes' : 'No'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {canCoordinate ? (
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div className="space-y-2">
                            <Select label="Coordinating officer" value={coordinator}
                              onChange={(e) => setCoordinator(e.target.value)}>
                              <option value="">Not assigned</option>
                              {officers.map((o) => (
                                <option key={o.id} value={o.id}>{o.name} ({o.role.replace(/_/g, ' ')})</option>
                              ))}
                            </Select>
                            <Select label="Coordination status" value={coordStatus}
                              onChange={(e) => setCoordStatus(e.target.value)}>
                              {COORDINATION_STATUSES.map((s2) => (
                                <option key={s2.value} value={s2.value}>{s2.label}</option>
                              ))}
                            </Select>
                            <Button size="sm" disabled={saving} onClick={() => saveCoordinator(inst)}>
                              Save coordination
                            </Button>
                            <p className="text-[11px] text-gov-muted">
                              One officer owns the coordination across both bureaus. Every change is kept in the
                              assignment history with who made it and when.
                            </p>
                          </div>
                          <div className="space-y-2">
                            <Select label="Lead bureau" value={lead} onChange={(e) => setLead(e.target.value)}>
                              <option value="">No lead assigned</option>
                              <option value="RB">RB</option>
                              <option value="PGRC">PGRC</option>
                            </Select>
                            <Button size="sm" variant="secondary" disabled={saving || !lead || lead === inst.lead_bureau}
                              onClick={() => save(inst.id, { lead_bureau: lead, note: note || undefined })}>
                              Set lead bureau
                            </Button>
                          </div>
                          <div className="space-y-2">
                            <Textarea label="Coordination remark" rows={2} value={note} onChange={(e) => setNote(e.target.value)}
                              placeholder="Decision, joint action, or reason to keep the cases separate" />
                            <div className="flex flex-wrap gap-2">
                              <Button size="sm" disabled={saving || !note.trim()}
                                onClick={() => save(inst.id, { note, note_type: 'decision' })}>
                                <MessagesSquare size={14} /> Record remark
                              </Button>
                              {inst.coordination_status === 'coordinated' ? (
                                <Button size="sm" variant="ghost" disabled={saving}
                                  onClick={() => save(inst.id, { mark_coordinated: false, note: note || 'Coordination re-opened' })}>
                                  Re-open
                                </Button>
                              ) : (
                                <Button size="sm" variant="secondary" disabled={saving}
                                  onClick={() => save(inst.id, { mark_coordinated: true, note: note || 'Overlap coordinated' })}>
                                  <CheckCircle2 size={14} /> Mark coordinated
                                </Button>
                              )}
                            </div>
                          </div>
                        </div>
                      ) : (
                        <p className="border-l-4 border-gov-line bg-gov-mist px-3 py-2 text-xs text-gov-muted">
                          Only administrators, RB officers and PGRC officers can record coordination decisions.
                        </p>
                      )}
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
