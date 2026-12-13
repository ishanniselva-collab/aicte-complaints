import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createComplaint, getInstitutions, getOfficers, getMeta, checkDuplicates } from '../api';
import { CATEGORIES, PRIORITIES, BUREAUS, OVERLAP_BUREAUS } from '../constants';
import { PageHeader, Card, CardBody, CardHeader, Button, Input, Select, Textarea, Badge } from '../components/ui';
import StatusBadge from '../components/StatusBadge';
import toast from 'react-hot-toast';
import {
  Building2, FileText, ShieldAlert, CheckCircle, Upload, Search, ChevronRight, ChevronLeft, Check, AlertTriangle,
} from 'lucide-react';

const STEPS = [
  { label: 'Institution', icon: Building2 },
  { label: 'Case details', icon: FileText },
  { label: 'Duplicate check', icon: ShieldAlert },
  { label: 'Review & submit', icon: CheckCircle },
];

const today = () => new Date().toISOString().split('T')[0];

export default function NewComplaint() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [meta, setMeta] = useState({ bureaus: BUREAUS, categories: CATEGORIES });
  const [form, setForm] = useState({
    institution_id: '', date_of_receipt: today(), category: '', description: '',
    complainant_name: '', complainant_contact: '', assigned_bureau: '', assigned_officer: '',
    priority: 'normal', expected_disposal_date: '', next_action: '',
  });
  const [institutions, setInstitutions] = useState([]);
  const [officers, setOfficers] = useState([]);
  const [instSearch, setInstSearch] = useState('');
  const [selectedInst, setSelectedInst] = useState(null);
  const [file, setFile] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [dupes, setDupes] = useState(null);
  const [dupeLoading, setDupeLoading] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [dupeReason, setDupeReason] = useState('');

  useEffect(() => {
    getMeta().then((r) => setMeta(r.data)).catch(() => {});
    getOfficers().then((r) => setOfficers(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (instSearch.length < 2) { setInstitutions([]); return; }
    const t = setTimeout(() => {
      getInstitutions({ search: instSearch }).then((r) => setInstitutions(r.data)).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [instSearch]);

  const f = (key, val) => setForm((prev) => ({ ...prev, [key]: val }));
  const filteredOfficers = officers.filter((o) => !form.assigned_bureau || o.bureau_cell === form.assigned_bureau || o.role === 'admin');

  const validateDetails = () => {
    if (!form.date_of_receipt) return 'Date of receipt is required.';
    if (form.date_of_receipt > today()) return 'Date of receipt cannot be in the future.';
    if (!form.category) return 'Select a complaint category.';
    if (!form.assigned_bureau) return 'Select the bureau or cell handling the case.';
    if (form.expected_disposal_date && form.expected_disposal_date < form.date_of_receipt) {
      return 'Expected disposal date cannot be before the date of receipt.';
    }
    return '';
  };

  const goToDuplicates = async () => {
    const problem = validateDetails();
    if (problem) { setError(problem); return; }
    setError('');
    setStep(2);
    setDupeLoading(true);
    try {
      const r = await checkDuplicates({
        institution_id: form.institution_id,
        category: form.category,
        description: form.description,
      });
      setDupes(r.data);
    } catch (err) {
      setDupes(null);
      setError(err.response?.data?.message || 'Could not run the duplicate check.');
    } finally {
      setDupeLoading(false);
    }
  };

  const submit = async () => {
    setError('');
    const problem = validateDetails();
    if (problem) { setError(problem); setStep(1); return; }
    if (dupes?.has_duplicate_risk && !acknowledged) {
      setError('Acknowledge the duplicate check before registering this case.');
      setStep(2);
      return;
    }
    setLoading(true);
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (acknowledged) fd.append('duplicate_acknowledged', 'true');
      if (file) fd.append('document', file);
      await createComplaint(fd);
      toast.success('Case registered and added to the case register');
      navigate('/complaints');
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to register the case.');
    } finally {
      setLoading(false);
    }
  };

  const summary = [
    ['Institution', selectedInst?.name || '—'],
    ['AICTE ID', selectedInst?.aicte_id || '—'],
    ['Category', form.category || '—'],
    ['Bureau / cell', form.assigned_bureau || '—'],
    ['Officer', officers.find((o) => String(o.id) === String(form.assigned_officer))?.name || 'Unassigned'],
    ['Priority', form.priority],
    ['Date of receipt', form.date_of_receipt],
    ['Expected disposal', form.expected_disposal_date || 'Auto (30 days)'],
    ['Complainant', form.complainant_name || '—'],
  ];

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="Register New Case"
        subtitle="Every registration is checked against existing cases for the same institution"
        breadcrumbs={[{ label: 'Home', to: '/dashboard' }, { label: 'All Cases', to: '/complaints' }, { label: 'Register' }]}
      />

      <ol className="mb-4 flex flex-wrap items-center gap-2 border border-gov-line bg-white px-3 py-2.5 text-xs">
        {STEPS.map((s, i) => (
          <li key={s.label} className="flex items-center gap-2">
            <span className={`flex h-6 w-6 items-center justify-center rounded-full border text-[11px] font-semibold ${
              i < step ? 'border-gov-green bg-[#eaf5ef] text-gov-green'
                : i === step ? 'border-gov-blue bg-gov-blue text-white'
                  : 'border-gov-line bg-gov-mist text-gov-muted'
            }`}>
              {i < step ? <Check size={12} /> : i + 1}
            </span>
            <span className={i <= step ? 'font-medium text-gov-navy' : 'text-gov-muted'}>{s.label}</span>
            {i < STEPS.length - 1 && <span className="mx-1 hidden h-px w-8 bg-gov-line sm:block" />}
          </li>
        ))}
      </ol>

      {error && <p className="mb-3 border-l-4 border-gov-red bg-[#fdecec] px-3 py-2 text-sm text-gov-red">{error}</p>}

      {step === 0 && (
        <Card>
          <CardHeader>Step 1 · Select institution</CardHeader>
          <CardBody className="space-y-4">
            <div className="relative">
              <Search size={15} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gov-muted" />
              <input
                aria-label="Search institutions"
                placeholder="Search by institution name or AICTE permanent ID"
                value={instSearch}
                onChange={(e) => { setInstSearch(e.target.value); f('institution_id', ''); setSelectedInst(null); }}
                className="w-full rounded-btn border border-gov-line py-2 pl-8 pr-3 text-sm focus:border-gov-blue focus:outline-none focus:ring-1 focus:ring-gov-blue"
              />
            </div>

            {institutions.length > 0 && !selectedInst && (
              <ul className="max-h-56 divide-y divide-gov-line overflow-y-auto border border-gov-line">
                {institutions.map((i) => (
                  <li key={i.id}>
                    <button
                      className="w-full px-3 py-2 text-left hover:bg-gov-sky"
                      onClick={() => {
                        f('institution_id', i.id);
                        setInstSearch(`${i.name} (${i.aicte_id})`);
                        setSelectedInst(i);
                        setInstitutions([]);
                      }}
                    >
                      <span className="block text-sm font-medium text-gov-ink">{i.name}</span>
                      <span className="block text-[11px] text-gov-muted">{i.aicte_id} · {i.region} · {i.type}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {selectedInst && (
              <div className="border border-[#b6d8c5] bg-[#eaf5ef] px-3 py-2 text-sm">
                <p className="font-medium text-gov-green">{selectedInst.name}</p>
                <p className="text-xs text-gov-green/80">
                  {selectedInst.aicte_id} · {selectedInst.region} · {selectedInst.state}
                </p>
              </div>
            )}

            <div className="flex justify-end">
              <Button onClick={() => setStep(1)} disabled={!form.institution_id}>
                Continue <ChevronRight size={15} />
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 1 && (
        <Card>
          <CardHeader>Step 2 · Case details</CardHeader>
          <CardBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Date of receipt" type="date" required max={today()}
                value={form.date_of_receipt} onChange={(e) => f('date_of_receipt', e.target.value)} />
              <Select label="Category" required value={form.category} onChange={(e) => f('category', e.target.value)}>
                <option value="">Select category</option>
                {(meta.categories || CATEGORIES).map((c) => <option key={c} value={c}>{c}</option>)}
              </Select>
            </div>

            <Textarea label="Complaint description" rows={4}
              placeholder="Describe the grievance, dates and any reference numbers"
              value={form.description} onChange={(e) => f('description', e.target.value)} />

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Complainant name" value={form.complainant_name}
                onChange={(e) => f('complainant_name', e.target.value)} />
              <Input label="Complainant contact" value={form.complainant_contact}
                onChange={(e) => f('complainant_contact', e.target.value)} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Assign to bureau / cell" required value={form.assigned_bureau}
                onChange={(e) => { f('assigned_bureau', e.target.value); f('assigned_officer', ''); }}
                hint={OVERLAP_BUREAUS.includes(form.assigned_bureau) ? 'RB and PGRC cases are coordinated when they overlap.' : undefined}>
                <option value="">Select bureau or cell</option>
                {(meta.bureaus || BUREAUS).map((b) => <option key={b} value={b}>{b}</option>)}
              </Select>
              <Select label="Assign to officer (optional)" value={form.assigned_officer}
                onChange={(e) => f('assigned_officer', e.target.value)}
                hint="Leaving this empty notifies the bureau administrators.">
                <option value="">Unassigned</option>
                {filteredOfficers.map((o) => (
                  <option key={o.id} value={o.id}>{o.name} ({o.bureau_cell || o.role})</option>
                ))}
              </Select>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Priority" value={form.priority} onChange={(e) => f('priority', e.target.value)}>
                {PRIORITIES.map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
              </Select>
              <Input label="Expected disposal date" type="date" value={form.expected_disposal_date}
                onChange={(e) => f('expected_disposal_date', e.target.value)} hint="Defaults to 30 days from receipt." />
            </div>

            <Input label="Next action required" value={form.next_action}
              onChange={(e) => f('next_action', e.target.value)}
              placeholder="e.g. Seek compliance report from the institution" />

            <div>
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gov-muted">Supporting document</p>
              <div className="flex items-center gap-3 border border-dashed border-gov-line px-3 py-3">
                <Upload size={16} className="text-gov-muted" />
                <input type="file" id="doc-file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
                  onChange={(e) => setFile(e.target.files[0])} className="text-sm" />
                {file && <span className="text-xs text-gov-green">{file.name}</span>}
              </div>
            </div>

            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(0)}><ChevronLeft size={15} /> Back</Button>
              <Button onClick={goToDuplicates}>Check for duplicates <ChevronRight size={15} /></Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 2 && (
        <Card>
          <CardHeader>Step 3 · Duplicate and overlap check</CardHeader>
          <CardBody className="space-y-4">
            {dupeLoading && <p className="text-sm text-gov-muted">Checking existing cases for this institution…</p>}

            {!dupeLoading && dupes && !dupes.has_duplicate_risk && (
              <div className="flex items-start gap-3 border border-[#b6d8c5] bg-[#eaf5ef] px-3 py-3">
                <CheckCircle size={18} className="mt-0.5 text-gov-green" />
                <div>
                  <p className="text-sm font-semibold text-gov-green">No existing active case for this institution</p>
                  <p className="text-xs text-gov-green/80">You can register this case.</p>
                </div>
              </div>
            )}

            {!dupeLoading && dupes?.has_duplicate_risk && (
              <>
                <div className="flex items-start gap-3 border border-[#e6cfa3] bg-[#fdf8ef] px-3 py-3">
                  <AlertTriangle size={18} className="mt-0.5 shrink-0 text-gov-saffron" />
                  <div>
                    <p className="text-sm font-semibold text-[#7a4400]">
                      {dupes.existing.length + (dupes.other_bureau_summary?.cases || 0)} existing active case
                      {(dupes.existing.length + (dupes.other_bureau_summary?.cases || 0)) === 1 ? '' : 's'} found for this institution
                    </p>
                    <p className="text-xs text-[#8a6224]">
                      Review them before registering. A duplicate is allowed if this is a genuinely separate grievance.
                    </p>
                  </div>
                </div>

                {dupes.rb_pgrc_overlap && (
                  <div className="border-l-4 border-l-gov-saffron bg-[#fdf8ef] px-3 py-2 text-sm">
                    <p className="font-semibold text-[#7a4400]">RB and PGRC are both handling cases for this institution</p>
                    <p className="text-xs text-[#8a6224]">
                      Assign a lead bureau in Bureau Coordination before the bureaus act separately.
                      {dupes.institution.lead_bureau ? ` Current lead: ${dupes.institution.lead_bureau}.` : ' No lead bureau set yet.'}
                    </p>
                  </div>
                )}

                {dupes.existing.length > 0 && (
                  <div className="overflow-x-auto border border-gov-line">
                    <table className="gov-table">
                      <thead>
                        <tr>
                          <th>Case ID</th><th>Bureau</th><th>Status</th><th>Category</th><th>Officer</th><th>Due</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dupes.existing.map((d) => (
                          <tr key={d.id}>
                            <td>
                              <a href={`/complaints/${d.id}`} target="_blank" rel="noreferrer" className="gov-link-plain font-medium">{d.case_id}</a>
                              {Number(d.description_similarity) > 0.4 && (
                                <Badge color="amber" className="ml-2">similar text</Badge>
                              )}
                            </td>
                            <td>{d.assigned_bureau}</td>
                            <td><StatusBadge status={d.status} /></td>
                            <td>{d.category}</td>
                            <td>{d.officer_name || 'Unassigned'}</td>
                            <td className="whitespace-nowrap text-xs">{d.expected_disposal_date ? new Date(d.expected_disposal_date).toLocaleDateString() : '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {dupes.other_bureau_summary && (
                  <p className="border border-gov-line bg-gov-mist px-3 py-2 text-xs text-gov-muted">
                    {dupes.other_bureau_summary.cases} further case
                    {dupes.other_bureau_summary.cases === 1 ? '' : 's'} exist for this institution in
                    {' '}{dupes.other_bureau_summary.bureaus.join(', ')}. They are outside your bureau's scope, so their
                    details are not shown here. Bureau Coordination shows the overlap at institution level.
                  </p>
                )}

                <label className="flex items-start gap-2 border border-gov-line px-3 py-2 text-sm">
                  <input type="checkbox" className="mt-0.5" checked={acknowledged}
                    onChange={(e) => setAcknowledged(e.target.checked)} />
                  <span>
                    I have reviewed the existing cases and confirm this is a separate grievance that needs a new case.
                  </span>
                </label>

                <Textarea label="Reason for registering a separate case (optional)" rows={2}
                  value={dupeReason} onChange={(e) => setDupeReason(e.target.value)}
                  placeholder="Recorded with the case for the audit trail" />
              </>
            )}

            {!dupeLoading && !dupes && !error && (
              <p className="text-sm text-gov-muted">Duplicate check did not return a result. Try again.</p>
            )}

            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(1)}><ChevronLeft size={15} /> Back</Button>
              <Button onClick={() => setStep(3)} disabled={dupeLoading || (dupes?.has_duplicate_risk && !acknowledged)}>
                Review <ChevronRight size={15} />
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {step === 3 && (
        <Card>
          <CardHeader>Step 4 · Review and submit</CardHeader>
          <CardBody className="space-y-4">
            <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {summary.map(([label, value]) => (
                <div key={label} className="border-b border-gov-line pb-1.5">
                  <dt className="text-[11px] uppercase tracking-wide text-gov-muted">{label}</dt>
                  <dd className="text-sm font-medium capitalize text-gov-ink">{value}</dd>
                </div>
              ))}
            </dl>

            {form.description && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-gov-muted">Description</p>
                <p className="text-sm text-gov-ink">{form.description}</p>
              </div>
            )}
            {dupeReason && (
              <div>
                <p className="text-[11px] uppercase tracking-wide text-gov-muted">Duplicate check note</p>
                <p className="text-sm text-gov-ink">{dupeReason}</p>
              </div>
            )}

            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(2)}><ChevronLeft size={15} /> Back</Button>
              <Button onClick={submit} disabled={loading}>
                {loading ? 'Registering…' : 'Register case'}
              </Button>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
