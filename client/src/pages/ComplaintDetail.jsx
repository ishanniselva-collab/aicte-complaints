import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import {
  getComplaintById, updateStatus, addRemark, getOfficers, getMeta, coordinateCase,
  getCaseLinks, linkCase, unlinkCase,
  getSimilarComplaints, reviewComplaintSimilarity, createNextAction, updateNextAction,
  createInstitutionRequest, updateInstitutionRequest,
} from '../api';
import {
  BUREAUS, STATUS_LABELS, WRITE_ROLES, COORDINATION_ROLES,
  NEXT_ACTION_STATUS_LABELS, RESPONSE_STATUS_LABELS,
} from '../constants';
import StatusBadge from '../components/StatusBadge';
import {
  PageHeader, Card, CardBody, CardHeader, Button, Badge, Tabs, Input, Select, Textarea,
  SkeletonCard, EmptyState,
} from '../components/ui';
import toast from 'react-hot-toast';
import {
  AlertTriangle, Building2, Calendar, FileText, MapPin, User, Paperclip, Upload,
  ArrowRightLeft, Link2, MessagesSquare, ShieldAlert, ListChecks, Inbox,
} from 'lucide-react';

const NEXT_STATUSES = {
  pending: ['under_process', 'transferred', 'escalated', 'disposed'],
  under_process: ['transferred', 'escalated', 'disposed'],
  transferred: ['under_process', 'escalated', 'disposed'],
  escalated: ['under_process', 'disposed'],
  disposed: ['pending'],
};

const Field = ({ icon: Icon, label, children }) => (
  <div className="flex items-start gap-2.5 border-b border-gov-line py-2 last:border-0">
    {Icon && <Icon size={14} className="mt-0.5 shrink-0 text-[#8ba7c6]" />}
    <div className="min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-gov-muted">{label}</p>
      <div className="text-sm font-medium text-gov-ink">{children}</div>
    </div>
  </div>
);

export default function ComplaintDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [meta, setMeta] = useState({ bureaus: BUREAUS });
  const [officers, setOfficers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const [statusForm, setStatusForm] = useState({
    status: '', remarks: '', next_action: '', last_action: '',
    transferred_to_bureau: '', transferred_to_officer: '', transfer_reason: '', transfer_remarks: '',
  });
  const [remarkForm, setRemarkForm] = useState({ remarks: '', next_action: '' });
  const [remarkFile, setRemarkFile] = useState(null);
  const [coordNote, setCoordNote] = useState('');
  const [links, setLinks] = useState(null);
  const [leadInput, setLeadInput] = useState('');
  const [linkBusy, setLinkBusy] = useState(false);
  const [similar, setSimilar] = useState(null);
  const [nextActionForm, setNextActionForm] = useState({ action_text: '', owner_id: '', due_date: '' });
  const [requestForm, setRequestForm] = useState({ subject: '', details: '', due_date: '' });
  const [responseDrafts, setResponseDrafts] = useState({});

  const load = () => {
    setLoading(true);
    getComplaintById(id)
      .then((r) => { setData(r.data); setError(''); })
      .catch((err) => setError(err.response?.data?.message || 'Could not load this case.'))
      .finally(() => setLoading(false));
  };

  const loadLinks = () => {
    getCaseLinks(id).then((r) => setLinks(r.data)).catch(() => setLinks(null));
  };

  const loadSimilar = () => {
    getSimilarComplaints(id).then((r) => setSimilar(r.data)).catch(() => setSimilar(null));
  };

  useEffect(() => {
    load();
    loadLinks();
    loadSimilar();
    getOfficers().then((r) => setOfficers(r.data)).catch(() => {});
    getMeta().then((r) => setMeta(r.data)).catch(() => {});
  }, [id]);

  const linkUnderLead = async () => {
    if (!leadInput.trim()) return;
    setLinkBusy(true);
    try {
      await linkCase(id, { lead_case_id: leadInput.trim() });
      toast.success('Linked under that lead case. Both records stay intact.');
      setLeadInput('');
      loadLinks();
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not link that case.');
    } finally {
      setLinkBusy(false);
    }
  };

  const removeLink = async () => {
    setLinkBusy(true);
    try {
      await unlinkCase(id);
      toast.success('Unlinked. The case keeps its own record and history.');
      loadLinks();
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not unlink.');
    } finally {
      setLinkBusy(false);
    }
  };

  const addNextAction = async () => {
    if (!nextActionForm.action_text.trim()) return;
    setSubmitting(true);
    try {
      await createNextAction(id, {
        action_text: nextActionForm.action_text.trim(),
        owner_id: nextActionForm.owner_id || null,
        due_date: nextActionForm.due_date || null,
      });
      setNextActionForm({ action_text: '', owner_id: '', due_date: '' });
      toast.success('Next action recorded');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record the next action');
    } finally {
      setSubmitting(false);
    }
  };

  const setActionStatus = async (actionId, status) => {
    setSubmitting(true);
    try {
      await updateNextAction(id, actionId, { status });
      toast.success(status === 'done' ? 'Next action completed' : 'Next action cancelled');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the next action');
    } finally {
      setSubmitting(false);
    }
  };

  const addRequest = async () => {
    if (!requestForm.subject.trim()) return;
    setSubmitting(true);
    try {
      await createInstitutionRequest(id, {
        subject: requestForm.subject.trim(),
        details: requestForm.details.trim() || null,
        due_date: requestForm.due_date || null,
      });
      setRequestForm({ subject: '', details: '', due_date: '' });
      toast.success('Request recorded. Nothing was sent to the institution.');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record the request');
    } finally {
      setSubmitting(false);
    }
  };

  const saveResponse = async (record, status = 'received') => {
    const draft = responseDrafts[record.id] || {};
    setSubmitting(true);
    try {
      await updateInstitutionRequest(id, record.id, {
        status,
        response_summary: status === 'received' ? (draft.summary || '') : (draft.summary || record.response_summary || null),
        response_received_on: draft.received_on || null,
      });
      setResponseDrafts((prev) => ({ ...prev, [record.id]: { summary: '', received_on: '' } }));
      toast.success(status === 'received' ? 'Reply recorded' : 'Record closed');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the response record');
    } finally {
      setSubmitting(false);
    }
  };

  const reviewSimilar = async (otherId, verdict) => {
    setSubmitting(true);
    try {
      await reviewComplaintSimilarity(id, { other_complaint_id: otherId, status: verdict });
      toast.success(verdict === 'confirmed_same_issue' ? 'Recorded as the same issue' : 'Recorded as different issues');
      loadSimilar();
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record the review');
    } finally {
      setSubmitting(false);
    }
  };

  const canWrite = WRITE_ROLES.includes(user?.role);
  const canCoordinate = COORDINATION_ROLES.includes(user?.role);

  const submitStatus = async () => {
    if (!statusForm.status) return;
    if (statusForm.status === 'transferred' && !statusForm.transferred_to_bureau) {
      toast.error('Select the receiving bureau');
      return;
    }
    setSubmitting(true);
    try {
      await updateStatus(id, statusForm);
      toast.success('Case updated');
      setStatusForm({
        status: '', remarks: '', next_action: '', last_action: '',
        transferred_to_bureau: '', transferred_to_officer: '', transfer_reason: '', transfer_remarks: '',
      });
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Update failed');
    } finally {
      setSubmitting(false);
    }
  };

  const submitRemark = async () => {
    if (!remarkForm.remarks.trim()) return;
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('remarks', remarkForm.remarks);
      fd.append('next_action', remarkForm.next_action);
      if (remarkFile) fd.append('document', remarkFile);
      await addRemark(id, fd);
      setRemarkForm({ remarks: '', next_action: '' });
      setRemarkFile(null);
      toast.success('Remark recorded');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not save the remark');
    } finally {
      setSubmitting(false);
    }
  };

  const submitCoordination = async (isCoordinated) => {
    setSubmitting(true);
    try {
      await coordinateCase(id, { note: coordNote, is_coordinated: isCoordinated });
      setCoordNote('');
      toast.success(isCoordinated ? 'Case marked coordinated' : 'Coordination re-opened');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not record coordination');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <div className="space-y-4"><SkeletonCard /><SkeletonCard /></div>;
  if (error) {
    return (
      <Card>
        <CardBody>
          <p className="text-sm text-gov-red">{error}</p>
          <Link to="/complaints" className="gov-link-plain mt-2 inline-block text-sm">Back to all cases</Link>
        </CardBody>
      </Card>
    );
  }

  const {
    complaint: c, history, transfers, overlaps, related, related_hidden_count, coordination,
    next_actions: nextActions = [], institution_responses: responses = [],
  } = data;
  const openAction = nextActions.find((a) => a.status === 'open') || null;

  const overview = (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>Case information</CardHeader>
        <CardBody className="grid gap-x-6 sm:grid-cols-2">
          <div>
            <Field icon={FileText} label="Case ID">{c.case_id}</Field>
            <Field icon={FileText} label="Category">{c.category}</Field>
            <Field icon={FileText} label="Priority">
              <span className="capitalize">{c.priority}</span>
            </Field>
            <Field icon={Calendar} label="Date of receipt">
              {new Date(c.date_of_receipt).toLocaleDateString()}
            </Field>
            <Field icon={Calendar} label="Expected disposal">
              {c.expected_disposal_date ? new Date(c.expected_disposal_date).toLocaleDateString() : 'Not set'}
              {c.sla_breached && <Badge color="red" className="ml-2">Overdue</Badge>}
            </Field>
          </div>
          <div>
            <Field icon={Building2} label="Bureau / cell">{c.assigned_bureau}</Field>
            <Field icon={User} label="Assigned officer">
              {c.officer_name || <span className="text-gov-red">Unassigned</span>}
            </Field>
            <Field icon={User} label="Complainant">{c.complainant_name || 'Not recorded'}</Field>
            <Field icon={User} label="Contact">{c.complainant_contact || 'Not recorded'}</Field>
            <Field icon={ArrowRightLeft} label="Transfers recorded">{transfers.length}</Field>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>Institution</CardHeader>
        <CardBody>
          <Field icon={Building2} label="Institution">
            <Link to={`/institutions/${c.institution_id}`} className="gov-link-plain">{c.institution_name}</Link>
          </Field>
          <Field icon={Building2} label="AICTE permanent ID">{c.aicte_id}</Field>
          <Field icon={MapPin} label="Region">{c.inst_region || '—'}</Field>
          <Field icon={MapPin} label="State">{c.state || '—'}</Field>
          <Field icon={Link2} label="Lead bureau (institution)">
            {c.lead_bureau || <span className="text-gov-muted">Not assigned</span>}
          </Field>
        </CardBody>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader>Complaint narrative</CardHeader>
        <CardBody className="space-y-3">
          <div>
            <p className="text-[11px] uppercase tracking-wide text-gov-muted">Description</p>
            <p className="text-sm text-gov-ink">{c.description || 'No description recorded.'}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gov-muted">Last action taken</p>
              <p className="text-sm text-gov-ink">{c.last_action || '—'}</p>
              {c.last_action_date && (
                <p className="text-[11px] text-gov-muted">{new Date(c.last_action_date).toLocaleString()}</p>
              )}
            </div>
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gov-muted">Next action required</p>
              <p className="text-sm text-gov-ink">{c.next_action || '—'}</p>
              {openAction && (
                <p className="mt-1 text-[11px] text-gov-muted">
                  Tracked step: {openAction.action_text} · owner {openAction.owner_name || 'unassigned'} ·
                  {' '}{openAction.due_date ? `due ${new Date(openAction.due_date).toLocaleDateString()}` : 'no due date'}
                  {openAction.overdue && <span className="ml-1 font-semibold text-gov-red">overdue</span>}
                </p>
              )}
              {!openAction && nextActions.length > 0 && (
                <p className="mt-1 text-[11px] text-gov-muted">No open step; every recorded next action is closed.</p>
              )}
            </div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>Coordination status</CardHeader>
        <CardBody>
          <Field icon={MessagesSquare} label="Case coordination">
            {c.is_coordinated
              ? <Badge color="green">Coordinated</Badge>
              : <Badge color="amber">Not coordinated</Badge>}
          </Field>
          <Field icon={ShieldAlert} label="Institution coordination">
            <span className="capitalize">{(c.coordination_status || 'open').replace(/_/g, ' ')}</span>
          </Field>
          <Field icon={MessagesSquare} label="Coordinating officer">
            {c.institution_coordinator_name || <span className="text-gov-muted">Not assigned</span>}
          </Field>
          <Link to="/coordination" className="gov-link-plain mt-2 inline-block text-xs">
            Open Bureau Coordination
          </Link>
        </CardBody>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>Linked cases</CardHeader>
        <CardBody className="space-y-2">
          {links?.lead && (
            <div className="rounded-btn border border-gov-line px-2.5 py-2">
              <p className="text-[11px] uppercase tracking-wide text-gov-muted">Lead case</p>
              <div className="flex items-center justify-between gap-2">
                <Link to={`/complaints/${links.lead.complaint_id}`} className="font-medium text-gov-blue hover:underline">
                  {links.lead.case_id}
                </Link>
                {canWrite && <Button size="sm" variant="ghost" disabled={linkBusy} onClick={removeLink}>Unlink</Button>}
              </div>
              <p className="text-xs text-gov-muted">{links.lead.assigned_bureau} · {links.lead.status}</p>
            </div>
          )}
          {links?.lead_out_of_scope && (
            <p className="text-xs text-gov-muted">This case is linked under a lead case outside your scope.</p>
          )}
          {links?.linked_cases?.length > 0 && (
            <div>
              <p className="text-[11px] uppercase tracking-wide text-gov-muted">Cases linked under this one</p>
              <ul className="mt-1 space-y-1 text-sm">
                {links.linked_cases.map((l) => (
                  <li key={l.link_id} className="flex items-center justify-between gap-2">
                    <Link to={`/complaints/${l.complaint_id}`} className="text-gov-blue hover:underline">{l.case_id}</Link>
                    <span className="text-xs text-gov-muted">{l.assigned_bureau} · {l.status}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {links?.hidden_linked_cases > 0 && (
            <p className="text-xs text-gov-muted">{links.hidden_linked_cases} linked case(s) are outside your scope.</p>
          )}
          {!links?.lead && canWrite && (
            <div className="flex max-w-md items-end gap-2 pt-1">
              <div className="flex-1">
                <Input
                  label="Lead case id"
                  placeholder="e.g. CASE-1729084500000-AB12CD"
                  value={leadInput}
                  onChange={(e) => setLeadInput(e.target.value)}
                />
              </div>
              <Button size="sm" disabled={!leadInput.trim() || linkBusy} onClick={linkUnderLead}>Link</Button>
            </div>
          )}
          {!links?.lead && !canWrite && (
            <p className="text-xs text-gov-muted">This case is not linked to a lead case.</p>
          )}
          <p className="text-xs text-gov-muted">
            Linking never merges or deletes a case. Each case keeps its own record, history and documents.
          </p>
        </CardBody>
      </Card>
    </div>
  );

  const timeline = (
    <Card>
      <CardHeader>Status and action timeline</CardHeader>
      <CardBody>
        {history.length === 0 ? (
          <EmptyState title="No actions recorded" message="Actions will appear here as the case progresses." />
        ) : (
          <ol className="relative border-l border-gov-line pl-4">
            {history.map((h) => (
              <li key={h.id} className="mb-4 last:mb-0">
                <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full bg-gov-blue" />
                <div className="flex flex-wrap items-center gap-2">
                  {h.new_status && <StatusBadge status={h.new_status} />}
                  <span className="text-[11px] font-semibold uppercase tracking-wide text-gov-muted">
                    {h.action_type?.replace(/_/g, ' ')}
                  </span>
                  <span className="text-[11px] text-gov-muted">{new Date(h.performed_at).toLocaleString()}</span>
                </div>
                <p className="mt-1 text-sm text-gov-ink">{h.action_description}</p>
                <p className="text-[11px] text-gov-muted">
                  By {h.officer_name || 'system'}{h.officer_role ? ` (${h.officer_role.replace(/_/g, ' ')})` : ''} · {h.bureau || 'no bureau'}
                </p>
                {h.remarks && (
                  <p className="mt-1 border-l-2 border-gov-line pl-2 text-xs italic text-gov-muted">{h.remarks}</p>
                )}
                {h.document_url && (
                  <a href={h.document_url} target="_blank" rel="noreferrer" className="gov-link-plain mt-1 inline-flex items-center gap-1 text-xs">
                    <Paperclip size={11} /> {h.document_name}
                  </a>
                )}
              </li>
            ))}
          </ol>
        )}
      </CardBody>
    </Card>
  );

  const transferTab = (
    <Card>
      <CardHeader>Bureau movement history</CardHeader>
      <CardBody className="space-y-3">
        <p className="text-xs text-gov-muted">
          Every transfer is stored separately. Earlier movements are never replaced when the case moves again.
        </p>
        {transfers.length === 0 ? (
          <EmptyState title="No transfers recorded" message="This case has stayed with its original bureau." />
        ) : (
          <div className="overflow-x-auto border border-gov-line">
            <table className="gov-table">
              <thead>
                <tr>
                  <th>#</th><th>From</th><th>To</th><th>Date and time</th><th>Transferred by</th><th>Reason</th><th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((t, i) => (
                  <tr key={t.id}>
                    <td>{i + 1}</td>
                    <td>{t.from_bureau || <span className="text-gov-muted">not recorded</span>}</td>
                    <td className="font-medium">{t.to_bureau || <span className="text-gov-muted">not recorded</span>}</td>
                    <td className="whitespace-nowrap text-xs">{new Date(t.transferred_at).toLocaleString()}</td>
                    <td className="text-xs">{t.transferred_by_name || '—'}</td>
                    <td className="max-w-[220px] text-xs">{t.reason || '—'}</td>
                    <td className="max-w-[220px] text-xs">{t.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardBody>
    </Card>
  );

  const relatedTab = (
    <div className="space-y-4">
      <Card>
        <CardHeader action={<span className="text-[11px] text-gov-muted">Compares the complaint, not the institution</span>}>
          Similar complaints
        </CardHeader>
        <CardBody className="space-y-2">
          {!similar ? (
            <p className="text-sm text-gov-muted">No comparison available for your role on this case.</p>
          ) : (
            <>
              {similar.candidates.length === 0 && (
                <p className="text-sm text-gov-muted">
                  No other case in your scope shares this category or has a similar description.
                </p>
              )}
              {similar.candidates.length > 0 && (
              <>
              <p className="text-xs text-gov-muted">
                Ranked by {Math.round(similar.method.text_weight * 100)}% wording and
                {' '}{Math.round(similar.method.category_weight * 100)}% category.
                A suggestion is not a match. A reviewer confirms, and nothing is merged.
              </p>
              <div className="overflow-x-auto border border-gov-line">
                <table className="gov-table">
                  <thead>
                    <tr>
                      <th>Case</th><th>Institution</th><th>Category</th><th>Score</th><th>Review</th>
                      {similar.can_review && <th>Decision</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {similar.candidates.map((cand) => (
                      <tr key={cand.id}>
                        <td>
                          <Link to={`/complaints/${cand.id}`} className="gov-link-plain font-medium">{cand.case_id}</Link>
                          <span className="ml-1 text-[11px] text-gov-muted">{cand.assigned_bureau}</span>
                        </td>
                        <td className="max-w-[220px] truncate">
                          {cand.institution_name}
                          {cand.same_institution && <Badge color="blue" className="ml-1">Same institution</Badge>}
                        </td>
                        <td className="text-xs">
                          {cand.category}
                          {cand.same_category && <span className="text-gov-muted"> · same category</span>}
                        </td>
                        <td className="text-xs font-semibold">{Math.round(Number(cand.score) * 100)}%</td>
                        <td className="text-xs">
                          {cand.review_status === 'confirmed_same_issue'
                            ? <Badge color="orange">Same issue</Badge>
                            : cand.review_status === 'confirmed_distinct'
                              ? <Badge color="gray">Not the same</Badge>
                              : <span className="text-gov-muted">Not reviewed</span>}
                        </td>
                        {similar.can_review && (
                          <td className="whitespace-nowrap">
                            <div className="flex gap-1">
                              <Button size="sm" variant="secondary" disabled={submitting}
                                onClick={() => reviewSimilar(cand.id, 'confirmed_same_issue')}>
                                Same issue
                              </Button>
                              <Button size="sm" variant="ghost" disabled={submitting}
                                onClick={() => reviewSimilar(cand.id, 'confirmed_distinct')}>
                                Not the same
                              </Button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              </>
              )}
              {similar.hidden_candidate_count > 0 && (
                <p className="text-xs text-gov-muted">
                  {similar.hidden_candidate_count} more similar case(s) matched outside your bureau or region scope.
                  They are counted here, not shown.
                </p>
              )}
            </>
          )}
        </CardBody>
      </Card>

      {overlaps.length > 0 && (
        <Card>
          <CardHeader>Active overlap flags</CardHeader>
          <CardBody className="space-y-2">
            {overlaps.map((o) => {
              const otherId = o.complaint_id_1 === c.id ? o.complaint_id_2 : o.complaint_id_1;
              const otherCase = o.complaint_id_1 === c.id ? o.case2_id : o.case1_id;
              const otherBureau = o.complaint_id_1 === c.id ? o.bureau2 : o.bureau1;
              return (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border border-gov-line px-3 py-2">
                  <div className="text-sm">
                    <span className="font-medium">{otherCase}</span>
                    <span className="text-gov-muted"> · {otherBureau} · </span>
                    <Badge color={o.match_type === 'fuzzy' ? 'purple' : o.match_type === 'same_bureau' ? 'amber' : 'blue'}>
                      {o.match_type === 'fuzzy' ? 'AI-detected' : o.match_type === 'same_bureau' ? 'Possible duplicate' : 'Cross-bureau'}
                    </Badge>
                  </div>
                  <Link to={`/complaints/${otherId}`} className="gov-link-plain text-xs">Open case</Link>
                </div>
              );
            })}
          </CardBody>
        </Card>
      )}

      <Card>
        <CardHeader>Other cases for this institution</CardHeader>
        <CardBody className="space-y-2">
          {related.length === 0 ? (
            <p className="text-sm text-gov-muted">No other cases in your scope for this institution.</p>
          ) : (
            <div className="overflow-x-auto border border-gov-line">
              <table className="gov-table">
                <thead>
                  <tr><th>Case ID</th><th>Bureau</th><th>Status</th><th>Category</th><th>Officer</th><th>Due</th></tr>
                </thead>
                <tbody>
                  {related.map((r) => (
                    <tr key={r.id}>
                      <td><Link to={`/complaints/${r.id}`} className="gov-link-plain font-medium">{r.case_id}</Link></td>
                      <td>{r.assigned_bureau}</td>
                      <td><StatusBadge status={r.status} /></td>
                      <td>{r.category}</td>
                      <td>{r.officer_name || 'Unassigned'}</td>
                      <td className={`whitespace-nowrap text-xs ${r.sla_breached ? 'font-semibold text-gov-red' : 'text-gov-muted'}`}>
                        {r.expected_disposal_date ? new Date(r.expected_disposal_date).toLocaleDateString() : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {related_hidden_count > 0 && (
            <p className="text-xs text-gov-muted">
              {related_hidden_count} more case{related_hidden_count === 1 ? '' : 's'} exist for this institution outside your
              bureau's scope. See Bureau Coordination for the institution-level overlap.
            </p>
          )}
        </CardBody>
      </Card>
    </div>
  );

  const coordinationTab = (
    <Card>
      <CardHeader action={<Link to="/coordination" className="gov-link-plain text-xs">Bureau Coordination</Link>}>
        Coordination discussion
      </CardHeader>
      <CardBody className="space-y-3">
        {!data.can_coordinate && (
          <p className="border-l-4 border-gov-line bg-gov-mist px-3 py-2 text-xs text-gov-muted">
            Coordination notes are visible to coordinating roles only.
          </p>
        )}
        {data.can_coordinate && (
          <div className="space-y-2">
            <Textarea label="Record a coordination remark" rows={2} value={coordNote}
              onChange={(e) => setCoordNote(e.target.value)}
              placeholder="Decision, joint action, or reason for handling the cases separately" />
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" disabled={submitting || !coordNote.trim()}
                onClick={() => submitCoordination(c.is_coordinated === false ? false : true)}>
                {c.is_coordinated ? 'Update coordination' : 'Mark case coordinated'}
              </Button>
              {c.is_coordinated && (
                <Button size="sm" variant="ghost" disabled={submitting} onClick={() => submitCoordination(false)}>
                  Re-open coordination
                </Button>
              )}
            </div>
          </div>
        )}
        {coordination.length === 0 ? (
          <p className="text-sm text-gov-muted">No coordination notes recorded for this institution.</p>
        ) : (
          <ul className="space-y-2">
            {coordination.map((n) => (
              <li key={n.id} className="border-b border-gov-line pb-2 last:border-0">
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-gov-muted">
                  <Badge color={n.note_type === 'lead_bureau' ? 'blue' : n.note_type === 'coordinated' ? 'green' : 'gray'}>
                    {n.note_type.replace(/_/g, ' ')}
                  </Badge>
                  <span>{new Date(n.created_at).toLocaleString()}</span>
                  <span>· {n.created_by_name || 'system'}</span>
                  {n.lead_bureau && <span>· lead: {n.lead_bureau}</span>}
                </div>
                <p className="mt-1 text-sm text-gov-ink">{n.note}</p>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );

  const actionsTab = !canWrite ? (
    <Card><CardBody><p className="text-sm text-gov-muted">Your role has read-only access to case actions.</p></CardBody></Card>
  ) : (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader>Update status</CardHeader>
        <CardBody className="space-y-3">
          <Select label="New status" value={statusForm.status}
            onChange={(e) => setStatusForm((p) => ({ ...p, status: e.target.value }))}>
            <option value="">Select status</option>
            {(NEXT_STATUSES[c.status] || []).map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </Select>

          {statusForm.status === 'transferred' && (
            <div className="space-y-3 border border-gov-line bg-gov-mist p-3">
              <p className="text-xs font-semibold uppercase tracking-wide text-gov-muted">
                Transfer from {c.assigned_bureau}
              </p>
              <Select label="Receiving bureau / cell" required value={statusForm.transferred_to_bureau}
                onChange={(e) => setStatusForm((p) => ({ ...p, transferred_to_bureau: e.target.value }))}>
                <option value="">Select bureau</option>
                {(meta.bureaus || BUREAUS).filter((b) => b !== c.assigned_bureau).map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </Select>
              <Select label="Receiving officer (optional)" value={statusForm.transferred_to_officer}
                onChange={(e) => setStatusForm((p) => ({ ...p, transferred_to_officer: e.target.value }))}>
                <option value="">Unassigned</option>
                {officers.filter((o) => o.bureau_cell === statusForm.transferred_to_bureau).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </Select>
              <Input label="Reason for transfer" value={statusForm.transfer_reason}
                onChange={(e) => setStatusForm((p) => ({ ...p, transfer_reason: e.target.value }))}
                placeholder="e.g. PGRC holds the connected grievance" />
              <Textarea label="Transfer remarks" rows={2} value={statusForm.transfer_remarks}
                onChange={(e) => setStatusForm((p) => ({ ...p, transfer_remarks: e.target.value }))} />
            </div>
          )}

          <Input label="Last action taken" value={statusForm.last_action}
            onChange={(e) => setStatusForm((p) => ({ ...p, last_action: e.target.value }))} />
          <Input label="Next action required" value={statusForm.next_action}
            onChange={(e) => setStatusForm((p) => ({ ...p, next_action: e.target.value }))} />
          <Textarea label="Remarks" rows={2} value={statusForm.remarks}
            onChange={(e) => setStatusForm((p) => ({ ...p, remarks: e.target.value }))} />
          <Button className="w-full" onClick={submitStatus} disabled={submitting || !statusForm.status}>
            {submitting ? 'Saving…' : 'Save status change'}
          </Button>
        </CardBody>
      </Card>

      <Card>
        <CardHeader>Record a remark or action note</CardHeader>
        <CardBody className="space-y-3">
          <Textarea label="Remarks" rows={3} required value={remarkForm.remarks}
            onChange={(e) => setRemarkForm((p) => ({ ...p, remarks: e.target.value }))} />
          <Input label="Next action required" value={remarkForm.next_action}
            onChange={(e) => setRemarkForm((p) => ({ ...p, next_action: e.target.value }))} />
          <div className="flex items-center gap-2 border border-dashed border-gov-line px-3 py-2">
            <Upload size={15} className="text-gov-muted" />
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
              onChange={(e) => setRemarkFile(e.target.files[0])} className="text-sm" />
          </div>
          <Button variant="secondary" className="w-full" onClick={submitRemark}
            disabled={submitting || !remarkForm.remarks.trim()}>
            {submitting ? 'Saving…' : 'Add remark'}
          </Button>
        </CardBody>
      </Card>
    </div>
  );

  const nextActionsTab = (
    <div className="space-y-4">
      <Card>
        <CardHeader>Next actions, each with its own owner and deadline</CardHeader>
        <CardBody className="space-y-3">
          <p className="text-xs text-gov-muted">
            The case keeps one expected disposal date. These are the steps inside it, and each step carries its
            own owner and its own due date, so a single case can have several follow-ups running at once.
          </p>
          {nextActions.length === 0 ? (
            <EmptyState title="No next actions recorded"
              message="Add the next step with an owner and a due date. The case deadline stays unchanged." />
          ) : (
            <div className="overflow-x-auto border border-gov-line">
              <table className="gov-table">
                <thead>
                  <tr>
                    <th>Action</th><th>Owner</th><th>Due</th><th>Status</th><th>Recorded</th>
                    {canWrite && <th>Update</th>}
                  </tr>
                </thead>
                <tbody>
                  {nextActions.map((a) => (
                    <tr key={a.id}>
                      <td className="max-w-[300px]">{a.action_text}</td>
                      <td>{a.owner_name || <span className="text-gov-red">Unassigned</span>}</td>
                      <td className={`whitespace-nowrap text-xs ${a.overdue ? 'font-semibold text-gov-red' : 'text-gov-muted'}`}>
                        {a.due_date ? new Date(a.due_date).toLocaleDateString() : '—'}
                        {a.overdue && <Badge color="red" className="ml-1">Overdue</Badge>}
                      </td>
                      <td>
                        <Badge color={a.status === 'done' ? 'green' : a.status === 'cancelled' ? 'gray' : 'blue'}>
                          {NEXT_ACTION_STATUS_LABELS[a.status] || a.status}
                        </Badge>
                      </td>
                      <td className="text-xs text-gov-muted">
                        {a.created_by_name || '—'} · {new Date(a.created_at).toLocaleDateString()}
                        {a.completion_note && <span className="block italic">{a.completion_note}</span>}
                      </td>
                      {canWrite && (
                        <td className="whitespace-nowrap">
                          {a.status === 'open' ? (
                            <div className="flex gap-1">
                              <Button size="sm" variant="secondary" disabled={submitting}
                                onClick={() => setActionStatus(a.id, 'done')}>Mark done</Button>
                              <Button size="sm" variant="ghost" disabled={submitting}
                                onClick={() => setActionStatus(a.id, 'cancelled')}>Cancel</Button>
                            </div>
                          ) : <span className="text-xs text-gov-muted">Closed</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {canWrite && c.status !== 'disposed' && (
        <Card>
          <CardHeader>Add a next action</CardHeader>
          <CardBody className="grid gap-3 sm:grid-cols-3">
            <Input label="Action" value={nextActionForm.action_text}
              onChange={(e) => setNextActionForm((p2) => ({ ...p2, action_text: e.target.value }))}
              placeholder="e.g. Ask the institution for the fee ledger" />
            <Select label="Owner" value={nextActionForm.owner_id}
              onChange={(e) => setNextActionForm((p2) => ({ ...p2, owner_id: e.target.value }))}>
              <option value="">Unassigned</option>
              {officers.map((o) => (
                <option key={o.id} value={o.id}>{o.name}{o.bureau_cell ? ` (${o.bureau_cell})` : ''}</option>
              ))}
            </Select>
            <Input label="Due date" type="date" value={nextActionForm.due_date}
              onChange={(e) => setNextActionForm((p2) => ({ ...p2, due_date: e.target.value }))} />
            <div className="flex items-end sm:col-span-3">
              <Button onClick={addNextAction} disabled={submitting || !nextActionForm.action_text.trim()}>
                <ListChecks size={14} /> Add next action
              </Button>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );

  const responsesTab = (
    <div className="space-y-4">
      <Card>
        <CardHeader>Institution response tracking</CardHeader>
        <CardBody className="space-y-3">
          <p className="border-l-4 border-gov-line bg-gov-mist px-3 py-2 text-xs text-gov-muted">
            Internal record only. This keeps what was asked, the date a reply is due and what came back.
            The portal does not send anything to the institution.
          </p>
          {responses.length === 0 ? (
            <EmptyState title="No requests recorded"
              message="Record what was asked of the institution, when the reply is due, and the reply when it arrives." />
          ) : (
            responses.map((r) => (
              <div key={r.id} className="border border-gov-line px-3 py-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="text-sm font-semibold text-gov-navy">{r.subject}</p>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge color={r.status === 'received' ? 'green' : r.status === 'cancelled' || r.status === 'closed'
                      ? 'gray' : r.overdue ? 'red' : 'amber'}>
                      {r.status === 'awaiting' && r.overdue ? 'Reply overdue' : (RESPONSE_STATUS_LABELS[r.status] || r.status)}
                    </Badge>
                    {r.due_date && (
                      <span className="text-xs text-gov-muted">due {new Date(r.due_date).toLocaleDateString()}</span>
                    )}
                  </div>
                </div>
                {r.details && <p className="mt-1 text-xs text-gov-ink">{r.details}</p>}
                <p className="mt-1 text-[11px] text-gov-muted">
                  Asked {new Date(r.requested_on).toLocaleDateString()} by {r.requested_by_name || '—'}
                  {r.response_received_on && ` · reply recorded ${new Date(r.response_received_on).toLocaleDateString()}`}
                </p>
                {r.response_summary && (
                  <p className="mt-1 border-l-2 border-gov-line pl-2 text-xs text-gov-ink">{r.response_summary}</p>
                )}
                {canWrite && r.status === 'awaiting' && (
                  <div className="mt-2 space-y-2">
                    <Textarea rows={2} value={responseDrafts[r.id]?.summary || ''}
                      placeholder="What did the institution reply?"
                      onChange={(e) => setResponseDrafts((prev) => ({
                        ...prev, [r.id]: { ...(prev[r.id] || {}), summary: e.target.value },
                      }))} />
                    <div className="flex flex-wrap items-center gap-2">
                      <input type="date" aria-label="Reply received on"
                        value={responseDrafts[r.id]?.received_on || ''}
                        onChange={(e) => setResponseDrafts((prev) => ({
                          ...prev, [r.id]: { ...(prev[r.id] || {}), received_on: e.target.value },
                        }))}
                        className="rounded-btn border border-gov-line px-2 py-1 text-xs" />
                      <Button size="sm" disabled={submitting || !(responseDrafts[r.id]?.summary || '').trim()}
                        onClick={() => saveResponse(r, 'received')}>
                        <Inbox size={13} /> Record reply
                      </Button>
                      <Button size="sm" variant="ghost" disabled={submitting}
                        onClick={() => saveResponse(r, 'closed')}>
                        Close without reply
                      </Button>
                    </div>
                  </div>
                )}
              </div>
            ))
          )}
        </CardBody>
      </Card>

      {canWrite && (
        <Card>
          <CardHeader>Record a request to the institution</CardHeader>
          <CardBody className="grid gap-3 sm:grid-cols-3">
            <Input label="What was asked" value={requestForm.subject}
              onChange={(e) => setRequestForm((p2) => ({ ...p2, subject: e.target.value }))}
              placeholder="e.g. Copy of the approved fee structure" />
            <Input label="Reply due" type="date" value={requestForm.due_date}
              onChange={(e) => setRequestForm((p2) => ({ ...p2, due_date: e.target.value }))} />
            <div className="sm:col-span-3">
              <Textarea label="Details" rows={2} value={requestForm.details}
                onChange={(e) => setRequestForm((p2) => ({ ...p2, details: e.target.value }))}
                placeholder="What exactly was asked for, and by whom it was sent" />
            </div>
            <div className="flex items-end sm:col-span-3">
              <Button onClick={addRequest} disabled={submitting || !requestForm.subject.trim()}>
                <Inbox size={14} /> Record request
              </Button>
              <span className="ml-2 text-[11px] text-gov-muted">Recorded here only; nothing is sent to the institution.</span>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );

  const tabs = [
    { label: 'Overview', content: overview },
    { label: `Timeline (${history.length})`, content: timeline },
    { label: `Transfers (${transfers.length})`, content: transferTab },
    { label: `Related cases (${related.length + overlaps.length})`, content: relatedTab },
    { label: `Next actions (${nextActions.filter((a) => a.status === 'open').length})`, content: nextActionsTab },
    { label: `Institution response (${responses.filter((r) => r.status === 'awaiting').length})`, content: responsesTab },
    { label: 'Coordination', content: coordinationTab },
    ...(canWrite ? [{ label: 'Actions', content: actionsTab }] : []),
  ];

  return (
    <div>
      <PageHeader
        title={c.case_id}
        subtitle={c.institution_name}
        breadcrumbs={[
          { label: 'Home', to: '/dashboard' },
          { label: 'All Cases', to: '/complaints' },
          { label: c.case_id },
        ]}
        actions={(
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusBadge status={c.status} />
            {c.sla_breached && <Badge color="red">Overdue</Badge>}
            {c.has_overlap && <Badge color="orange">Overlap</Badge>}
            {c.is_coordinated && <Badge color="green">Coordinated</Badge>}
          </div>
        )}
      />
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      <div className="mt-4">{tabs[tab]?.content}</div>
    </div>
  );
}

