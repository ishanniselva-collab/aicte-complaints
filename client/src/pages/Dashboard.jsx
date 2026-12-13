import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getDashboard } from '../api';
import { ROLE_LABELS, WRITE_ROLES } from '../constants';
import StatusBadge from '../components/StatusBadge';
import { Card, CardBody, CardHeader, Button, StatCard, SkeletonCard, SkeletonStatCards } from '../components/ui';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import {
  FileText, Clock, Loader, CheckCircle, AlertOctagon, CalendarClock, FilePlus, ListChecks,
  Building2, BarChart3, Bell, Users, ArrowRight, ShieldAlert, RefreshCw, Pause, Play, Inbox,
} from 'lucide-react';

// The dashboard polls so the numbers move without a page change. A hidden tab
// does not poll, and a focus or a return to the tab refreshes at once.
const REFRESH_MS = 30000;

const SERVICE_CARDS = [
  { to: '/complaints/new', label: 'Register New Case', hint: 'Record a grievance against an institution', icon: FilePlus, roles: WRITE_ROLES },
  { to: '/complaints', label: 'View All Cases', hint: 'Browse the case register', icon: ListChecks },
  { to: '/complaints?status=pending', label: 'Pending Cases', hint: 'Cases awaiting first action', icon: Clock },
  { to: '/complaints?overdue=true', label: 'Overdue Cases', hint: 'Past the expected disposal date', icon: ShieldAlert },
  { to: '/institutions', label: 'Institution Directory', hint: 'AICTE-registered institutions', icon: Building2 },
  { to: '/complaints?unassigned=true', label: 'Unassigned Cases', hint: 'Cases with no officer attached', icon: Users },
  { to: '/reports', label: 'Generate Reports', hint: 'Bureau, region, institution and status reports', icon: BarChart3 },
  { to: '/notifications', label: 'Notifications', hint: 'Alerts for your cases', icon: Bell },
];

export default function Dashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [live, setLive] = useState(true);

  const fetchData = useCallback(async (silent = false) => {
    if (silent) setRefreshing(true); else setLoading(true);
    try {
      const r = await getDashboard();
      setData(r.data);
      setError('');
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.response?.data?.message || 'Could not load dashboard data.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  useEffect(() => {
    if (!live) return undefined;
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') fetchData(true);
    };
    const timer = setInterval(refreshIfVisible, REFRESH_MS);
    document.addEventListener('visibilitychange', refreshIfVisible);
    window.addEventListener('focus', refreshIfVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refreshIfVisible);
      window.removeEventListener('focus', refreshIfVisible);
    };
  }, [live, fetchData]);

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <SkeletonStatCards count={6} />
        <SkeletonCard />
        <SkeletonCard />
      </div>
    );
  }

  if (error && !data) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-gov-red">{error}</p>
          <Button className="mt-3" onClick={() => fetchData()}>Retry</Button>
        </CardBody>
      </Card>
    );
  }

  const {
    stats, byBureau, byStatus, overlapCount, recentActivity, slaBreaching, dueSoon, pendingReminders,
    myQueue, announcements, myNextActions = [], institutionResponses = [],
  } = data;
  const canWrite = WRITE_ROLES.includes(user?.role);
  const services = SERVICE_CARDS.filter((s) => !s.roles || s.roles.includes(user?.role));
  const statusChart = (byStatus || []).map((s) => ({ name: s.label, cases: s.total }));

  return (
    <div className="space-y-4">
      {/* Welcome */}
      <section className="border border-gov-line border-l-4 border-l-gov-blue bg-white px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-widest text-gov-blue">
              {ROLE_LABELS[user?.role] || 'Officer'} dashboard
            </p>
            <h1 className="mt-1 text-xl font-semibold text-gov-navy">
              Welcome, {user?.name?.split(' ')[0] || 'Officer'}
            </h1>
            <p className="mt-1 text-sm text-gov-muted">
              Single register for grievances against AICTE institutions, with RB and PGRC coordination on
              overlapping cases, deadline monitoring and bureau-wise reporting.
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-gov-muted">
              <span className={`inline-block h-1.5 w-1.5 rounded-full ${live ? 'bg-gov-green' : 'bg-gov-muted'}`} />
              {live ? `Auto-refreshing every ${Math.round(REFRESH_MS / 1000)} seconds` : 'Auto-refresh paused'}
              {lastUpdated && <span>· updated {lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>}
              {refreshing && <span>· refreshing…</span>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canWrite && (
              <Button onClick={() => navigate('/complaints/new')}>
                <FilePlus size={15} /> Register New Case
              </Button>
            )}
            <Button variant="secondary" onClick={() => navigate('/complaints')}>
              <ListChecks size={15} /> View All Cases
            </Button>
            <Button variant="ghost" onClick={() => fetchData(true)} disabled={refreshing}>
              <RefreshCw size={15} className={refreshing ? 'animate-spin' : ''} /> Refresh
            </Button>
            <Button variant="ghost" onClick={() => setLive((v) => !v)}>
              {live ? <><Pause size={15} /> Pause</> : <><Play size={15} /> Resume</>}
            </Button>
          </div>
        </div>
      </section>

      {/* Statistics */}
      <section>
        <h2 className="gov-section-title mb-2">Case statistics</h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <StatCard label="Total cases" value={stats.total} icon={FileText} tone="blue" onClick={() => navigate('/complaints')} />
          <StatCard label="Pending" value={stats.pending} icon={Clock} tone="amber" onClick={() => navigate('/complaints?status=pending')} />
          <StatCard label="Under review" value={stats.under_process} icon={Loader} tone="blue" onClick={() => navigate('/complaints?status=under_process')} />
          <StatCard label="Resolved" value={stats.disposed} icon={CheckCircle} tone="green" onClick={() => navigate('/complaints?status=disposed')} />
          <StatCard label="Overdue" value={stats.sla_breached} icon={ShieldAlert} tone="red" onClick={() => navigate('/complaints?overdue=true')} />
          <StatCard label={`Due in ${data.deadline_window_days} days`} value={stats.due_soon} icon={CalendarClock} tone="amber" onClick={() => navigate('/complaints?due_soon=true')} />
        </div>
      </section>

      {/* Alerts */}
      {(overlapCount > 0 || stats.unassigned > 0 || stats.overdue_next_actions > 0 || stats.overdue_responses > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {overlapCount > 0 && (
            <Link to="/coordination" className="flex items-start gap-3 border border-[#e6cfa3] border-l-4 border-l-gov-saffron bg-[#fdf8ef] px-4 py-3 no-underline">
              <AlertOctagon size={18} className="mt-0.5 shrink-0 text-gov-saffron" />
              <span>
                <span className="block text-sm font-semibold text-[#7a4400]">
                  {overlapCount} active overlap alert{overlapCount > 1 ? 's' : ''} need coordination
                </span>
                <span className="block text-xs text-[#8a6224]">
                  Cases for the same institution handled by more than one bureau. Review in Bureau Coordination.
                </span>
              </span>
            </Link>
          )}
          {stats.overdue_next_actions > 0 && (
            <Link to="/complaints?overdue=true" className="flex items-start gap-3 border border-[#e8b6b6] border-l-4 border-l-gov-red bg-[#fdf2f2] px-4 py-3 no-underline">
              <ListChecks size={18} className="mt-0.5 shrink-0 text-gov-red" />
              <span>
                <span className="block text-sm font-semibold text-gov-red">
                  {stats.overdue_next_actions} next action{stats.overdue_next_actions > 1 ? 's' : ''} past its own deadline
                </span>
                <span className="block text-xs text-[#8a3a3a]">
                  Each step has its own owner and due date, separate from the case disposal date.
                </span>
              </span>
            </Link>
          )}
          {stats.overdue_responses > 0 && (
            <Link to="/complaints" className="flex items-start gap-3 border border-[#e6cfa3] border-l-4 border-l-gov-saffron bg-[#fdf8ef] px-4 py-3 no-underline">
              <Inbox size={18} className="mt-0.5 shrink-0 text-gov-saffron" />
              <span>
                <span className="block text-sm font-semibold text-[#7a4400]">
                  {stats.overdue_responses} institution repl{stats.overdue_responses > 1 ? 'ies' : 'y'} overdue
                </span>
                <span className="block text-xs text-[#8a6224]">
                  Replies we asked for by a date that has passed. Nothing is sent to the institution from here.
                </span>
              </span>
            </Link>
          )}
          {stats.unassigned > 0 && (
            <Link to="/complaints?unassigned=true" className="flex items-start gap-3 border border-[#e8b6b6] border-l-4 border-l-gov-red bg-[#fdf2f2] px-4 py-3 no-underline">
              <Users size={18} className="mt-0.5 shrink-0 text-gov-red" />
              <span>
                <span className="block text-sm font-semibold text-gov-red">
                  {stats.unassigned} active case{stats.unassigned > 1 ? 's' : ''} without an assigned officer
                </span>
                <span className="block text-xs text-[#8a3a3a]">
                  Unassigned cases are still monitored for deadlines and are notified to bureau administrators.
                </span>
              </span>
            </Link>
          )}
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        {/* Main column */}
        <div className="space-y-4 lg:col-span-2">
          <Card>
            <CardHeader>Services</CardHeader>
            <CardBody className="grid gap-2 sm:grid-cols-2">
              {services.map((s) => (
                <Link
                  key={s.to + s.label}
                  to={s.to}
                  className="group flex items-start gap-3 border border-gov-line px-3 py-2.5 no-underline hover:border-gov-blue hover:bg-gov-sky"
                >
                  <s.icon size={18} className="mt-0.5 shrink-0 text-gov-blue" />
                  <span className="min-w-0">
                    <span className="block text-sm font-semibold text-gov-navy group-hover:text-gov-blue">{s.label}</span>
                    <span className="block text-xs text-gov-muted">{s.hint}</span>
                  </span>
                </Link>
              ))}
            </CardBody>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>Bureau / cell workload</CardHeader>
              <CardBody>
                {byBureau.length === 0 ? (
                  <p className="py-8 text-center text-sm text-gov-muted">No cases recorded yet.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={byBureau} margin={{ left: -22, right: 4, top: 4 }}>
                      <CartesianGrid stroke="#eef1f5" vertical={false} />
                      <XAxis dataKey="assigned_bureau" tick={{ fontSize: 10, fill: '#5b6b7c' }} interval={0} angle={-12} textAnchor="end" height={46} />
                      <YAxis tick={{ fontSize: 10, fill: '#5b6b7c' }} allowDecimals={false} />
                      <Tooltip contentStyle={{ borderRadius: 2, border: '1px solid #d3dae4', fontSize: 12 }} />
                      <Bar dataKey="active" name="Active" fill="#15539e" radius={[0, 0, 0, 0]} />
                      <Bar dataKey="overdue" name="Overdue" fill="#a32020" radius={[0, 0, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>

            <Card>
              <CardHeader>Status distribution</CardHeader>
              <CardBody>
                {statusChart.every((s) => s.cases === 0) ? (
                  <p className="py-8 text-center text-sm text-gov-muted">No cases recorded yet.</p>
                ) : (
                  <ResponsiveContainer width="100%" height={230}>
                    <BarChart data={statusChart} layout="vertical" margin={{ left: 18, right: 12 }}>
                      <CartesianGrid stroke="#eef1f5" horizontal={false} />
                      <XAxis type="number" tick={{ fontSize: 10, fill: '#5b6b7c' }} allowDecimals={false} />
                      <YAxis type="category" dataKey="name" tick={{ fontSize: 10, fill: '#5b6b7c' }} width={92} />
                      <Tooltip contentStyle={{ borderRadius: 2, border: '1px solid #d3dae4', fontSize: 12 }} />
                      <Bar dataKey="cases" name="Cases" fill="#1d6bc4" radius={[0, 0, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader action={<Link to="/complaints" className="gov-link-plain text-xs">View all cases</Link>}>
              Recent cases
            </CardHeader>
            <div className="overflow-x-auto">
              <table className="gov-table">
                <thead>
                  <tr>
                    <th>Case ID</th>
                    <th>Institution</th>
                    <th>Bureau</th>
                    <th>Status</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {recentActivity.length === 0 && (
                    <tr><td colSpan={5} className="py-6 text-center text-gov-muted">No cases in your scope yet.</td></tr>
                  )}
                  {recentActivity.map((r) => (
                    <tr key={r.id}>
                      <td><Link to={`/complaints/${r.id}`} className="gov-link-plain font-medium">{r.case_id}</Link></td>
                      <td className="max-w-[240px] truncate">{r.institution_name}</td>
                      <td>{r.assigned_bureau}</td>
                      <td><StatusBadge status={r.status} /></td>
                      <td className="whitespace-nowrap text-xs text-gov-muted">{new Date(r.updated_at).toLocaleDateString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        {/* Secondary column */}
        <div className="space-y-4">
          <Card>
            <CardHeader>My work queue</CardHeader>
            <CardBody className="space-y-2">
              {myQueue.length === 0 ? (
                <p className="text-sm text-gov-muted">No open cases are assigned to you.</p>
              ) : (
                myQueue.map((q) => (
                  <Link key={q.id} to={`/complaints/${q.id}`} className="block border-b border-gov-line pb-2 no-underline last:border-0 last:pb-0">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gov-navy">{q.case_id}</span>
                      <span className={`shrink-0 text-xs font-semibold ${q.days_remaining < 0 ? 'text-gov-red' : 'text-gov-muted'}`}>
                        {q.days_remaining < 0 ? `${Math.abs(q.days_remaining)}d overdue` : `${q.days_remaining}d left`}
                      </span>
                    </span>
                    <span className="block truncate text-xs text-gov-muted">{q.institution_name} · {q.assigned_bureau}</span>
                  </Link>
                ))
              )}
            </CardBody>
          </Card>

          {myNextActions.length > 0 && (
            <Card>
              <CardHeader>My next actions</CardHeader>
              <CardBody className="space-y-2">
                {myNextActions.map((a) => (
                  <Link key={a.id} to={`/complaints/${a.complaint_id}`}
                    className="block border-b border-gov-line pb-2 no-underline last:border-0 last:pb-0">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm text-gov-navy">{a.action_text}</span>
                      <span className={`shrink-0 text-xs font-semibold ${a.days_remaining < 0 ? 'text-gov-red' : 'text-gov-muted'}`}>
                        {a.due_date
                          ? (a.days_remaining < 0 ? `${Math.abs(a.days_remaining)}d overdue` : `${a.days_remaining}d left`)
                          : 'no date'}
                      </span>
                    </span>
                    <span className="block text-[11px] text-gov-muted">{a.case_id} · {a.institution_name}</span>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}

          {institutionResponses.length > 0 && (
            <Card>
              <CardHeader>Institution replies awaited</CardHeader>
              <CardBody className="space-y-2">
                {institutionResponses.map((r) => (
                  <Link key={r.id} to={`/complaints/${r.complaint_id}`}
                    className="block border-b border-gov-line pb-2 no-underline last:border-0 last:pb-0">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-sm text-gov-navy">{r.subject}</span>
                      <span className={`shrink-0 text-xs font-semibold ${r.overdue ? 'text-gov-red' : 'text-gov-muted'}`}>
                        {r.due_date
                          ? (r.overdue ? `${Math.abs(r.days_remaining)}d late` : `due in ${r.days_remaining}d`)
                          : 'no date'}
                      </span>
                    </span>
                    <span className="block text-[11px] text-gov-muted">{r.case_id} · {r.institution_name}</span>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}

          <Card>
            <CardHeader action={<Link to="/notifications" className="gov-link-plain text-xs">All alerts</Link>}>
              Latest updates
            </CardHeader>
            <CardBody className="space-y-2">
              {announcements.length === 0 && <p className="text-sm text-gov-muted">No recent activity.</p>}
              {announcements.map((a) => (
                <Link key={a.id} to={`/complaints/${a.complaint_id}`} className="block border-b border-gov-line pb-2 no-underline last:border-0 last:pb-0">
                  <span className="block text-sm text-gov-ink">{a.action_description.replace(/_/g, ' ')}</span>
                  <span className="block text-[11px] text-gov-muted">
                    {a.case_id} · {a.institution_name} · {new Date(a.performed_at).toLocaleDateString()}
                  </span>
                </Link>
              ))}
            </CardBody>
          </Card>

          <Card>
            <CardHeader>Important links</CardHeader>
            <CardBody className="space-y-1.5 text-sm">
              {[
                { to: '/reports', label: 'Status-wise and bureau-wise reports' },
                { to: '/coordination', label: 'RB and PGRC overlap register' },
                { to: '/complaints?overdue=true', label: 'Overdue cases' },
                { to: '/complaints?unassigned=true', label: 'Cases without an officer' },
                { to: '/bureaus', label: 'Bureau directory and workload' },
              ].map((l) => (
                <Link key={l.to} to={l.to} className="flex items-center justify-between gap-2 border-b border-gov-line py-1.5 no-underline last:border-0">
                  <span className="text-gov-ink">{l.label}</span>
                  <ArrowRight size={13} className="shrink-0 text-gov-blue" />
                </Link>
              ))}
            </CardBody>
          </Card>

          {(slaBreaching.length > 0 || dueSoon.length > 0 || pendingReminders.length > 0) && (
            <Card>
              <CardHeader>Deadline watch</CardHeader>
              <CardBody className="space-y-2">
                {dueSoon.map((d) => (
                  <Link key={`due-${d.id}`} to={`/complaints/${d.id}`} className="block text-sm no-underline">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-gov-navy">{d.case_id}</span>
                      <span className="shrink-0 text-xs font-semibold text-gov-amber">
                        due in {d.days_remaining}d
                      </span>
                    </span>
                    <span className="block text-[11px] text-gov-muted">
                      {d.institution_name}{d.unassigned ? ' · no officer assigned' : ` · ${d.officer_name || ''}`}
                    </span>
                  </Link>
                ))}
                {slaBreaching.slice(0, 4).map((s) => (
                  <Link key={`over-${s.id}`} to={`/complaints/${s.id}`} className="block text-sm no-underline">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-gov-navy">{s.case_id}</span>
                      <span className="shrink-0 text-xs font-semibold text-gov-red">{s.days_overdue}d overdue</span>
                    </span>
                    <span className="block text-[11px] text-gov-muted">
                      {s.institution_name}{s.unassigned ? ' · no officer assigned' : ''}
                    </span>
                  </Link>
                ))}
                {pendingReminders.slice(0, 3).map((p) => (
                  <Link key={`pend-${p.id}`} to={`/complaints/${p.id}`} className="block text-sm no-underline">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-gov-navy">{p.case_id}</span>
                      <span className="shrink-0 text-xs text-gov-muted">{p.days_pending}d pending</span>
                    </span>
                    <span className="block text-[11px] text-gov-muted">{p.institution_name} · {p.assigned_bureau}</span>
                  </Link>
                ))}
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
