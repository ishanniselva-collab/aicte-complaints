/**
 * Backend test for migration 003 and the duplicate/link endpoints.
 * Runs the real controller against pg-mem (in-memory Postgres).
 *
 *   cd server && npm i --no-save pg-mem && node test-duplicates-and-links.js
 *
 * Substitutions: pg-mem is not PostgreSQL. CREATE EXTENSION, GIN indexes and
 * partial unique indexes are stripped before loading, so the two unique
 * indexes on case_links are enforced here by the controller's own checks
 * instead of by the database. btrim, upper and similarity are registered as
 * JavaScript stand-ins.
 */
const fs = require('fs');
const path = require('path');
const { newDb } = require('pg-mem');

const HERE = __dirname;
const db = newDb();

// pg_trgm stand-in: the test only needs a deterministic 0..1 score.
db.public.registerFunction({
  name: 'similarity',
  args: ['text', 'text'],
  returns: 'double precision',
  implementation: (a, b) => {
    const x = String(a || '').toLowerCase();
    const y = String(b || '').toLowerCase();
    if (!x || !y) return 0;
    if (x === y) return 1;
    const grams = (s) => {
      const t = '  ' + s.replace(/[^a-z0-9]/g, '') + ' ';
      const out = new Set();
      for (let i = 0; i < t.length - 2; i++) out.add(t.slice(i, i + 3));
      return out;
    };
    const A = grams(x); const B = grams(y);
    let shared = 0;
    for (const g of A) if (B.has(g)) shared++;
    return A.size && B.size ? (2 * shared) / (A.size + B.size) : 0;
  },
});

db.public.registerFunction({ name: 'btrim', args: ['text'], returns: 'text', implementation: (v) => String(v == null ? '' : v).trim() });
db.public.registerFunction({ name: 'upper', args: ['text'], returns: 'text', implementation: (v) => String(v == null ? '' : v).toUpperCase() });

const schema = fs.readFileSync(path.join(HERE, 'schema.sql'), 'utf8')
  .split('\n')
  .filter((l) => !/^\s*CREATE EXTENSION/i.test(l) && !/USING GIN/i.test(l))
  .join('\n');
db.public.none(schema);

db.public.none(`
  INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES
  ('1-1', 'GOVERNMENT POLYTECHNIC', 'Guwahati, Assam', 'Eastern', 'Assam', 'Government'),
  ('1-2', 'GOVERNMENT POLYTECHNIC', 'Ahmedabad, Gujarat', 'Western', 'Gujarat', 'Government'),
  ('1-3', 'GOVERNMENT POLYTECHNIC, GUMMIDIPOONDI', 'Gummidipoondi, Tamil Nadu', 'Southern', 'Tamil Nadu', 'Government'),
  ('1-4', 'GOVERNMENT POLYTECHNIC GUWAHATI', 'Guwahati, Assam', 'Eastern', 'Assam', 'Government');
  INSERT INTO users (name, email, password, role, bureau_cell, region) VALUES
  ('Admin', 'admin@aicte.in', 'x', 'admin', NULL, NULL),
  ('RB Officer', 'rb@aicte.in', 'x', 'rb_officer', 'RB', 'South'),
  ('PGRC Officer', 'pgrc@aicte.in', 'x', 'pgrc_officer', 'PGRC', 'Northern'),
  ('Senior', 'senior@aicte.in', 'x', 'senior_management', NULL, NULL);
  INSERT INTO complaints (case_id, institution_id, date_of_receipt, category, assigned_bureau, assigned_officer) VALUES
  ('CASE-A', 1, '2026-11-01', 'Fee Related', 'RB', 2),
  ('CASE-B', 1, '2026-11-02', 'Infrastructure', 'RB', 2),
  ('CASE-C', 1, '2026-11-03', 'Fee Related', 'PGRC', 3);
`);
let migration = fs.readFileSync(path.join(HERE, 'migrations', '004_duplicate_review_and_case_links.sql'), 'utf8');
// pg-mem does not model partial indexes (WHERE on an index).
migration = migration.replace(/CREATE UNIQUE INDEX[^;]*WHERE is_active;/g, '');
db.public.none(migration);



const { Pool } = db.adapters.createPg();
const pool = new Pool();

// Point the controller's own ../config/db at the in-memory database without
// touching the file on disk.
const dbModulePath = require.resolve(path.join(HERE, 'config', 'db.js'));
require.cache[dbModulePath] = {
  id: dbModulePath,
  filename: dbModulePath,
  loaded: true,
  exports: {
    connect: (...a) => pool.connect(...a),
    query: (...a) => pool.query(...a),
    end: async () => {},
  },
};

const ctrl = require(path.join(HERE, 'controllers', 'complaintController.js'));

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });

function mockRes() {
  const res = { statusCode: 200, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
}

const call = async (fn, req) => {
  const res = mockRes();
  await fn(req, res);
  return res;
};

const users = { admin: { id: 1, role: 'admin' }, rb: { id: 2, role: 'rb_officer', bureau_cell: 'RB' }, pgrc: { id: 3, role: 'pgrc_officer', bureau_cell: 'PGRC' }, senior: { id: 4, role: 'senior_management' } };

(async () => {
  // migration effects
  const regions = await pool.query('SELECT region FROM users WHERE role = $1', ['rb_officer']);
  check('migration leaves the officer region untouched', regions.rows[0].region === 'South', JSON.stringify(regions.rows));

  // duplicate candidates
  let res = await call(ctrl.getInstitutionDuplicateCandidates, { params: { id: '1' }, user: users.admin });
  check('candidate list returns similar institutions', res.statusCode === 200 && res.body.candidates.length >= 1, JSON.stringify(res.body && res.body.candidates && res.body.candidates.length));
  check('candidate carries same_state flag', res.body.candidates.every((c) => typeof c.same_state === 'boolean'), 'missing flag');
  check('same-state pair sorts before a different-state one', res.body.candidates[0].same_state === true, JSON.stringify(res.body.candidates.map((c) => [c.name, c.same_state])));

  // review
  res = await call(ctrl.reviewInstitutionDuplicate, { params: { id: '1' }, user: users.admin, body: { other_institution_id: 2, status: 'confirmed_distinct', note: 'different states' } });
  check('review saves confirmed_distinct', res.statusCode === 200 && res.body.review.status === 'confirmed_distinct', JSON.stringify(res.body));
  res = await call(ctrl.reviewInstitutionDuplicate, { params: { id: '2' }, user: users.admin, body: { other_institution_id: 1, status: 'confirmed_same' } });
  check('review upserts the same pair the other way round', res.statusCode === 200 && res.body.review.status === 'confirmed_same', JSON.stringify(res.body.review && res.body.review.status));
  const pairRows = await pool.query('SELECT COUNT(*)::int AS n FROM institution_duplicate_candidates');
  check('pair stored once, not twice', pairRows.rows[0].n === 1, JSON.stringify(pairRows.rows[0]));
  const audit1 = await pool.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action LIKE 'institution_duplicate_%'");
  check('both reviews audited', audit1.rows[0].n === 2, JSON.stringify(audit1.rows[0]));

  res = await call(ctrl.reviewInstitutionDuplicate, { params: { id: '1' }, user: users.senior, body: { other_institution_id: 2, status: 'confirmed_same' } });
  check('senior management cannot review (read-only)', res.statusCode === 403, String(res.statusCode));
  res = await call(ctrl.reviewInstitutionDuplicate, { params: { id: '1' }, user: users.admin, body: { other_institution_id: 1, status: 'confirmed_same' } });
  check('self-comparison rejected', res.statusCode === 400, String(res.statusCode));
  res = await call(ctrl.reviewInstitutionDuplicate, { params: { id: '1' }, user: users.admin, body: { other_institution_id: 2, status: 'maybe' } });
  check('bad status rejected', res.statusCode === 400, String(res.statusCode));

  // linking
  res = await call(ctrl.linkCaseToLead, { params: { id: '1' }, user: users.rb, body: { lead_complaint_id: 2, note: 'same grievance' } });
  check('link created', res.statusCode === 201 && res.body.link.complaint_id === 1, JSON.stringify(res.body));
  const hist = await pool.query("SELECT action_type FROM action_history WHERE action_type IN ('linked','lead_for') ORDER BY action_type");
  check('action history written on both cases', hist.rows.length === 2, JSON.stringify(hist.rows));
  const audit2 = await pool.query("SELECT COUNT(*)::int AS n FROM audit_log WHERE action = 'case_linked'");
  check('link audited', audit2.rows[0].n === 1, JSON.stringify(audit2.rows[0]));

  res = await call(ctrl.linkCaseToLead, { params: { id: '1' }, user: users.rb, body: { lead_complaint_id: 2 } });
  check('second link on the same case rejected', res.statusCode === 409, String(res.statusCode));
  res = await call(ctrl.linkCaseToLead, { params: { id: '2' }, user: users.rb, body: { lead_complaint_id: 1 } });
  check('chain rejected', res.statusCode === 409, String(res.statusCode));
  res = await call(ctrl.linkCaseToLead, { params: { id: '2' }, user: users.rb, body: { lead_complaint_id: 2 } });
  check('self link rejected', res.statusCode === 400, String(res.statusCode));
  res = await call(ctrl.linkCaseToLead, { params: { id: '3' }, user: users.pgrc, body: { lead_case_id: 'CASE-A' } });
  check('cross-scope link rejected', res.statusCode === 403, String(res.statusCode));
  res = await call(ctrl.linkCaseToLead, { params: { id: '2' }, user: users.rb, body: { lead_case_id: 'CASE-NOPE' } });
  check('unknown case id rejected', res.statusCode === 404, String(res.statusCode));
  res = await call(ctrl.linkCaseToLead, { params: { id: '2' }, user: users.senior, body: { lead_complaint_id: 1 } });
  check('senior management cannot link (read-only)', res.statusCode === 403, String(res.statusCode));

  // visibility
  res = await call(ctrl.getCaseLinks, { params: { id: '1' }, user: users.rb });
  check('child case shows its lead', res.statusCode === 200 && res.body.lead && res.body.lead.case_id === 'CASE-B', JSON.stringify(res.body));
  res = await call(ctrl.getCaseLinks, { params: { id: '2' }, user: users.rb });
  check('lead case lists its linked cases', res.body.linked_cases.length === 1 && res.body.linked_cases[0].case_id === 'CASE-A', JSON.stringify(res.body.linked_cases));
  res = await call(ctrl.getCaseLinks, { params: { id: '1' }, user: users.pgrc });
  check('out-of-scope caller gets 403', res.statusCode === 403, String(res.statusCode));

  // unlink then relink
  res = await call(ctrl.unlinkCase, { params: { id: '1' }, user: users.rb });
  check('unlink succeeds', res.statusCode === 200, JSON.stringify(res.body));
  const inactive = await pool.query('SELECT is_active FROM case_links WHERE complaint_id = 1');
  check('link row kept but inactive', inactive.rows[0].is_active === false, JSON.stringify(inactive.rows));
  res = await call(ctrl.linkCaseToLead, { params: { id: '1' }, user: users.rb, body: { lead_complaint_id: 2 } });
  check('case can be relinked after unlink', res.statusCode === 201, JSON.stringify(res.body));
  res = await call(ctrl.unlinkCase, { params: { id: '3' }, user: users.pgrc });
  check('unlink on an unlinked case is 404', res.statusCode === 404, String(res.statusCode));

  // complaints untouched
  const complaints = await pool.query('SELECT COUNT(*)::int AS n FROM complaints');
  check('no complaint was merged or deleted', complaints.rows[0].n === 3, JSON.stringify(complaints.rows[0]));

  const failed = results.filter((r) => !r.ok);
  console.log('\n===== TEST SUMMARY =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  -> ' + r.detail}`);
  console.log(`${results.length - failed.length}/${results.length} passed`);
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('HARNESS ERROR', err);
  process.exit(2);
});
