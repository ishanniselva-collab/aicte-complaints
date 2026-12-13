import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  getBureauReport, getRegionReport, getInstitutionReport, getAgeingReport,
  getOverlapReport, getStatusReport, getMeta, getTrends,
} from '../api';
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, Legend, ResponsiveContainer, CartesianGrid,
} from 'recharts';
import { STATUSES, CATEGORIES } from '../constants';
import { downloadCSV, downloadPDF } from '../utils/exportUtils';
import {
  PageHeader, Card, CardBody, CardHeader, Tabs, Button, Badge, DataTable, Select, SkeletonTable,
} from '../components/ui';
import { Download, ChevronDown } from 'lucide-react';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const currentYear = new Date().getFullYear();
const YEARS = [currentYear, currentYear - 1, currentYear - 2];

function ExportMenu({ onCSV, onPDF, disabled }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <Button variant="secondary" size="sm" onClick={() => setOpen(!open)} disabled={disabled}>
        <Download size={14} /> Export <ChevronDown size={13} />
      </Button>
      {open && (
        <div className="absolute right-0 z-10 mt-1 w-32 border border-gov-line bg-white shadow-panel">
          <button className="block w-full px-3 py-2 text-left text-sm hover:bg-gov-sky" onClick={() => { onCSV(); setOpen(false); }}>CSV</button>
          <button className="block w-full border-t border-gov-line px-3 py-2 text-left text-sm hover:bg-gov-sky" onClick={() => { onPDF(); setOpen(false); }}>PDF</button>
        </div>
      )}
    </div>
  );
}

function PeriodSelector({ period, setPeriod, year, setYear, month, setMonth, quarter, setQuarter }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border border-gov-line bg-white px-3 py-2 text-sm">
      <span className="text-xs font-semibold uppercase tracking-wide text-gov-muted">Period</span>
      {['all', 'monthly', 'quarterly', 'yearly'].map((p) => (
        <button key={p} onClick={() => setPeriod(p)}
          className={`rounded-sm border px-2.5 py-1 text-xs font-medium ${
            period === p ? 'border-gov-blue bg-gov-blue text-white' : 'border-gov-line text-gov-muted hover:border-gov-blue'
          }`}>
          {p === 'all' ? 'All time' : p[0].toUpperCase() + p.slice(1)}
        </button>
      ))}
      {period !== 'all' && (
        <select value={year} onChange={(e) => setYear(e.target.value)} className="rounded-btn border border-gov-line px-2 py-1 text-xs">
          {YEARS.map((y) => <option key={y} value={y}>{y}</option>)}
        </select>
      )}
      {period === 'monthly' && (
        <select value={month} onChange={(e) => setMonth(e.target.value)} className="rounded-btn border border-gov-line px-2 py-1 text-xs">
          {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
        </select>
      )}
      {period === 'quarterly' && (
        <select value={quarter} onChange={(e) => setQuarter(e.target.value)} className="rounded-btn border border-gov-line px-2 py-1 text-xs">
          <option value={1}>Q1 (Jan–Mar)</option>
          <option value={2}>Q2 (Apr–Jun)</option>
          <option value={3}>Q3 (Jul–Sep)</option>
          <option value={4}>Q4 (Oct–Dec)</option>
        </select>
      )}
    </div>
  );
}

export default function Reports() {
  const [tab, setTab] = useState(0);
  const [meta, setMeta] = useState({ bureaus: [], regions: [] });
  const [period, setPeriod] = useState('all');
  const [year, setYear] = useState(currentYear);
  const [month, setMonth] = useState(new Date().getMonth() + 1);
  const [quarter, setQuarter] = useState(Math.ceil((new Date().getMonth() + 1) / 3));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [bureauData, setBureauData] = useState([]);
  const [regionData, setRegionData] = useState([]);
  const [institutionData, setInstitutionData] = useState([]);
  const [ageingData, setAgeingData] = useState(null);
  const [overlapData, setOverlapData] = useState([]);
  const [statusData, setStatusData] = useState({ summary: [], cases: [], totals: {} });
  const [trendData, setTrendData] = useState(null);
  const [trendMonths, setTrendMonths] = useState(12);
  const [trendBureau, setTrendBureau] = useState('');
  const [statusFilters, setStatusFilters] = useState({ status: '', date_from: '', date_to: '', institution_id: '', region: '', bureau: '' });

  const periodParams = period !== 'all' ? { period, year, month, quarter } : {};

  useEffect(() => { getMeta().then((r) => setMeta(r.data)).catch(() => {}); }, []);

  const loaders = useMemo(() => ({
    bureau: () => getBureauReport(periodParams).then((r) => setBureauData(r.data)),
    region: () => getRegionReport(periodParams).then((r) => setRegionData(r.data)),
    institution: () => getInstitutionReport(periodParams).then((r) => setInstitutionData(r.data)),
    ageing: () => getAgeingReport(periodParams).then((r) => setAgeingData(r.data)),
    overlap: () => getOverlapReport().then((r) => setOverlapData(r.data)),
    status: () => getStatusReport({ ...periodParams, ...statusFilters }).then((r) => setStatusData(r.data)),
    trends: () => getTrends({ months: trendMonths, bureau: trendBureau || undefined }).then((r) => setTrendData(r.data)),
    statusExport: () => getStatusReport({ ...periodParams, ...statusFilters, limit: 10000 }).then((r) => r.data),
  }), [period, year, month, quarter, statusFilters, trendMonths, trendBureau]);

  // Tab order: Status-wise, Bureau, Region, Institution, Ageing, Trends, Overlap.
  const keys = ['status', 'bureau', 'region', 'institution', 'ageing', 'trends', 'overlap'];
  const currentKey = keys[tab];

  const loadTab = () => {
    setLoading(true);
    setError('');
    (loaders[currentKey]?.() || Promise.resolve())
      .catch((err) => setError(err.response?.data?.message || 'Could not load this report.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { loadTab(); }, [tab, period, year, month, quarter, statusFilters, trendMonths, trendBureau]);

  const sf = (k, v) => setStatusFilters((p) => ({ ...p, [k]: v }));
  const clearStatusFilters = () => setStatusFilters({ status: '', date_from: '', date_to: '', institution_id: '', region: '', bureau: '' });

  const statusSummaryCols = [
    { header: 'Status', key: 'status_label' },
    { header: 'Cases', key: 'count' },
    { header: 'Share %', key: 'percentage' },
    { header: 'Overdue', key: 'sla_breached' },
    { header: 'Unassigned', key: 'unassigned' },
  ];
  const statusRows = (statusData.summary || []).map((s) => ({
    ...s, status_label: STATUSES.find((x) => x.value === s.status)?.label || s.status,
  }));

  const statusCaseCols = [
    { header: 'Case ID', key: 'case_id' },
    { header: 'Institution', key: 'institution_name' },
    { header: 'Region', key: 'region' },
    { header: 'Bureau', key: 'assigned_bureau' },
    { header: 'Status', key: 'status' },
    { header: 'Category', key: 'category' },
    { header: 'Officer', key: 'officer_name' },
    { header: 'Received', key: 'date_of_receipt' },
    { header: 'Due', key: 'expected_disposal_date' },
  ];
  const statusCaseRows = (statusData.cases || []).map((c) => ({
    ...c,
    officer_name: c.officer_name || 'Unassigned',
    date_of_receipt: c.date_of_receipt ? c.date_of_receipt.slice(0, 10) : '',
    expected_disposal_date: c.expected_disposal_date ? c.expected_disposal_date.slice(0, 10) : '',
  }));

  const bureauCols = [
    { header: 'Bureau/Cell', key: 'assigned_bureau' }, { header: 'Total', key: 'total' },
    { header: 'Pending', key: 'pending' }, { header: 'Under Process', key: 'under_process' },
    { header: 'Transferred', key: 'transferred' }, { header: 'Escalated', key: 'escalated' },
    { header: 'Disposed', key: 'disposed' }, { header: 'Overdue', key: 'sla_breached' },
    { header: 'Disposal Rate %', key: 'disposal_rate' },
  ];
  const regionCols = [
    { header: 'Region', key: 'region' }, { header: 'Total', key: 'total' },
    { header: 'Pending', key: 'pending' }, { header: 'Disposed', key: 'disposed' },
    { header: 'Overdue', key: 'sla_breached' }, { header: 'Disposal Rate %', key: 'disposal_rate' },
  ];
  const instCols = [
    { header: 'Institution', key: 'name' }, { header: 'AICTE ID', key: 'aicte_id' },
    { header: 'Region', key: 'region' }, { header: 'Total', key: 'total_complaints' },
    { header: 'Pending', key: 'pending' }, { header: 'Disposed', key: 'disposed' },
    { header: 'Overdue', key: 'sla_breached' },
  ];
  const overlapCols = [
    { header: 'Institution', key: 'institution_name' }, { header: 'Case 1', key: 'case1_id' },
    { header: 'Bureau 1', key: 'bureau1' }, { header: 'Case 2', key: 'case2_id' },
    { header: 'Bureau 2', key: 'bureau2' }, { header: 'Match', key: 'match_type' },
    { header: 'Status', key: 'state' },
  ];
  const overlapRows = overlapData.map((r) => ({ ...r, state: r.is_resolved ? 'Resolved' : 'Active' }));

  const statusContent = (
    <div className="space-y-4">
      <Card>
        <CardHeader>Filters</CardHeader>
        <CardBody className="grid gap-3 sm:grid-cols-3 lg:grid-cols-4">
          <Select label="Status" value={statusFilters.status} onChange={(e) => sf('status', e.target.value)}>
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </Select>
          <Select label="Bureau / cell" value={statusFilters.bureau} onChange={(e) => sf('bureau', e.target.value)}>
            <option value="">All bureaus</option>
            {(meta.bureaus || []).map((b) => <option key={b} value={b}>{b}</option>)}
          </Select>
          <Select label="Region" value={statusFilters.region} onChange={(e) => sf('region', e.target.value)}>
            <option value="">All regions</option>
            {(meta.regions || []).map((r) => <option key={r} value={r}>{r}</option>)}
          </Select>
          <Select label="Institution" value={statusFilters.institution_id} onChange={(e) => sf('institution_id', e.target.value)}>
            <option value="">All institutions</option>
            {(institutionData || []).slice(0, 100).map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <label className="text-xs text-gov-muted">
            <span className="mb-1 block font-semibold uppercase tracking-wide">Received from</span>
            <input type="date" value={statusFilters.date_from} onChange={(e) => sf('date_from', e.target.value)}
              className="w-full rounded-btn border border-gov-line px-2 py-2 text-sm" />
          </label>
          <label className="text-xs text-gov-muted">
            <span className="mb-1 block font-semibold uppercase tracking-wide">Received to</span>
            <input type="date" value={statusFilters.date_to} onChange={(e) => sf('date_to', e.target.value)}
              className="w-full rounded-btn border border-gov-line px-2 py-2 text-sm" />
          </label>
          <div className="flex items-end">
            <Button variant="ghost" onClick={clearStatusFilters}>Clear filters</Button>
          </div>
        </CardBody>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodSelector period={period} setPeriod={setPeriod} year={year} setYear={setYear}
          month={month} setMonth={setMonth} quarter={quarter} setQuarter={setQuarter} />
        <ExportMenu
          disabled={statusRows.length === 0}
          onCSV={() => downloadCSV(statusSummaryCols, statusRows, 'status-wise-summary.csv')}
          onPDF={() => downloadPDF('Status-wise Report', statusSummaryCols, statusRows, 'status-wise-report.pdf')}
        />
      </div>

      <Card>
        <CardHeader>Status-wise case counts</CardHeader>
        <CardBody>
          <p className="mb-3 text-xs text-gov-muted">
            {statusData.totals?.total || 0} cases in scope · {statusData.totals?.sla_breached || 0} overdue ·
            {' '}{statusData.totals?.unassigned || 0} unassigned
          </p>
          <div className="overflow-x-auto border border-gov-line">
            <table className="gov-table">
              <thead>
                <tr>{statusSummaryCols.map((c) => <th key={c.key}>{c.header}</th>)}</tr>
              </thead>
              <tbody>
                {statusRows.length === 0 && <tr><td colSpan={5} className="py-6 text-center text-gov-muted">No cases match these filters.</td></tr>}
                {statusRows.map((r) => (
                  <tr key={r.status}>
                    <td className="font-medium">{r.status_label}</td>
                    <td>{r.count}</td>
                    <td>{r.percentage}%</td>
                    <td className={r.sla_breached > 0 ? 'font-semibold text-gov-red' : ''}>{r.sla_breached}</td>
                    <td>{r.unassigned}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader action={(
          <ExportMenu
            disabled={(statusData.cases || []).length === 0}
            onCSV={async () => {
              const full = await loaders.statusExport();
              const rows = full.cases.map((c) => ({ ...c, officer_name: c.officer_name || 'Unassigned',
                date_of_receipt: c.date_of_receipt ? c.date_of_receipt.slice(0, 10) : '',
                expected_disposal_date: c.expected_disposal_date ? c.expected_disposal_date.slice(0, 10) : '' }));
              downloadCSV(statusCaseCols, rows, 'status-wise-cases.csv');
            }}
            onPDF={async () => {
              const full = await loaders.statusExport();
              const rows = full.cases.map((c) => ({ ...c, officer_name: c.officer_name || 'Unassigned',
                date_of_receipt: c.date_of_receipt ? c.date_of_receipt.slice(0, 10) : '',
                expected_disposal_date: c.expected_disposal_date ? c.expected_disposal_date.slice(0, 10) : '' }));
              downloadPDF('Status-wise Case List', statusCaseCols, rows, 'status-wise-cases.pdf');
            }}
          />
        )}>
          Case list ({statusCaseRows.length}{statusData.truncated ? ` of ${statusData.totals?.total ?? 'more'}` : ''})
        </CardHeader>
        <CardBody>
          <DataTable
            columns={[
              { key: 'case_id', label: 'Case ID', render: (r) => <Link to={`/complaints/${r.id}`} className="gov-link-plain font-medium">{r.case_id}</Link> },
              { key: 'institution_name', label: 'Institution' },
              { key: 'region', label: 'Region' },
              { key: 'assigned_bureau', label: 'Bureau' },
              { key: 'status', label: 'Status', render: (r) => STATUSES.find((s) => s.value === r.status)?.label || r.status },
              { key: 'category', label: 'Category' },
              { key: 'officer_name', label: 'Officer', render: (r) => r.officer_name || <span className="text-gov-red">Unassigned</span> },
              { key: 'date_of_receipt', label: 'Received' },
              { key: 'expected_disposal_date', label: 'Due', render: (r) => (
                <span className={r.sla_breached ? 'font-semibold text-gov-red' : ''}>{r.expected_disposal_date || '—'}</span>
              ) },
            ]}
            data={statusData.cases || []}
            pageSize={25}
            emptyTitle="No cases match these filters"
          />
          <p className="mt-2 text-xs text-gov-muted">
            The screen lists up to {statusData.limit || 500} cases. CSV and PDF exports include every matching case (up to 10,000).
          </p>
        </CardBody>
      </Card>
    </div>
  );

  const CHART_COLORS = ['#15539e', '#a32020', '#1d6bc4', '#8a6224', '#4b3f86', '#2f7d5b', '#9a4a00', '#5b6b7c'];

  const trendsContent = (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 border border-gov-line bg-white px-3 py-2 text-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-gov-muted">Window</span>
          {[6, 12, 24].map((m) => (
            <button key={m} onClick={() => setTrendMonths(m)}
              className={`rounded-sm border px-2.5 py-1 text-xs font-medium ${
                trendMonths === m ? 'border-gov-blue bg-gov-blue text-white' : 'border-gov-line text-gov-muted hover:border-gov-blue'
              }`}>
              {m} months
            </button>
          ))}
          <span className="ml-2 text-xs font-semibold uppercase tracking-wide text-gov-muted">Bureau</span>
          <select value={trendBureau} onChange={(e) => setTrendBureau(e.target.value)}
            className="rounded-btn border border-gov-line px-2 py-1 text-xs">
            <option value="">All bureaus</option>
            {(meta.bureaus || []).map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </div>
        <ExportMenu
          disabled={!trendData || (trendData.series || []).length === 0}
          onCSV={() => downloadCSV(
            [{ header: 'Month', key: 'label' }, ...(trendData.categories || []).map((c) => ({ header: c, key: c })),
              { header: 'Total', key: 'total' }, { header: 'Disposed', key: 'disposed' }],
            trendData.series, 'complaint-trends.csv',
          )}
          onPDF={() => downloadPDF('Complaint trends',
            [{ header: 'Month', key: 'label' }, ...(trendData.categories || []).map((c) => ({ header: c, key: c })),
              { header: 'Total', key: 'total' }, { header: 'Disposed', key: 'disposed' }],
            trendData.series, 'complaint-trends.pdf')}
        />
      </div>

      {!trendData ? <p className="text-sm text-gov-muted">No trend data for this window.</p> : (
        <>
          <Card>
            <CardHeader>Cases received each month by complaint type</CardHeader>
            <CardBody>
              <p className="mb-3 text-xs text-gov-muted">
                {trendData.totals.received} cases received and {trendData.totals.disposed} disposed in the last
                {' '}{trendData.window_months} months, in your scope.
                {' '}{trendData.note}
              </p>
              <ResponsiveContainer width="100%" height={300}>
                <BarChart data={trendData.series} margin={{ left: -18, right: 8, top: 4 }}>
                  <CartesianGrid stroke="#eef1f5" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#5b6b7c' }} />
                  <YAxis tick={{ fontSize: 10, fill: '#5b6b7c' }} allowDecimals={false} />
                  <Tooltip contentStyle={{ borderRadius: 2, border: '1px solid #d3dae4', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} />
                  {trendData.categories.map((cat, i) => (
                    <Bar key={cat} dataKey={cat} stackId="received" name={cat}
                      fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </BarChart>
              </ResponsiveContainer>
            </CardBody>
          </Card>

          <div className="grid gap-3 lg:grid-cols-2">
            <Card>
              <CardHeader>Received against disposed</CardHeader>
              <CardBody>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart data={trendData.series} margin={{ left: -18, right: 8, top: 4 }}>
                    <CartesianGrid stroke="#eef1f5" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#5b6b7c' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#5b6b7c' }} allowDecimals={false} />
                    <Tooltip contentStyle={{ borderRadius: 2, border: '1px solid #d3dae4', fontSize: 12 }} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="total" name="Received" fill="#15539e" />
                    <Bar dataKey="disposed" name="Disposed" fill="#2f7d5b" />
                  </BarChart>
                </ResponsiveContainer>
              </CardBody>
            </Card>

            <Card>
              <CardHeader>Recurring complaint types</CardHeader>
              <CardBody>
                {trendData.top_categories.length === 0 ? (
                  <p className="text-sm text-gov-muted">No cases in this window.</p>
                ) : (
                  <div className="overflow-x-auto border border-gov-line">
                    <table className="gov-table">
                      <thead><tr><th>Complaint type</th><th>Cases</th><th>Share</th></tr></thead>
                      <tbody>
                        {trendData.top_categories.map((c) => (
                          <tr key={c.category}>
                            <td>{c.category}</td>
                            <td>{c.total}</td>
                            <td>{trendData.totals.received
                              ? `${Math.round((c.total / trendData.totals.received) * 100)}%` : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>

          <Card>
            <CardHeader>Month by month</CardHeader>
            <CardBody>
              <div className="overflow-x-auto border border-gov-line">
                <table className="gov-table">
                  <thead>
                    <tr>
                      <th>Month</th>
                      {trendData.categories.map((c) => <th key={c}>{c}</th>)}
                      <th>Total</th>
                      <th>Disposed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {trendData.series.map((row) => (
                      <tr key={row.month}>
                        <td className="whitespace-nowrap font-medium">{row.label}</td>
                        {trendData.categories.map((c) => <td key={c}>{row[c] ?? 0}</td>)}
                        <td className="font-semibold">{row.total}</td>
                        <td>{row.disposed}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );

  const simpleTable = (title, cols, rows, csvName, pdfName, empty) => (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PeriodSelector period={period} setPeriod={setPeriod} year={year} setYear={setYear}
          month={month} setMonth={setMonth} quarter={quarter} setQuarter={setQuarter} />
        <ExportMenu
          disabled={rows.length === 0}
          onCSV={() => downloadCSV(cols, rows, csvName)}
          onPDF={() => downloadPDF(title, cols, rows, pdfName)}
        />
      </div>
      <Card>
        <CardHeader>{title}</CardHeader>
        <CardBody>
          <DataTable
            columns={cols.map((c) => ({ key: c.key, label: c.header, render: (r) => r[c.key] ?? '—' }))}
            data={rows}
            pageSize={25}
            emptyTitle={empty || 'No data for this period'}
          />
        </CardBody>
      </Card>
    </div>
  );

  const tabs = [
    {
      label: 'Status-wise',
      content: statusContent,
    },
    {
      label: 'Bureau-wise',
      content: simpleTable('Bureau-wise performance', bureauCols, bureauData, 'bureau-report.csv', 'bureau-report.pdf'),
    },
    {
      label: 'Region-wise',
      content: simpleTable('Region-wise distribution', regionCols, regionData, 'region-report.csv', 'region-report.pdf'),
    },
    {
      label: 'Institution-wise',
      content: simpleTable('Institution-wise cases', instCols, institutionData, 'institution-report.csv', 'institution-report.pdf'),
    },
    {
      label: 'Ageing',
      content: (
        <div className="space-y-3">
          <PeriodSelector period={period} setPeriod={setPeriod} year={year} setYear={setYear}
            month={month} setMonth={setMonth} quarter={quarter} setQuarter={setQuarter} />
          <Card>
            <CardHeader>Pending case age distribution</CardHeader>
            <CardBody>
              {!ageingData ? <p className="text-sm text-gov-muted">No data.</p> : (
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  {[
                    ['Within 7 days', ageingData.within_7_days, 'green'],
                    ['8 – 30 days', ageingData.days_8_to_30, 'amber'],
                    ['31 – 60 days', ageingData.days_31_to_60, 'orange'],
                    ['Over 60 days', ageingData.over_60_days, 'red'],
                  ].map(([label, value, color]) => (
                    <div key={label} className="border border-gov-line px-3 py-2">
                      <p className="text-[11px] uppercase tracking-wide text-gov-muted">{label}</p>
                      <p className="mt-1 text-xl font-semibold text-gov-navy">{value || 0}</p>
                      <Badge color={color}>{color === 'red' ? 'Attention' : 'On track'}</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardBody>
          </Card>
        </div>
      ),
    },
    {
      label: 'Trends',
      content: trendsContent,
    },
    {
      label: 'Overlap',
      content: simpleTable('Overlap report', overlapCols, overlapRows, 'overlap-report.csv', 'overlap-report.pdf'),
    },
  ];

  return (
    <div>
      <PageHeader
        title="Reports & Analytics"
        subtitle="Reports use live case data and respect your bureau or region scope"
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'Reports' }]}
      />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      {error && <p className="mt-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}
      <div className="mt-4">
        {loading ? <SkeletonTable rows={6} /> : tabs[tab]?.content}
      </div>
    </div>
  );
}
