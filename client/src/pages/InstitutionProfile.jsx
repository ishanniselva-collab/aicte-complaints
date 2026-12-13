import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getInstitutionProfile, getDuplicateCandidates, reviewDuplicate } from '../api';
import toast from 'react-hot-toast';
import StatusBadge from '../components/StatusBadge';
import {
  PageHeader, Card, CardBody, CardHeader, StatCard, Badge, Button, EmptyState, SkeletonCard, SkeletonStatCards,
} from '../components/ui';
import { FileText, Clock, Loader, ArrowRightLeft, AlertTriangle, CheckCircle, ShieldAlert, Building2, MapPin } from 'lucide-react';

export default function InstitutionProfile() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [dupes, setDupes] = useState(null);
  const [reviewingId, setReviewingId] = useState(null);

  useEffect(() => {
    setLoading(true);
    getInstitutionProfile(id)
      .then((r) => { setData(r.data); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load this institution.'))
      .finally(() => setLoading(false));
  }, [id]);

  const loadDupes = () => {
    getDuplicateCandidates(id)
      .then((r) => setDupes(r.data))
      .catch(() => setDupes(null));
  };
  useEffect(() => { loadDupes(); }, [id]);

  const review = async (otherId, status) => {
    setReviewingId(otherId);
    try {
      await reviewDuplicate(id, { other_institution_id: otherId, status });
      toast.success(status === 'confirmed_same'
        ? 'Marked as the same institution. Cases are linked one by one, not merged.'
        : 'Marked as different institutions.');
      loadDupes();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save that review.');
    } finally {
      setReviewingId(null);
    }
  };

  if (loading) return <div className="space-y-4"><SkeletonCard /><SkeletonStatCards count={4} /></div>;
  if (error) return <Card><CardBody><p className="text-sm text-gov-red">{error}</p></CardBody></Card>;

  const { institution: inst, stats, complaints, per_bureau, active_overlaps, hidden_case_count } = data;

  const rows = filter === 'sla_breached'
    ? complaints.filter((c) => c.sla_breached)
    : filter ? complaints.filter((c) => c.status === filter) : complaints;

  const tiles = [
    { label: 'Total', value: stats.total, icon: FileText, tone: 'blue', filterKey: '' },
    { label: 'Pending', value: stats.pending, icon: Clock, tone: 'amber', filterKey: 'pending' },
    { label: 'Under process', value: stats.under_process, icon: Loader, tone: 'blue', filterKey: 'under_process' },
    { label: 'Transferred', value: stats.transferred, icon: ArrowRightLeft, tone: 'purple', filterKey: 'transferred' },
    { label: 'Escalated', value: stats.escalated, icon: AlertTriangle, tone: 'red', filterKey: 'escalated' },
    { label: 'Disposed', value: stats.disposed, icon: CheckCircle, tone: 'green', filterKey: 'disposed' },
    { label: 'Overdue', value: stats.sla_breached, icon: ShieldAlert, tone: 'red', filterKey: 'sla_breached' },
  ];

  const rb = per_bureau.find((b) => b.assigned_bureau === 'RB');
  const pgrc = per_bureau.find((b) => b.assigned_bureau === 'PGRC');

  return (
    <div>
      <PageHeader
        title={inst.name}
        subtitle={`${inst.aicte_id} · ${inst.region || 'region not recorded'}`}
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Institutions', to: '/institutions' }, { label: inst.name }]}
        actions={(
          <div className="flex flex-wrap gap-1.5">
            {active_overlaps > 0 && (
              <Link to="/coordination"><Badge color="orange">{active_overlaps} active overlap{active_overlaps > 1 ? 's' : ''}</Badge></Link>
            )}
            {inst.lead_bureau && <Badge color="blue">Lead bureau: {inst.lead_bureau}</Badge>}
            <Badge color={inst.coordination_status === 'coordinated' ? 'green' : 'amber'}>
              {inst.coordination_status === 'coordinated' ? 'Coordinated' : 'Coordination open'}
            </Badge>
          </div>
        )}
      />

      <div className="mb-4 grid gap-3 md:grid-cols-2">
        <Card>
          <CardHeader>Institution details</CardHeader>
          <CardBody className="grid grid-cols-2 gap-3 text-sm">
            <div><p className="text-[11px] uppercase tracking-wide text-gov-muted">AICTE permanent ID</p><p className="font-medium">{inst.aicte_id}</p></div>
            <div><p className="text-[11px] uppercase tracking-wide text-gov-muted">Type</p><p className="font-medium">{inst.type || '—'}</p></div>
            <div><p className="text-[11px] uppercase tracking-wide text-gov-muted">Region</p><p className="font-medium">{inst.region || '—'}</p></div>
            <div><p className="text-[11px] uppercase tracking-wide text-gov-muted">State</p><p className="font-medium">{inst.state || '—'}</p></div>
            {inst.address && (
              <div className="col-span-2"><p className="text-[11px] uppercase tracking-wide text-gov-muted">Address</p><p>{inst.address}</p></div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader>Bureau-wise cases</CardHeader>
          <CardBody>
            {per_bureau.length === 0 ? <p className="text-sm text-gov-muted">No cases recorded.</p> : (
              <ul className="space-y-1.5 text-sm">
                {per_bureau.map((b) => (
                  <li key={b.assigned_bureau} className="flex items-center justify-between border-b border-gov-line pb-1.5 last:border-0">
                    <span className="flex items-center gap-2">
                      <Building2 size={13} className="text-gov-blue" />
                      {b.assigned_bureau}
                      {b.assigned_bureau === 'RB' && <Badge color="blue">RB</Badge>}
                      {b.assigned_bureau === 'PGRC' && <Badge color="purple">PGRC</Badge>}
                    </span>
                    <span className="text-gov-muted">{b.active} active / {b.total} total</span>
                  </li>
                ))}
              </ul>
            )}
            {rb && pgrc && (
              <p className="mt-2 border-l-4 border-l-gov-saffron bg-[#fdf8ef] px-2 py-1.5 text-xs text-[#7a4400]">
                RB and PGRC both hold active cases for this institution.
                {' '}<Link to="/coordination" className="underline">Review coordination</Link>.
              </p>
            )}
          </CardBody>
        </Card>
      </div>

      {dupes && dupes.candidates && dupes.candidates.length > 0 && (
        <Card className="mb-4">
          <CardHeader action={<span className="text-xs text-gov-muted">Similar names are suggestions, not matches</span>}>
            Possible duplicate institutions
          </CardHeader>
          <CardBody>
            <ul className="space-y-2 text-sm">
              {dupes.candidates.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-gov-line pb-2 last:border-0">
                  <div>
                    <Link to={`/institutions/${c.id}`} className="font-medium text-gov-blue hover:underline">{c.name}</Link>
                    <p className="text-xs text-gov-muted">
                      {c.aicte_id} · {c.state || 'state not recorded'} · {Math.round((Number(c.similarity) || 0) * 100)}% name similarity
                      {c.same_state ? ' · same state' : ' · different state'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {c.review_status === 'confirmed_same' && <Badge color="orange">Confirmed same</Badge>}
                    {c.review_status === 'confirmed_distinct' && <Badge color="blue">Confirmed different</Badge>}
                    {dupes.can_review && (
                      <>
                        <Button size="sm" variant="secondary" disabled={reviewingId === c.id}
                          onClick={() => review(c.id, 'confirmed_same')}>Same institution</Button>
                        <Button size="sm" variant="ghost" disabled={reviewingId === c.id}
                          onClick={() => review(c.id, 'confirmed_distinct')}>Not the same</Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {!dupes.can_review && (
              <p className="mt-2 text-xs text-gov-muted">Your role can see this list but not confirm a pair.</p>
            )}
          </CardBody>
        </Card>
      )}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {tiles.map((t) => (
          <StatCard key={t.label} label={t.label} value={t.value} icon={t.icon} tone={t.tone}
            active={filter === t.filterKey}
            onClick={() => setFilter(filter === t.filterKey ? '' : t.filterKey)} />
        ))}
      </div>

      <Card>
        <CardHeader action={<span className="text-xs text-gov-muted">{rows.length} case(s) shown</span>}>
          Case history
        </CardHeader>
        <CardBody>
          {rows.length === 0 ? (
            <EmptyState icon={FileText} title="No cases in this view" message="Clear the filter to see all cases." />
          ) : (
            <div className="overflow-x-auto border border-gov-line">
              <table className="gov-table">
                <thead>
                  <tr><th>Case ID</th><th>Bureau</th><th>Status</th><th>Category</th><th>Officer</th><th>Received</th><th>Due</th></tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <td><Link to={`/complaints/${c.id}`} className="gov-link-plain font-medium">{c.case_id}</Link></td>
                      <td>{c.assigned_bureau}</td>
                      <td><StatusBadge status={c.status} /></td>
                      <td>{c.category}</td>
                      <td>{c.officer_name || <span className="text-gov-red">Unassigned</span>}</td>
                      <td className="whitespace-nowrap text-xs">{new Date(c.date_of_receipt).toLocaleDateString()}</td>
                      <td className={`whitespace-nowrap text-xs ${c.sla_breached ? 'font-semibold text-gov-red' : ''}`}>
                        {c.expected_disposal_date ? new Date(c.expected_disposal_date).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {hidden_case_count > 0 && (
            <p className="mt-2 text-xs text-gov-muted">
              {hidden_case_count} further case(s) for this institution are outside your bureau or region scope and are not listed.
            </p>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

