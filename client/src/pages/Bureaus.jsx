import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getBureaus, runDeadlineCheck } from '../api';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../constants';
import { PageHeader, Card, CardBody, CardHeader, Button, Badge, SkeletonCard } from '../components/ui';
import toast from 'react-hot-toast';
import { Building2, PlayCircle } from 'lucide-react';

export default function Bureaus() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [running, setRunning] = useState(false);

  const load = () => {
    setLoading(true);
    getBureaus()
      .then((r) => { setRows(r.data.bureaus); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load bureaus.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const runCheck = async () => {
    setRunning(true);
    try {
      const r = await runDeadlineCheck();
      toast.success(`Deadline check complete: ${r.data.notifications} notifications, ${r.data.overdue} overdue, ${r.data.unassigned} unassigned`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Deadline check failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Bureau Management"
        subtitle="Workload, overdue cases and staffing for every bureau and cell"
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Bureau Management' }]}
        actions={user?.role === 'admin' && (
          <Button onClick={runCheck} disabled={running}>
            <PlayCircle size={15} /> {running ? 'Running…' : 'Run deadline check now'}
          </Button>
        )}
      />

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {loading ? <SkeletonCard /> : (
        <div className="space-y-3">
          {rows.map((b) => (
            <Card key={b.bureau}>
              <CardBody>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Building2 size={15} className="text-gov-blue" />
                      <span className="text-sm font-semibold text-gov-navy">{b.bureau}</span>
                      {b.is_coordination_bureau && <Badge color="blue">Coordination bureau</Badge>}
                      {b.overdue > 0 && <Badge color="red">{b.overdue} overdue</Badge>}
                      {b.unassigned > 0 && <Badge color="amber">{b.unassigned} unassigned</Badge>}
                    </div>
                    <p className="mt-1 text-xs text-gov-muted">
                      {b.active} active · {b.disposed} disposed · {b.escalated} escalated · {b.officers.length} officer(s)
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {b.officers.length === 0 && <span className="text-xs text-gov-muted">No officer attached to this bureau.</span>}
                      {b.officers.map((o) => (
                        <span key={o.id} className="border border-gov-line px-2 py-0.5 text-[11px] text-gov-ink">
                          {o.name} · {ROLE_LABELS[o.role] || o.role}{o.is_active === false ? ' (inactive)' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                  <Link to={`/complaints?bureau=${encodeURIComponent(b.bureau)}`} className="gov-link-plain text-xs">
                    View cases
                  </Link>
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
