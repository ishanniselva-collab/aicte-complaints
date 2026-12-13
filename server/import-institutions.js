#!/usr/bin/env node
/**
 * import-institutions.js — load AICTE institution data into the `institutions`
 * table of the complaint dashboard (feat/government-portal-redesign schema).
 *
 * Target columns (server/schema.sql):
 *   aicte_id  VARCHAR(100) UNIQUE NOT NULL   <- CSV permanent / AICTE id
 *   name      VARCHAR(255) NOT NULL
 *   address   TEXT
 *   region    VARCHAR(100)
 *   state     VARCHAR(100)
 *   type      VARCHAR(100)
 *
 * Default is a DRY RUN: it parses, maps and reports but writes nothing and does
 * not even load the database driver. Add --commit to write.
 *
 * Usage:
 *   node import-institutions.js <file.csv>                 # dry run
 *   node import-institutions.js <file.csv> --commit        # write
 *   node import-institutions.js <file.csv> --commit --update   # also refresh existing rows
 *   node import-institutions.js <file.csv> --limit 445     # only first N rows
 *   node import-institutions.js <file.csv> --region-vocab long
 *   node import-institutions.js <file.csv> --normalize-region   # rewrite CSV region values into the chosen vocabulary
 *
 * Flags:
 *   --commit             actually insert (otherwise dry run)
 *   --update             on conflict update the row (default: leave existing rows alone)
 *   --limit N            stop after N data rows (trial run)
 *   --normalize-region   map region values supplied by the CSV into the chosen vocabulary
 *                       (default: a region that comes with the data is kept verbatim)
 *   --region-vocab short|long   'short' (default) = North/South/East/West/Central,
 *                               matching the seeded officers and seed.js; 'long' = the
 *                               client's "Southern Region" style labels.
 *
 * Exit codes: 0 ok, 1 bad input / schema mismatch, 2 database error.
 */

const fs = require('fs');
const path = require('path');

const REGION_LONG_TO_SHORT = {
  'northern region': 'North',
  'north region': 'North',
  'north': 'North',
  'north-west region': 'North',
  'north west region': 'North',
  'northwest region': 'North',
  'southern region': 'South',
  'south region': 'South',
  'south': 'South',
  'south-west region': 'South',
  'south west region': 'South',
  'southwest region': 'South',
  'western region': 'West',
  'west region': 'West',
  'west': 'West',
  'eastern region': 'East',
  'east region': 'East',
  'east': 'East',
  'central region': 'Central',
  'central': 'Central',
};

const REGION_SHORT_TO_LONG = {
  North: 'Northern Region',
  South: 'Southern Region',
  West: 'Western Region',
  East: 'Eastern Region',
  Central: 'Central Region',
};

// AICTE's five-region grouping applied to states and union territories.
// This is derived from the state, not read from AICTE per institution.
const STATE_REGION = {
  'andhra pradesh': 'South', 'arunachal pradesh': 'East', 'assam': 'East',
  'bihar': 'East', 'chhattisgarh': 'Central', 'goa': 'West', 'gujarat': 'West',
  'haryana': 'North', 'himachal pradesh': 'North', 'jharkhand': 'East',
  'karnataka': 'South', 'kerala': 'South', 'madhya pradesh': 'Central',
  'maharashtra': 'West', 'manipur': 'East', 'meghalaya': 'East', 'mizoram': 'East',
  'nagaland': 'East', 'odisha': 'East', 'orissa': 'East', 'punjab': 'North',
  'rajasthan': 'North', 'sikkim': 'East', 'tamil nadu': 'South', 'telangana': 'South',
  'tripura': 'East', 'uttar pradesh': 'Central', 'uttarakhand': 'North',
  'west bengal': 'East',
  // union territories
  'andaman and nicobar islands': 'East', 'chandigarh': 'North',
  'dadra and nagar haveli and daman and diu': 'West', 'daman and diu': 'West',
  'dadra and nagar haveli': 'West', 'delhi': 'North', 'nct of delhi': 'North',
  'jammu and kashmir': 'North', 'ladakh': 'North', 'lakshadweep': 'South',
  'puducherry': 'South', 'pondicherry': 'South',
};

const LIMITS = { aicte_id: 100, name: 255, region: 100, state: 100, type: 100 };

/* ------------------------------------------------------------------ helpers */

function normalizeHeader(h) {
  return String(h || '').replace(/^\uFEFF/, '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
}

function parseCsv(text) {
  // RFC4180-ish: quoted fields, escaped quotes, embedded commas and newlines.
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else { inQuotes = false; }
      } else field += c;
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field); field = '';
    } else if (c === '\n') {
      row.push(field); field = '';
      rows.push(row); row = [];
    } else if (c === '\r') {
      // skip; \r\n handled by the \n branch
    } else field += c;
  }
  if (field.length > 0 || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((v) => String(v).trim() !== ''));
}

function pickHeader(headers, candidates) {
  for (const cand of candidates) if (headers.includes(cand)) return cand;
  for (const cand of candidates) {
    const hit = headers.find((h) => h.includes(cand));
    if (hit) return hit;
  }
  return null;
}

function clean(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
}

function cut(value, limit, field, warn) {
  if (value.length <= limit) return value;
  warn(`${field} truncated from ${value.length} to ${limit} chars: "${value.slice(0, 60)}..."`);
  return value.slice(0, limit);
}

function titleCaseType(v) {
  const t = clean(v);
  if (!t) return '';
  const upper = t.toUpperCase();
  const aliases = {
    'ENGINEERING': 'Engineering', 'MANAGEMENT': 'Management', 'ARCHITECTURE': 'Architecture',
    'PHARMACY': 'Pharmacy', 'HOTEL MANAGEMENT AND CATERING TECHNOLOGY': 'Hotel Management',
    'HOTEL MANAGEMENT': 'Hotel Management', 'APPLIED ARTS AND CRAFTS': 'Applied Arts',
    'APPLIED ARTS': 'Applied Arts', 'MCA': 'MCA', 'MBA': 'MBA', 'POLYTECHNIC': 'Polytechnic',
  };
  if (aliases[upper]) return aliases[upper];
  return t.toLowerCase().replace(/\b\w/g, (m) => m.toUpperCase());
}

function deriveRegion(state, csvRegion, vocab, normalizeCsvRegion) {
  const provided = clean(csvRegion);
  // A region value that came with the source data is kept exactly as supplied.
  // The mapping below only runs when asked for (--normalize-region) or when the
  // file has no region at all and it has to be derived from the state.
  if (provided && !normalizeCsvRegion) return { region: provided, source: 'csv (as supplied)' };

  let region = '';
  if (provided) {
    const key = provided.toLowerCase();
    region = REGION_LONG_TO_SHORT[key] || (REGION_SHORT_TO_LONG[clean(provided)] ? clean(provided) : '');
    if (!region) {
      const guess = Object.keys(REGION_LONG_TO_SHORT).find((k) => key.startsWith(k.split(' ')[0]));
      if (guess) region = REGION_LONG_TO_SHORT[guess];
    }
  }
  if (!region && state) region = STATE_REGION[clean(state).toLowerCase()] || '';
  if (!region) return { region: '', source: 'none' };

  const source = provided ? 'csv (normalised)' : 'derived from state';
  if (vocab === 'long') return { region: REGION_SHORT_TO_LONG[region] || region, source };
  return { region, source };
}

/* -------------------------------------------------------------------- main */

function main() {
  const argv = process.argv.slice(2);
  const flags = new Set(argv.filter((a) => a.startsWith('--')));
  const positional = argv.filter((a) => !a.startsWith('--'));
  const csvPath = positional[0];
  const limitIdx = argv.indexOf('--limit');
  const limit = limitIdx >= 0 ? parseInt(argv[limitIdx + 1], 10) : null;
  const vocabIdx = argv.indexOf('--region-vocab');
  const vocab = vocabIdx >= 0 ? argv[vocabIdx + 1] : 'short';
  const normalizeRegion = flags.has('--normalize-region');
  const commit = flags.has('--commit');
  const update = flags.has('--update');

  if (!csvPath) {
    console.error('Usage: node import-institutions.js <file.csv> [--commit] [--update] [--limit N] [--region-vocab short|long] [--normalize-region]');
    process.exit(1);
  }
  if (!fs.existsSync(csvPath)) {
    console.error(`CSV not found: ${csvPath}`);
    process.exit(1);
  }

  const warnings = [];
  const warn = (m) => { if (warnings.length < 40) warnings.push(m); };

  const raw = fs.readFileSync(csvPath, 'utf8');
  const rows = parseCsv(raw);
  if (rows.length < 2) {
    console.error('CSV has no data rows.');
    if (raw.includes('\t')) console.error('This file looks tab-separated. Export it as comma-separated (CSV) first.');
    else if (raw.split('\n')[0].split(';').length > 3) console.error('This file looks semicolon-separated. Export it as comma-separated (CSV) first.');
    else console.error('First line seen: ' + raw.split('\n')[0].slice(0, 200));
    process.exit(1);
  }

  const headers = rows[0].map(normalizeHeader);
  const idCol = pickHeader(headers, ['aicte_permanent_id', 'permanent_id', 'aicte_id', 'permanentid', 'aicteid', 'institution_id']);
  const nameCol = pickHeader(headers, ['institution_name', 'name', 'institute_name', 'college_name']);
  const addressCol = pickHeader(headers, ['address', 'full_address', 'institution_address', 'location']);
  const stateCol = pickHeader(headers, ['state', 'state_name']);
  const regionCol = pickHeader(headers, ['region', 'region_name', 'zone']);
  const typeCol = pickHeader(headers, ['institution_type', 'type', 'college_type']);
  const cityCol = pickHeader(headers, ['city', 'district', 'city_name', 'district_name']);
  const pinCol = pickHeader(headers, ['pincode', 'pin_code', 'postal_code']);

  const missing = [];
  if (!idCol) missing.push('an AICTE permanent ID column (aicte_permanent_id / permanent_id / aicte_id)');
  if (!nameCol) missing.push('an institution name column (institution_name / name)');
  if (!stateCol) missing.push('a state column (state)');

  console.log(`CSV: ${path.basename(csvPath)}  (${rows.length - 1} data rows, ${headers.length} columns)`);
  console.log('Detected columns:');
  console.log(`  id      -> ${idCol || 'NOT FOUND'}`);
  console.log(`  name    -> ${nameCol || 'NOT FOUND'}`);
  console.log(`  address -> ${addressCol || 'NOT FOUND'}`);
  console.log(`  city    -> ${cityCol || 'NOT FOUND'}`);
  console.log(`  state   -> ${stateCol || 'NOT FOUND'}`);
  console.log(`  region  -> ${regionCol || 'NOT FOUND (will be derived from state)'}`);
  console.log(`  type    -> ${typeCol || 'NOT FOUND'}`);
  console.log(`  pincode -> ${pinCol || 'NOT FOUND'}`);

  if (missing.length) {
    console.error('\nCannot continue: the CSV is missing ' + missing.join('; ') + '.');
    console.error('Headers seen: ' + headers.join(', '));
    console.error('Nothing was written. Map the CSV to these names, or tell me the real headers.');
    process.exit(1);
  }

  const idx = (col) => (col ? headers.indexOf(col) : -1);
  const iId = idx(idCol), iName = idx(nameCol), iAddr = idx(addressCol),
    iCity = idx(cityCol), iState = idx(stateCol), iRegion = idx(regionCol),
    iType = idx(typeCol), iPin = idx(pinCol);

  const dataRows = limit ? rows.slice(1, 1 + limit) : rows.slice(1);
  const seen = new Map();
  const records = [];
  const stats = { skippedNoId: 0, skippedNoName: 0, duplicatesInFile: 0, regionSources: {} };

  for (const r of dataRows) {
    const aicteId = cut(clean(r[iId]), LIMITS.aicte_id, 'aicte_id', warn);
    const name = cut(clean(r[iName]), LIMITS.name, 'name', warn);
    if (!aicteId) { stats.skippedNoId++; continue; }
    if (!name) { stats.skippedNoName++; continue; }

    const state = cut(clean(iState >= 0 ? r[iState] : ''), LIMITS.state, 'state', warn);
    const city = clean(iCity >= 0 ? r[iCity] : '');
    const pin = clean(iPin >= 0 ? r[iPin] : '');
    let address = clean(iAddr >= 0 ? r[iAddr] : '');
    if (!address) address = [city, state, pin].filter(Boolean).join(', ');
    else if (city && !address.toLowerCase().includes(city.toLowerCase())) {
      address = [address, city, state, pin].filter(Boolean).join(', ');
    }

    const csvRegion = iRegion >= 0 ? clean(r[iRegion]) : '';
    const { region, source } = deriveRegion(state, csvRegion, vocab, normalizeRegion);
    stats.regionSources[source] = (stats.regionSources[source] || 0) + 1;

    const rec = {
      aicte_id: aicteId,
      name,
      address: address || null,
      region: cut(region, LIMITS.region, 'region', warn) || null,
      state: state || null,
      type: cut(titleCaseType(iType >= 0 ? r[iType] : ''), LIMITS.type, 'type', warn) || null,
    };

    if (seen.has(aicteId)) stats.duplicatesInFile++;
    seen.set(aicteId, rec);
  }
  records.push(...seen.values());

  const byRegion = {};
  const byState = {};
  for (const rec of records) {
    byRegion[rec.region || '(none)'] = (byRegion[rec.region || '(none)'] || 0) + 1;
    byState[rec.state || '(none)'] = (byState[rec.state || '(none)'] || 0) + 1;
  }

  console.log(`\nPrepared ${records.length} institutions from ${dataRows.length} rows.`);
  if (stats.skippedNoId) console.log(`  skipped, empty id: ${stats.skippedNoId}`);
  if (stats.skippedNoName) console.log(`  skipped, empty name: ${stats.skippedNoName}`);
  if (stats.duplicatesInFile) console.log(`  duplicate ids inside the file (last row wins): ${stats.duplicatesInFile}`);
  console.log('Region source: ' + Object.entries(stats.regionSources).map(([k, v]) => `${k}=${v}`).join(', '));
  console.log('By region: ' + Object.entries(byRegion).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(' | '));
  console.log('States/UTs seen: ' + Object.keys(byState).length);
  const unknownRegion = records.filter((r) => !r.region).length;
  if (unknownRegion) console.log(`  WARNING: ${unknownRegion} rows have no region (unrecognised state).`);
  console.log('\nSample:');
  for (const rec of records.slice(0, 3)) console.log('  ' + JSON.stringify(rec));

  if (warnings.length) {
    console.log('\nWarnings:');
    for (const w of warnings) console.log('  - ' + w);
  }

  if (!commit) {
    console.log('\nDRY RUN — nothing written. Re-run with --commit to import.');
    console.log(`SQL that would run per batch (first row): INSERT INTO institutions (aicte_id,name,address,region,state,type) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (aicte_id) DO ${update ? 'UPDATE' : 'NOTHING'}`);
    process.exit(0);
  }

  return runImport(records, { update });
}

async function runImport(records, { update }) {
  const modulePath = process.env.INSTITUTIONS_DB_MODULE || './config/db';
  let pool;
  try {
    pool = require(modulePath);
  } catch (err) {
    console.error(`\nCould not load ${modulePath} — run this from the server folder with node_modules installed.`);
    console.error(err.message);
    process.exit(2);
  }

  const client = await pool.connect();
  const BATCH = 500;
  let inserted = 0, refreshed = 0, unchanged = 0;
  try {
    await client.query('BEGIN');
    for (let i = 0; i < records.length; i += BATCH) {
      const chunk = records.slice(i, i + BATCH);
      const values = [];
      const params = [];
      chunk.forEach((rec, n) => {
        const b = n * 6;
        values.push(`($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6})`);
        params.push(rec.aicte_id, rec.name, rec.address, rec.region, rec.state, rec.type);
      });

      let preexisting = 0;
      if (update) {
        const marks = chunk.map((_, n) => `$${n + 1}`).join(',');
        const ex = await client.query(
          `SELECT aicte_id FROM institutions WHERE aicte_id IN (${marks})`,
          chunk.map((r) => r.aicte_id)
        );
        preexisting = ex.rows.length;
      }

      const conflict = update
        ? `ON CONFLICT (aicte_id) DO UPDATE SET name = EXCLUDED.name, address = EXCLUDED.address,
             region = EXCLUDED.region, state = EXCLUDED.state, type = EXCLUDED.type
           RETURNING aicte_id`
        : 'ON CONFLICT (aicte_id) DO NOTHING RETURNING aicte_id';
      const res = await client.query(
        `INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES ${values.join(',')} ${conflict}`,
        params
      );
      const written = res.rows.length;
      if (update) {
        refreshed += preexisting;
        inserted += written - preexisting;
        unchanged += chunk.length - written;
      } else {
        inserted += written;
        unchanged += chunk.length - written;
      }
      process.stdout.write(`\r  ${Math.min(i + BATCH, records.length)}/${records.length} rows`);
    }
    await client.query('COMMIT');
    console.log(`\nImport complete: ${inserted} inserted, ${refreshed} refreshed, ${unchanged} already present (left alone).`);
    const total = await client.query('SELECT COUNT(*)::int AS n FROM institutions');
    console.log(`institutions table now holds ${total.rows[0].n} rows.`);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('\nImport failed and was rolled back:', err.message);
    process.exitCode = 2;
  } finally {
    client.release();
    if (typeof pool.end === 'function') await pool.end();
  }
}

if (require.main === module) main();

module.exports = { main, runImport, parseCsv, deriveRegion, STATE_REGION };
