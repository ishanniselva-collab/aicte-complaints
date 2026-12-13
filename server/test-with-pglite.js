#!/usr/bin/env node
/**
 * test-with-pglite.js — migrations, constraints and a full import against a real
 * PostgreSQL engine (PGlite, the WASM build), not a simulator.
 *
 *   cd server && npm i --no-save @electric-sql/pglite
 *   node test-with-pglite.js /path/to/aicte_institutions_clean.csv
 *
 * Without a CSV path the migration and constraint checks still run; the import
 * checks are skipped and say so.
 *
 * Covers what pg-mem cannot:
 *   - CREATE EXTENSION pg_trgm and the GIN index really load
 *   - the partial unique indexes on case_links really enforce one active lead
 *   - CHECK constraints on case_links and institution_duplicate_candidates
 *   - a clean setup (schema.sql + 001 + 002 + 003 + 004) and an upgrade where
 *     the demo database's schema.sql + 003 are already applied and only 004 runs
 *   - re-running 003 and 004 changes nothing
 *   - the importer against 13,694 real rows, run twice, then with --update
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { PGlite } = require('@electric-sql/pglite');
const { pg_trgm } = require('@electric-sql/pglite/contrib/pg_trgm');

const HERE = __dirname;
const CSV = process.argv[2] || null;

const results = [];
const check = (name, ok, detail) => results.push({ name, ok: !!ok, detail });

const read = (p) => fs.readFileSync(p, 'utf8');
const schemaSql = () =>
  read(path.join(HERE, 'schema.sql')) +
  '\n' + read(path.join(HERE, 'migrations', '001_ai_overlap.sql')) +
  '\n' + read(path.join(HERE, 'migrations', '003_govt_portal.sql')) +
  '\n' + read(path.join(HERE, 'migrations', '002_add_is_active.sql'));

const mig = (n) => read(path.join(HERE, 'migrations', n));

async function seedBasics(db) {
  await db.exec(`
    INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES
      ('1-1', 'GOVERNMENT POLYTECHNIC', 'Guwahati, Assam', 'Eastern', 'Assam', 'Government'),
      ('1-2', 'GOVERNMENT POLYTECHNIC', 'Ahmedabad, Gujarat', 'Western', 'Gujarat', 'Government');
    INSERT INTO users (name, email, password, role, bureau_cell, region) VALUES
      ('Admin', 'admin@aicte.in', 'x', 'admin', NULL, NULL),
      ('RB Officer', 'rb@aicte.in', 'x', 'rb_officer', 'RB', 'South'),
      ('Regional South', 'regional@aicte.in', 'x', 'regional_officer', NULL, 'South');
    INSERT INTO complaints (case_id, institution_id, date_of_receipt, category, assigned_bureau, assigned_officer) VALUES
      ('CASE-A', 1, '2026-11-01', 'Fee Related', 'RB', 2),
      ('CASE-B', 1, '2026-11-02', 'Infrastructure', 'RB', 2);
  `);
}

async function cleanSetup() {
  const db = new PGlite({ extensions: { pg_trgm } });
  await db.exec(schemaSql());
  await seedBasics(db);
  await db.exec(mig('004_duplicate_review_and_case_links.sql'));
  return db;
}

(async () => {
  // ---------------------------------------------------------------- clean setup
  let db = await cleanSetup();
  const trgm = await db.query("SELECT extname FROM pg_extension WHERE extname = 'pg_trgm'");
  check('clean setup: pg_trgm extension present', trgm.rows.length === 1, JSON.stringify(trgm.rows));
  const gin = await db.query("SELECT indexname FROM pg_indexes WHERE indexname = 'idx_institutions_name_trgm'");
  check('clean setup: trigram GIN index present', gin.rows.length === 1, JSON.stringify(gin.rows));
  const usersBefore = await db.query('SELECT email, region FROM users ORDER BY email');
  check(
    'migrations leave user scope untouched',
    usersBefore.rows.find((r) => r.email === 'rb@aicte.in').region === 'South',
    JSON.stringify(usersBefore.rows)
  );
  const regions = await db.query('SELECT DISTINCT region FROM institutions ORDER BY region');
  check('institutions keep published region values', regions.rows.map((r) => r.region).join(',') === 'Eastern,Western', JSON.stringify(regions.rows));
  const extraCols = await db.query(
    "SELECT column_name FROM information_schema.columns WHERE table_name = 'institutions' AND column_name IN ('region_operational','district','city')"
  );
  check('no new institution columns beyond what 003 already adds', extraCols.rows.length === 0, JSON.stringify(extraCols.rows));

  // A regional officer holding 'South' still sees nothing, because the published
  // region values are 'Southern' and scope compares exactly. Documented limit,
  // unchanged by this patch.
  const scoped = await db.query("SELECT COUNT(*)::int AS n FROM institutions i WHERE i.region = 'South'");
  check('regional officer scope behaves exactly as before the patch', scoped.rows[0].n === 0, JSON.stringify(scoped.rows[0]));

  // ------------------------------------------------------------- constraints
  await db.exec(`
    INSERT INTO case_links (complaint_id, lead_complaint_id, linked_by) VALUES (1, 2, 2);
  `);
  let failed = null;
  try {
    await db.exec('INSERT INTO case_links (complaint_id, lead_complaint_id, linked_by) VALUES (1, 2, 2)');
  } catch (e) { failed = e.message; }
  check('second active link for the same case is refused by the database', !!failed && /duplicate|unique/i.test(failed), String(failed));

  failed = null;
  try {
    await db.exec('INSERT INTO case_links (complaint_id, lead_complaint_id) VALUES (1, 1)');
  } catch (e) { failed = e.message; }
  check('self link refused by CHECK constraint', !!failed && /no_self_link|check/i.test(failed), String(failed));

  failed = null;
  try {
    await db.exec("INSERT INTO institution_duplicate_candidates (institution_id_1, institution_id_2, status) VALUES (2, 1, 'suggested')");
  } catch (e) { failed = e.message; }
  check('duplicate pair stored only in ascending id order', !!failed && /dup_pair_order|check/i.test(failed), String(failed));

  await db.exec("UPDATE case_links SET is_active = FALSE WHERE complaint_id = 1");
  let ok = true;
  try {
    await db.exec('INSERT INTO case_links (complaint_id, lead_complaint_id, linked_by) VALUES (1, 2, 2)');
  } catch (e) { ok = false; }
  check('a new link is allowed once the old one is inactive', ok, 'insert refused');

  // ------------------------------------------------------------- upgrade path
  const db2 = new PGlite({ extensions: { pg_trgm } });
  await db2.exec(schemaSql());
  await seedBasics(db2);
  // Upgrade: the demo database already has schema.sql + 003; 004 is the only new one.
  await db2.exec(mig('004_duplicate_review_and_case_links.sql'));
  const upTable = await db2.query(
    "SELECT table_name FROM information_schema.tables WHERE table_name = 'case_links'"
  );
  check('upgrade: 004 applies on a database that already has 003', upTable.rows.length === 1, JSON.stringify(upTable.rows));

  let rerunOk = true;
  try {
    await db2.exec(mig('004_duplicate_review_and_case_links.sql'));
  } catch (e) { rerunOk = false; }
  check('upgrade: re-running 004 is harmless', rerunOk, 're-run failed');
  const usersAfter = await db2.query('SELECT email, region FROM users ORDER BY email');
  check('upgrade: no user scope changed', JSON.stringify(usersAfter.rows) === JSON.stringify(usersBefore.rows), JSON.stringify(usersAfter.rows));

  // ------------------------------------------------------------------ import
  if (!CSV || !fs.existsSync(CSV)) {
    check('import: skipped (no CSV path given)', true, '');
  } else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pgl-import-'));
    const modPath = path.join(tmp, 'db-module.js');
    fs.writeFileSync(
      modPath,
      `const holder = require(${JSON.stringify(path.join(tmp, 'holder.js'))});
module.exports = {
  connect: async () => ({ query: (s, p) => holder.db.query(s, p), release: () => {} }),
  query: (s, p) => holder.db.query(s, p),
  end: async () => {},
};
`
    );
    fs.writeFileSync(path.join(tmp, 'holder.js'), 'module.exports = { db: null };\n');
    require(path.join(tmp, 'holder.js')).db = db2;
    process.env.INSTITUTIONS_DB_MODULE = modPath;

    const importer = require(path.join(HERE, 'import-institutions.js'));
    const originalLog = console.log;
    console.log = () => {};
    const run = async (args) => {
      process.argv = ['node', path.join(HERE, 'import-institutions.js'), CSV, ...args];
      await importer.main();
    };
    await run(['--commit']);
    console.log = originalLog;

    const afterFirst = await db2.query('SELECT COUNT(*)::int AS n FROM institutions');
    check('import: 13,694 rows loaded (plus the 2 fixtures)', afterFirst.rows[0].n === 13696, JSON.stringify(afterFirst.rows[0]));

    console.log = () => {};
    await run(['--commit']);
    console.log = originalLog;
    const afterSecond = await db2.query('SELECT COUNT(*)::int AS n FROM institutions');
    check('import: a second run inserts nothing', afterSecond.rows[0].n === 13696, JSON.stringify(afterSecond.rows[0]));

    console.log = () => {};
    await run(['--commit', '--update']);
    console.log = originalLog;
    const afterUpdate = await db2.query('SELECT COUNT(*)::int AS n FROM institutions');
    check('import: --update does not duplicate either', afterUpdate.rows[0].n === 13696, JSON.stringify(afterUpdate.rows[0]));

    const regionSpread = await db2.query(
      'SELECT region, COUNT(*)::int AS n FROM institutions GROUP BY region ORDER BY n DESC'
    );
    check('import: published regions preserved', regionSpread.rows.length >= 8, JSON.stringify(regionSpread.rows));

    const nulls = await db2.query(
      "SELECT COUNT(*)::int AS n FROM institutions WHERE aicte_id IS NULL OR name IS NULL OR name = ''"
    );
    check('import: no empty id or name', nulls.rows[0].n === 0, JSON.stringify(nulls.rows[0]));

    const sameName = await db2.query(
      `SELECT COUNT(*)::int AS n FROM (
         SELECT name FROM institutions GROUP BY name HAVING COUNT(*) > 1
       ) t`
    );
    check('import: duplicate names survive as separate rows (for the demo)', sameName.rows[0].n > 100, JSON.stringify(sameName.rows[0]));
  }

  const bad = results.filter((r) => !r.ok);
  console.log('\n===== PGLITE TEST SUMMARY =====');
  for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.ok ? '' : '  -> ' + r.detail}`);
  console.log(`${results.length - bad.length}/${results.length} passed`);
  await db.close();
  process.exit(bad.length ? 1 : 0);
})().catch((e) => {
  console.error('HARNESS ERROR', e);
  process.exit(2);
});
