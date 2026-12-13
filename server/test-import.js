#!/usr/bin/env node
/**
 * test-import.js — write-path test for import-institutions.js without a database server.
 *
 * Loads ../schema.sql into pg-mem (in-memory Postgres), seeds the same five
 * institutions and ten complaints seed.js creates, then runs the real importer
 * with --commit and checks the result.
 *
 *   cd server && npm i --no-save pg-mem && node test-import.js
 *
 * pg-mem does not model CREATE EXTENSION pg_trgm or GIN indexes, so those two
 * lines are stripped before loading. Everything else is the branch's real schema.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newDb } = require('pg-mem');

const HERE = __dirname;
const SCHEMA = path.join(HERE, 'schema.sql');
const IMPORTER = path.join(HERE, 'import-institutions.js');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'inst-import-test-'));

const holderPath = path.join(TMP, 'holder.js');
const dbModulePath = path.join(TMP, 'db-module.js');
fs.writeFileSync(holderPath, 'module.exports = { inner: null };\n');
fs.writeFileSync(
  dbModulePath,
  `const holder = require(${JSON.stringify(holderPath)});
module.exports = {
  connect: (...a) => holder.inner.connect(...a),
  query: (...a) => holder.inner.query(...a),
  end: async () => {},
};
`
);
const holder = require(holderPath);

const db = newDb();
const schema = fs
  .readFileSync(SCHEMA, 'utf8')
  .split('\n')
  .filter((l) => !/^\s*CREATE EXTENSION/i.test(l) && !/USING GIN/i.test(l))
  .join('\n');
db.public.none(schema);

db.public.none(`
  INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES
  ('1-123456789', 'St. Joseph''s College of Engineering', 'Chennai, Tamil Nadu', 'South', 'Tamil Nadu', 'Engineering'),
  ('1-987654321', 'Narsee Monjee Institute of Management Studies', 'Delhi, NCR', 'North', 'Delhi', 'Management'),
  ('1-456789123', 'Veermata Jijabai Technological Institute', 'Mumbai, Maharashtra', 'West', 'Maharashtra', 'Engineering'),
  ('1-321654987', 'RV College of Engineering', 'Bengaluru, Karnataka', 'South', 'Karnataka', 'Engineering'),
  ('1-654321789', 'Indian Institute of Engineering Science and Technology', 'Kolkata, West Bengal', 'East', 'West Bengal', 'Science');
  INSERT INTO users (name, email, password, role, bureau_cell, region) VALUES
  ('System Admin', 'admin@aicte.in', 'x', 'admin', NULL, NULL),
  ('Rajesh Kumar', 'rb.officer@aicte.in', 'x', 'rb_officer', 'RB', 'South');
  INSERT INTO complaints (case_id, institution_id, date_of_receipt, category, assigned_bureau, assigned_officer) VALUES
  ('CASE-1', 1, '2026-11-01', 'Fee Refund', 'PGRC', 1),
  ('CASE-2', 1, '2026-11-02', 'Faculty Issues', 'RB', 2),
  ('CASE-3', 2, '2026-11-03', 'Infrastructure', 'Approval Bureau', 2),
  ('CASE-4', 2, '2026-11-04', 'Accreditation', 'RB', 2),
  ('CASE-5', 3, '2026-11-05', 'Fee Refund', 'PGRC', 1),
  ('CASE-6', 3, '2026-11-06', 'Admission', 'RB', 2),
  ('CASE-7', 4, '2026-11-07', 'Placement', 'Academic Bureau', 2),
  ('CASE-8', 4, '2026-11-08', 'Examination', 'PGRC', 1),
  ('CASE-9', 5, '2026-11-09', 'Infrastructure', 'Approval Bureau', 2),
  ('CASE-10', 5, '2026-11-10', 'Faculty Issues', 'PGRC', 1);
`);

const { Pool } = db.adapters.createPg();
const pool = new Pool();
holder.inner = pool;
process.env.INSTITUTIONS_DB_MODULE = dbModulePath;
const importer = require(IMPORTER);

const csv = (name, body) => {
  const p = path.join(TMP, name);
  fs.writeFileSync(p, body);
  return p;
};

const main = path.join(TMP, 'main.csv');
fs.writeFileSync(
  main,
  [
    'aicte_permanent_id,institution_name,address,city,state,institution_type',
    '1-123456789,"GOVERNMENT POLYTECHNIC, GUMMIDIPOONDI",,Gummidipoondi,Tamil Nadu,ENGINEERING',
    '1-123456789,"GOVERNMENT POLYTECHNIC, GUMMIDIPOONDI",,Gummidipoondi,Tamil Nadu,ENGINEERING',
    '1-987654321,"CENTRAL INSTITUTE OF PETROCHEMICALS ENGINEERING & TECHNOLOGY","Guwahati, Assam",Guwahati,Assam,ENGINEERING',
    '1-987654322,"CENTRAL INSTITUTE OF PETROCHEMICALS ENGINEERING & TECHNOLOGY","Ahmedabad, Gujarat",Ahmedabad,Gujarat,Engineering',
    '2-111111111,"ADITYA DEGREE COLLEGE",,Rajahmundry,Andhra Pradesh,MANAGEMENT',
    '2-222222222,"Some Institute",,Port Blair,Andaman and Nicobar Islands,Other',
    '2-333333333,"Weird State College",,Atlantis,Other',
    ',No Id College,,Chennai,Tamil Nadu,Engineering',
    '2-444444444,,,Chennai,Tamil Nadu,Engineering',
  ].join('\n')
);

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });
const q = (sql, params) => pool.query(sql, params);

async function snapshot() {
  const inst = await q('SELECT COUNT(*)::int AS n FROM institutions');
  const cmp = await q('SELECT COUNT(*)::int AS n FROM complaints');
  const linked = await q(`SELECT i.aicte_id, COUNT(c.id)::int AS n
                          FROM institutions i JOIN complaints c ON c.institution_id = i.id
                          GROUP BY i.aicte_id ORDER BY i.aicte_id`);
  return {
    institutions: inst.rows[0].n,
    complaints: cmp.rows[0].n,
    linked: linked.rows.map((r) => r.aicte_id + ':' + r.n).join(','),
  };
}

(async () => {
  const before = await snapshot();
  check('baseline 5 institutions / 10 complaints', before.institutions === 5 && before.complaints === 10, JSON.stringify(before));

  process.argv = ['node', IMPORTER, main, '--commit'];
  await importer.main();
  const after = await snapshot();
  check('4 new rows inserted, 2 existing ids left alone', after.institutions === 9, JSON.stringify(after));
  check('complaints still bound to the seeded institutions', after.complaints === 10 && after.linked === before.linked, after.linked);

  process.argv = ['node', IMPORTER, main, '--commit'];
  await importer.main();
  const again = await snapshot();
  check('second run inserts nothing (idempotent)', again.institutions === 9, JSON.stringify(again));

  process.argv = ['node', IMPORTER, main, '--commit', '--update'];
  await importer.main();
  const updated = await q(`SELECT name, region FROM institutions WHERE aicte_id = '1-123456789'`);
  check('--update rewrites an existing row', updated.rows[0] && updated.rows[0].name === 'GOVERNMENT POLYTECHNIC, GUMMIDIPOONDI', JSON.stringify(updated.rows[0]));
  const afterUpdate = await snapshot();
  check('complaints untouched by --update', afterUpdate.linked === before.linked, afterUpdate.linked);

  const dup = await q(`SELECT COUNT(*)::int AS n FROM institutions WHERE aicte_id = '1-123456789'`);
  check('duplicate id inside the file collapsed', dup.rows[0].n === 1, JSON.stringify(dup.rows[0]));

  const skipped = await q(`SELECT COUNT(*)::int AS n FROM institutions WHERE name = '' OR name IS NULL`);
  check('rows with empty id/name skipped', skipped.rows[0].n === 0, JSON.stringify(skipped.rows[0]));

  const regions = await q('SELECT region, COUNT(*)::int AS n FROM institutions GROUP BY region ORDER BY region');
  check('regions derived where the file has none', regions.rows.length >= 3, JSON.stringify(regions.rows));

  const supplied = csv('supplied-region.csv', 'aicte_permanent_id,name,state,region\n9-1,Alpha College,Tamil Nadu,Northern Region\n');
  process.argv = ['node', IMPORTER, supplied, '--commit'];
  await importer.main();
  const kept = await q(`SELECT region FROM institutions WHERE aicte_id = '9-1'`);
  check('supplied region kept verbatim', kept.rows[0] && kept.rows[0].region === 'Northern Region', JSON.stringify(kept.rows[0]));

  const failed = results.filter((r) => !r.ok);
  console.log('\n===== TEST SUMMARY =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  -> ' + r.detail}`);
  console.log(`${results.length - failed.length}/${results.length} passed`);
  fs.rmSync(TMP, { recursive: true, force: true });
  process.exit(failed.length ? 1 : 0);
})().catch((err) => {
  console.error('HARNESS ERROR', err);
  process.exit(2);
});
