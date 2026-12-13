import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { getNotifications, markRead } from '../api';
import { PageHeader, Card, CardBody, Button, Badge, EmptyState, SkeletonCard } from '../components/ui';
import { Bell, CheckCheck } from 'lucide-react';

const TYPES = {
  overlap: { label: 'Overlap', color: 'orange' },
  escalation: { label: 'Escalation', color: 'red' },
  sla_reminder: { label: 'Deadline', color: 'amber' },
  overdue: { label: 'Overdue', color: 'red' },
  unassigned_deadline: { label: 'Unassigned', color: 'amber' },
  unassigned_case: { label: 'Unassigned', color: 'amber' },
  transfer: { label: 'Transfer', color: 'purple' },
  assignment: { label: 'Assignment', color: 'blue' },
};

export default function Notifications() {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all');
  const [error, setError] = useState('');

  const load = () => {
    setLoading(true);
    getNotifications()
      .then((r) => { setRows(r.data); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load notifications.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const markAll = async () => {
    await markRead({});
    setRows((p) => p.map((n) => ({ ...n, is_read: true })));
  };

  const visible = filter === 'unread' ? rows.filter((n) => !n.is_read) : rows;
  const unread = rows.filter((n) => !n.is_read).length;

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`${unread} unread of ${rows.length}`}
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Notifications' }]}
        actions={(
          <>
            <Button variant="secondary" onClick={() => setFilter(filter === 'unread' ? 'all' : 'unread')}>
              {filter === 'unread' ? 'Show all' : 'Show unread'}
            </Button>
            <Button onClick={markAll} disabled={unread === 0}><CheckCheck size={15} /> Mark all read</Button>
          </>
        )}
      />

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {loading ? (
        <div className="space-y-2"><SkeletonCard /><SkeletonCard /></div>
      ) : visible.length === 0 ? (
        <EmptyState icon={Bell} title="No notifications" message="Assignment, deadline and coordination alerts appear here." />
      ) : (
        <Card>
          <ul className="divide-y divide-gov-line">
            {visible.map((n) => {
              const t = TYPES[n.type] || { label: n.type || 'Alert', color: 'gray' };
              return (
                <li key={n.id} className={`px-4 py-3 ${n.is_read ? '' : 'bg-gov-sky/40'}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge color={t.color}>{t.label}</Badge>
                    {!n.is_read && <span className="h-1.5 w-1.5 rounded-full bg-gov-blue" aria-label="Unread" />}
                    <span className="text-[11px] text-gov-muted">{new Date(n.created_at).toLocaleString()}</span>
                    {n.complaint_id && (
                      <Link to={`/complaints/${n.complaint_id}`} className="gov-link-plain ml-auto text-xs">
                        Open {n.case_id || 'case'}
                      </Link>
                    )}
                  </div>
                  <p className={`mt-1 text-sm ${n.is_read ? 'text-gov-ink' : 'font-medium text-gov-navy'}`}>{n.message}</p>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
