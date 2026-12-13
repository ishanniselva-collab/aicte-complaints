#!/usr/bin/env node
/**
 * test-workflow-gaps.js — the six workflow gaps, against a real PostgreSQL
 * engine (PGlite, the WASM build) with the real controllers, not simulators.
 *
 *   cd server && npm i --no-save @electric-sql/pglite
 *   node test-workflow-gaps.js
 *
 * Covers:
 *   - migration 005 on a clean database and on the upgrade path her demo
 *     database takes (schema.sql + 003 already applied, then 004, then 005),
 *     and re-running 005
 *   - the CHECK constraints and the trigram index on complaints.description
 *   - coordination: a named coordinating officer and a tracked status, with an
 *     append-only assignment history and the role boundary
 *   - complaint-to-complaint comparison, separate from institution identity,
 *     with a reviewer's decision recorded once per pair
 *   - next actions with their own owner and deadline, and completion
 *   - institution response tracking, internal only
 *   - the dashboard counters, the monthly trend report and the deadline job
 */
const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');
const { pg_trgm } = require('@electric-sql/pglite/contrib/pg_trgm');

const HERE = __dirname;
const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });

const read = (p) => fs.readFileSync(p, 'utf8');
const mig = (n) => read(path.join(HERE, 'migrations', n));

const baseSql = () => [
  read(path.join(HERE, 'schema.sql')),
  mig('001_ai_overlap.sql'),
  mig('002_add_is_active.sql'),
  mig('003_govt_portal.sql'),
].join('\n');

const freshDb = () => new PGlite({ extensions: { pg_trgm } });

// The controllers talk to one shared pool. Point it at whichever PGlite
// instance the current section is using.
let active = null;
const shim = {
  query: (sql, params) => active.query(sql, params),
  connect: async () => ({ query: (sql, params) => active.query(sql, params), release() {} }),
  end: async () => {},
};
const dbModulePath = require.resolve(path.join(HERE, 'config', 'db.js'));
require.cache[dbModulePath] = { id: dbModulePath, filename: dbModulePath, loaded: true, exports: shim };

const complaintCtrl = require(path.join(HERE, 'controllers', 'complaintController.js'));
const adminCtrl = require(path.join(HERE, 'controllers', 'adminController.js'));
const reportsCtrl = require(path.join(HERE, 'controllers', 'reportsController.js'));
const { runSlaCheck } = require(path.join(HERE, 'jobs', 'slaReminder.js'));

const mockRes = () => {
  const res = { statusCode: 200, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
};
const call = async (fn, req) => {
  const res = mockRes();
  await fn(req, res);
  return res;
};

const USERS = {
  admin: { id: 1, role: 'admin' },
  rb: { id: 2, role: 'rb_officer', bureau_cell: 'RB' },
  pgrc: { id: 3, role: 'pgrc_officer', bureau_cell: 'PGRC' },
  regionalSouth: { id: 4, role: 'regional_officer', region: 'Southern' },
  bureau: { id: 5, role: 'bureau_officer', bureau_cell: 'Approval Bureau' },
  senior: { id: 6, role: 'senior_management' },
};

const seed = async (db) => {
  await db.exec(`
    INSERT INTO users (name, email, password, role, bureau_cell, region) VALUES
      ('Admin', 'admin@aicte.in', 'x', 'admin', NULL, NULL),
      ('RB Officer', 'rb@aicte.in', 'x', 'rb_officer', 'RB', 'South'),
      ('PGRC Officer', 'pgrc@aicte.in', 'x', 'pgrc_officer', 'PGRC', 'Northern'),
      ('South Officer', 'south@aicte.in', 'x', 'regional_officer', NULL, 'Southern'),
      ('Approval Officer', 'approval@aicte.in', 'x', 'bureau_officer', 'Approval Bureau', 'West'),
      ('Senior', 'senior@aicte.in', 'x', 'senior_management', NULL, NULL);

    INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES
      ('1-100', 'GOVERNMENT POLYTECHNIC GUWAHATI', 'Guwahati, Assam', 'Southern', 'Assam', 'Government'),
      ('1-200', 'SUNRISE INSTITUTE OF TECHNOLOGY', 'Chennai, Tamil Nadu', 'Southern', 'Tamil Nadu', 'Engineering'),
      ('1-300', 'VALLEY COLLEGE OF ENGINEERING', 'Pune, Maharashtra', 'Western', 'Maharashtra', 'Engineering');

    INSERT INTO complaints (case_id, institution_id, date_of_receipt, category, description, assigned_bureau, assigned_officer, status, expected_disposal_date) VALUES
      ('CASE-A', 1, CURRENT_DATE - 40, 'Fee Related',
       'Excess tuition fee was collected from students and no refund has been paid after withdrawal.',
       'RB', 2, 'under_process', CURRENT_DATE + 10),
      ('CASE-B', 1, CURRENT_DATE - 20, 'Fee Related',
       'The college collected excess tuition fees from students and refused to refund after withdrawal.',
       'PGRC', 3, 'pending', CURRENT_DATE + 20),
      ('CASE-C', 2, CURRENT_DATE - 15, 'Infrastructure',
       'Hostel rooms do not meet the approved norms and the water supply is unsafe.',
       'PGRC', 3, 'pending', CURRENT_DATE + 25),
      ('CASE-D', 2, CURRENT_DATE - 200, 'Fee Related',
       'Excess tuition fee collected and refund not paid to a student who withdrew.',
       'RB', 2, 'disposed', CURRENT_DATE - 100),
      ('CASE-E', 3, CURRENT_DATE - 5, 'Faculty Related',
       'Faculty members have not been paid salary for three months.',
       'RB', 2, 'pending', CURRENT_DATE + 30);

    INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, new_status, performed_at)
    SELECT id, 'status_change', 'Status changed to Disposed', 1, 'disposed', CURRENT_DATE - 10
    FROM complaints WHERE case_id = 'CASE-D';
  `);
};

(async () => {
  // ------------------------------------------------------------ migrations --
  const clean = freshDb();
  await clean.exec(baseSql());
  await seed(clean);
  active = clean;
  await clean.exec(mig('004_duplicate_review_and_case_links.sql'));
  await clean.exec(mig('005_workflow_gaps.sql'));

  const tables = await clean.query(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name IN
       ('coordination_assignments','complaint_similarity_reviews','case_next_actions','institution_response_requests')
     ORDER BY table_name`
  );
  check('clean setup: all four new tables exist', tables.rows.length === 4, JSON.stringify(tables.rows));

  const idx = await clean.query(
    "SELECT indexname FROM pg_indexes WHERE indexname = 'idx_complaints_description_trgm'"
  );
  check('clean setup: trigram index on complaint descriptions exists', idx.rows.length === 1, JSON.stringify(idx.rows));

  const rerun = async () => clean.exec(mig('005_workflow_gaps.sql'));
  let rerunOk = true;
  try { await rerun(); } catch (err) { rerunOk = false; check('re-running 005 is harmless', false, err.message); }
  if (rerunOk) check('re-running 005 is harmless', true);

  // Upgrade path: her demo database has schema.sql + 003, then 004 and 005 run.
  const upgrade = freshDb();
  await upgrade.exec(read(path.join(HERE, 'schema.sql')));
  await upgrade.exec(mig('003_govt_portal.sql'));
  await seed(upgrade);
  await upgrade.exec(mig('004_duplicate_review_and_case_links.sql'));
  await upgrade.exec(mig('005_workflow_gaps.sql'));
  const upgradeCol = await upgrade.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = 'institutions' AND column_name = 'coordinating_officer'`
  );
  check('upgrade path: 005 adds the coordinating officer to an existing database',
    upgradeCol.rows.length === 1, JSON.stringify(upgradeCol.rows));
  const keptCases = await upgrade.query('SELECT COUNT(*)::int AS n FROM complaints');
  check('upgrade path: existing complaints are untouched', keptCases.rows[0].n === 5, JSON.stringify(keptCases.rows));

  // ---------------------------------------------------------- constraints --
  const constraintFails = async (sql, params) => {
    try { await clean.query(sql, params); return false; } catch { return true; }
  };
  check('CHECK refuses an unknown coordination status',
    await constraintFails(
      "INSERT INTO coordination_assignments (institution_id, status) VALUES (1, 'half_done')"
    ));
  check('CHECK refuses an unknown next-action status',
    await constraintFails(
      "INSERT INTO case_next_actions (complaint_id, action_text, status) VALUES (1, 'x', 'later')"
    ));
  check('CHECK refuses an unknown response status',
    await constraintFails(
      "INSERT INTO institution_response_requests (complaint_id, subject, status) VALUES (1, 'x', 'maybe')"
    ));
  check('CHECK keeps a similarity pair in ascending id order',
    await constraintFails(
      "INSERT INTO complaint_similarity_reviews (complaint_id_1, complaint_id_2) VALUES (3, 2)"
    ));
  await clean.query(
    "INSERT INTO complaint_similarity_reviews (complaint_id_1, complaint_id_2) VALUES (2, 3)"
  );
  check('a similarity pair is stored once per pair',
    await constraintFails(
      "INSERT INTO complaint_similarity_reviews (complaint_id_1, complaint_id_2) VALUES (2, 3)"
    ));
  await clean.exec('DELETE FROM complaint_similarity_reviews');

  // ------------------------------------------------- 1. coordination gap --
  let res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.admin, body: { coordinator_id: 2, status: 'assigned', note: 'RB leads the fee overlap' },
  });
  check('admin can assign a coordinating officer and a status',
    res.statusCode === 200 && res.body.institution.coordinating_officer === 2
      && res.body.institution.coordination_status === 'assigned',
    JSON.stringify(res.body));

  const inst1 = await clean.query(
    'SELECT coordinating_officer, coordination_status FROM institutions WHERE id = 1'
  );
  check('the institution row carries the coordinator and the status',
    inst1.rows[0].coordinating_officer === 2 && inst1.rows[0].coordination_status === 'assigned',
    JSON.stringify(inst1.rows));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.pgrc, body: { coordinator_id: 3, status: 'in_progress' },
  });
  const history = await clean.query(
    'SELECT coordinator_id, previous_coordinator_id, status FROM coordination_assignments WHERE institution_id = 1 ORDER BY id'
  );
  check('a second assignment appends and keeps the previous coordinator',
    history.rows.length === 2 && history.rows[1].previous_coordinator_id === 2
      && history.rows[1].coordinator_id === 3 && history.rows[1].status === 'in_progress',
    JSON.stringify(history.rows));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.senior, body: { coordinator_id: 2 },
  });
  check('senior management stays read-only on coordination', res.statusCode === 403, JSON.stringify(res.body));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.bureau, body: { coordinator_id: 2 },
  });
  check('a bureau officer cannot assign a coordinating officer', res.statusCode === 403, JSON.stringify(res.body));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.admin, body: { coordinator_id: 4, status: 'in_progress' },
  });
  check('a regional officer cannot be made coordinating officer', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '2' }, user: USERS.admin, body: { status: 'assigned' },
  });
  check('"coordinator assigned" needs a coordinator', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.admin, body: { status: 'nonsense' },
  });
  check('an unknown coordination status is refused', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.assignCoordinatingOfficer, {
    params: { id: '1' }, user: USERS.admin, body: { coordinator_id: 3, status: 'in_progress' },
  });
  check('an unchanged assignment is refused instead of logged twice', res.statusCode === 400, JSON.stringify(res.body));

  const assignments = await clean.query('SELECT COUNT(*)::int AS n FROM coordination_assignments');
  check('only real changes were recorded', assignments.rows[0].n === 2, JSON.stringify(assignments.rows));

  const auditCoord = await clean.query(
    "SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'coordination_assigned'"
  );
  check('every coordination change is in the audit log', auditCoord.rows[0].n === 2, JSON.stringify(auditCoord.rows));

  // --------------------------------------- 3. complaint comparison gap --
  res = await call(complaintCtrl.getSimilarComplaints, { params: { id: '1' }, user: USERS.admin });
  const cands = (res.body && res.body.candidates) || [];
  check('similar complaints are suggested from complaint text',
    res.statusCode === 200 && cands.length >= 1, JSON.stringify(res.body && res.body.candidates));
  check('the closest suggestion is the same issue worded differently',
    cands.length > 0 && cands[0].case_id === 'CASE-B', JSON.stringify(cands[0]));
  check('the same institution is reported separately from the wording score',
    cands.length > 0 && cands[0].same_institution === true && cands[0].same_category === true,
    JSON.stringify(cands[0]));
  check('a disposed case is not suggested', cands.every((c) => c.case_id !== 'CASE-D'), JSON.stringify(cands.map((c) => c.case_id)));
  check('the case itself is never its own suggestion', cands.every((c) => c.id !== 1), JSON.stringify(cands.map((c) => c.id)));
  check('the scoring method is stated, not hidden',
    res.body.method && res.body.method.text_weight + res.body.method.category_weight === 1,
    JSON.stringify(res.body.method));

  res = await call(complaintCtrl.getSimilarComplaints, { params: { id: '1' }, user: USERS.regionalSouth });
  check('a regional officer sees only their own region',
    res.statusCode === 200 && (res.body.candidates || []).every((c) => c.inst_region === 'Southern'),
    JSON.stringify(res.body && res.body.candidates && res.body.candidates.map((c) => c.inst_region)));

  res = await call(complaintCtrl.getSimilarComplaints, { params: { id: '5' }, user: USERS.regionalSouth });
  check('a case outside the region is refused outright', res.statusCode === 403, JSON.stringify(res.body));

  res = await call(complaintCtrl.reviewComplaintSimilarity, {
    params: { id: '1' }, user: USERS.admin,
    body: { other_complaint_id: 2, status: 'confirmed_same_issue', note: 'Same fee complaint from the same students' },
  });
  check('a reviewer can record that two cases are the same issue',
    res.statusCode === 200 && res.body.review.status === 'confirmed_same_issue', JSON.stringify(res.body));

  const reviewRow = await clean.query('SELECT * FROM complaint_similarity_reviews');
  check('the review is stored once, in ascending id order',
    reviewRow.rows.length === 1 && reviewRow.rows[0].complaint_id_1 === 1 && reviewRow.rows[0].complaint_id_2 === 2,
    JSON.stringify(reviewRow.rows));

  const reviewedHistory = await clean.query(
    "SELECT COUNT(*)::int AS n FROM action_history WHERE action_type = 'similarity_review'"
  );
  check('both cases get the review in their own timeline',
    reviewedHistory.rows[0].n === 2, JSON.stringify(reviewedHistory.rows));

  const stillBoth = await clean.query("SELECT COUNT(*)::int AS n FROM complaints WHERE case_id IN ('CASE-A','CASE-B')");
  check('neither case is merged or closed by the review', stillBoth.rows[0].n === 2, JSON.stringify(stillBoth.rows));

  res = await call(complaintCtrl.reviewComplaintSimilarity, {
    params: { id: '1' }, user: USERS.admin, body: { other_complaint_id: 2, status: 'confirmed_distinct' },
  });
  const upserted = await clean.query('SELECT status FROM complaint_similarity_reviews');
  check('a second decision updates the same pair instead of adding one',
    upserted.rows.length === 1 && upserted.rows[0].status === 'confirmed_distinct', JSON.stringify(upserted.rows));

  res = await call(complaintCtrl.reviewComplaintSimilarity, {
    params: { id: '1' }, user: USERS.senior, body: { other_complaint_id: 2, status: 'confirmed_same_issue' },
  });
  check('senior management cannot review a possible duplicate', res.statusCode === 403, JSON.stringify(res.body));

  res = await call(complaintCtrl.reviewComplaintSimilarity, {
    params: { id: '1' }, user: USERS.admin, body: { other_complaint_id: 1, status: 'confirmed_same_issue' },
  });
  check('a case cannot be compared with itself', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.reviewComplaintSimilarity, {
    params: { id: '5' }, user: USERS.regionalSouth, body: { other_complaint_id: 1, status: 'confirmed_same_issue' },
  });
  check('a review across scope boundaries is refused', res.statusCode === 403, JSON.stringify(res.body));

  // --------------------------------------------------- 5. next actions gap --
  res = await call(complaintCtrl.createNextAction, {
    params: { id: '1' }, user: USERS.rb,
    body: { action_text: 'Ask the institution for the fee ledger', owner_id: 3, due_date: '2026-12-20' },
  });
  check('a next action is recorded with its own owner and deadline',
    res.statusCode === 201 && res.body.next_action.owner_id === 3 && !!res.body.next_action.due_date,
    JSON.stringify(res.body));

  res = await call(complaintCtrl.createNextAction, {
    params: { id: '1' }, user: USERS.rb, body: { action_text: '', owner_id: 3 },
  });
  check('a next action needs a description', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.createNextAction, {
    params: { id: '1' }, user: USERS.rb, body: { action_text: 'Chase', due_date: '20-12-2026' },
  });
  check('a malformed due date is refused', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.createNextAction, {
    params: { id: '4' }, user: USERS.rb, body: { action_text: 'Anything' },
  });
  check('a disposed case takes no new next action', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.createNextAction, {
    params: { id: '3' }, user: USERS.rb, body: { action_text: 'Anything' },
  });
  check('a next action outside the caller scope is refused', res.statusCode === 403, JSON.stringify(res.body));

  res = await call(complaintCtrl.createNextAction, {
    params: { id: '1' }, user: USERS.senior, body: { action_text: 'Anything' },
  });
  check('senior management cannot add a next action', res.statusCode === 403, JSON.stringify(res.body));

  // An overdue step, so the derived flag and the dashboard counter are exercised.
  const overdueAction = await clean.query(
    `INSERT INTO case_next_actions (complaint_id, action_text, owner_id, due_date, created_by)
     VALUES (1, 'Collect the pending fee ledger', 2, CURRENT_DATE - 3, 2) RETURNING id`
  );
  const overdueId = overdueAction.rows[0].id;

  res = await call(complaintCtrl.getComplaintById, { params: { id: '1' }, user: USERS.rb });
  const listed = (res.body.next_actions || []).find((a) => a.id === overdueId);
  check('the case page lists next actions with owner and overdue flag',
    !!listed && listed.owner_name === 'RB Officer' && listed.overdue === true, JSON.stringify(listed));

  res = await call(complaintCtrl.updateNextAction, {
    params: { id: '1', actionId: String(overdueId) }, user: USERS.rb,
    body: { status: 'done', completion_note: 'Ledger received' },
  });
  check('a next action can be completed with a note',
    res.statusCode === 200 && res.body.next_action.status === 'done'
      && res.body.next_action.completion_note === 'Ledger received'
      && !!res.body.next_action.completed_at && res.body.next_action.completed_by === 2,
    JSON.stringify(res.body));

  res = await call(complaintCtrl.updateNextAction, {
    params: { id: '1', actionId: String(overdueId) }, user: USERS.rb, body: { status: 'later' },
  });
  check('an unknown next-action status is refused', res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.updateNextAction, {
    params: { id: '2', actionId: String(overdueId) }, user: USERS.admin, body: { status: 'open' },
  });
  check('a next action cannot be edited through another case', res.statusCode === 404, JSON.stringify(res.body));

  res = await call(complaintCtrl.updateNextAction, {
    params: { id: '1', actionId: String(overdueId) }, user: USERS.senior, body: { status: 'open' },
  });
  check('senior management cannot change a next action', res.statusCode === 403, JSON.stringify(res.body));

  // --------------------------------------- 6. institution response gap --
  res = await call(complaintCtrl.createInstitutionRequest, {
    params: { id: '1' }, user: USERS.rb,
    body: { subject: 'Copy of the approved fee structure', details: 'Requested from the registrar', due_date: '2026-12-18' },
  });
  check('a request to the institution is recorded internally',
    res.statusCode === 201 && res.body.request.status === 'awaiting'
      && /Nothing has been sent/.test(res.body.message || ''), JSON.stringify(res.body));
  const requestId = res.body.request && res.body.request.id;

  res = await call(complaintCtrl.updateInstitutionRequest, {
    params: { id: '1', requestId: String(requestId) }, user: USERS.rb, body: { status: 'received' },
  });
  check('a reply cannot be marked received without saying what came back',
    res.statusCode === 400, JSON.stringify(res.body));

  res = await call(complaintCtrl.updateInstitutionRequest, {
    params: { id: '1', requestId: String(requestId) }, user: USERS.rb,
    body: { status: 'received', response_summary: 'Fee structure and receipt register received', response_received_on: '2026-12-17' },
  });
  check('a reply is recorded with its date',
    res.statusCode === 200 && res.body.request.status === 'received'
      && new Date(res.body.request.response_received_on).toISOString().slice(0, 10) === '2026-12-17',
    JSON.stringify(res.body));

  res = await call(complaintCtrl.getComplaintById, { params: { id: '1' }, user: USERS.rb });
  check('the case page lists the response record',
    (res.body.institution_responses || []).length === 1
      && res.body.institution_responses[0].status === 'received', JSON.stringify(res.body.institution_responses));

  const responseHistory = await clean.query(
    "SELECT COUNT(*)::int AS n FROM action_history WHERE action_type = 'institution_response'"
  );
  check('the reply is in the case timeline', responseHistory.rows[0].n === 1, JSON.stringify(responseHistory.rows));

  // An awaiting request past its date, for the overdue paths.
  await clean.query(
    `INSERT INTO institution_response_requests (complaint_id, institution_id, subject, requested_by, requested_on, due_date)
     VALUES (1, 1, 'Faculty attendance register', 2, CURRENT_DATE - 20, CURRENT_DATE - 6)`
  );

  res = await call(complaintCtrl.updateInstitutionRequest, {
    params: { id: '1', requestId: '999999' }, user: USERS.rb, body: { status: 'closed' },
  });
  check('an unknown response record is a 404', res.statusCode === 404, JSON.stringify(res.body));

  res = await call(complaintCtrl.updateInstitutionRequest, {
    params: { id: '1', requestId: String(requestId) }, user: USERS.senior, body: { status: 'closed' },
  });
  check('senior management cannot change a response record', res.statusCode === 403, JSON.stringify(res.body));

  // One open step owned by the RB officer, so "my next actions" has a row.
  await clean.query(
    `INSERT INTO case_next_actions (complaint_id, action_text, owner_id, due_date, created_by)
     VALUES (1, 'Prepare the hearing note', 2, CURRENT_DATE + 5, 2)`
  );

  // ------------------------------------------------ 2 + 5 dashboard gap --
  res = await call(adminCtrl.getDashboardStats, { user: USERS.admin });
  const stats = res.body.stats || {};
  const rbDashboard = await call(adminCtrl.getDashboardStats, { user: USERS.rb });
  check('the dashboard reports open next actions',
    res.statusCode === 200 && typeof stats.open_next_actions === 'number' && stats.open_next_actions >= 1,
    JSON.stringify(stats));
  check('the dashboard reports institution replies still awaited',
    typeof stats.awaiting_responses === 'number' && stats.awaiting_responses >= 1
      && stats.overdue_responses >= 1, JSON.stringify(stats));
  check('the dashboard reports my own next actions',
    Array.isArray(rbDashboard.body.myNextActions) && rbDashboard.body.myNextActions.length >= 1,
    JSON.stringify(rbDashboard.body.myNextActions));
  check('the dashboard lists the awaited replies',
    Array.isArray(res.body.institutionResponses) && res.body.institutionResponses.length >= 1,
    JSON.stringify(res.body.institutionResponses));
  check('the dashboard keeps the counters it had before',
    typeof stats.total === 'number' && typeof stats.sla_breached === 'number', JSON.stringify(stats));

  // ------------------------------------------------------- 4. trend gap --
  res = await call(reportsCtrl.trendReport, { user: USERS.admin, query: { months: '12' } });
  const trend = res.body || {};
  check('trends return one bucket per month of the window',
    res.statusCode === 200 && trend.series.length === 12, JSON.stringify(trend.months));
  check('trends count cases by complaint type',
    (trend.categories || []).includes('Fee Related')
      && trend.series.some((row) => row['Fee Related'] > 0), JSON.stringify(trend.top_categories));
  check('trends total what they chart',
    trend.totals.received === trend.series.reduce((a, r) => a + r.total, 0), JSON.stringify(trend.totals));
  check('trends count disposals from the recorded status change',
    trend.totals.disposed >= 1, JSON.stringify(trend.totals));

  res = await call(reportsCtrl.trendReport, { user: USERS.regionalSouth, query: { months: '6' } });
  check('trends respect the caller scope',
    res.statusCode === 200 && res.body.totals.received <= trend.totals.received, JSON.stringify(res.body.totals));

  // ------------------------------------------------------ deadline job --
  await clean.query('DELETE FROM notifications');
  const sla = await runSlaCheck();
  check('the deadline job counts overdue next actions', sla.next_actions_overdue >= 0, JSON.stringify(sla));
  const actionNotices = await clean.query(
    "SELECT COUNT(*)::int AS n FROM notifications WHERE type = 'next_action_overdue'"
  );
  const responseNotices = await clean.query(
    "SELECT COUNT(*)::int AS n FROM notifications WHERE type = 'institution_response_overdue'"
  );
  check('the deadline job warns about overdue institution replies',
    responseNotices.rows[0].n >= 1, JSON.stringify(responseNotices.rows));
  check('the deadline job still runs the checks it had before',
    typeof sla.cases_checked === 'number' && typeof sla.overdue === 'number', JSON.stringify(sla));

  // ------------------------------------------------------------- report --
  const failed = results.filter((r) => !r.ok);
  for (const r of results) {
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : `  -> ${r.detail}`}`);
  }
  console.log(`\n${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length === 0 ? 0 : 1);
})().catch((err) => {
  console.error('SUITE ERROR', err);
  process.exit(2);
});
