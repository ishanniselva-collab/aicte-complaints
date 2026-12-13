const pool = require('../config/db');
const { buildScope } = require('../middleware/scope');
const { CATEGORIES } = require('../config/constants');

const bureauReport = async (req, res) => {
  const { period, year, month, quarter } = req.query;
  try {
    let dateFilter = '';
    const params = [];

    if (period === 'monthly' && year && month) {
      dateFilter = `WHERE EXTRACT(YEAR FROM date_of_receipt) = $1 AND EXTRACT(MONTH FROM date_of_receipt) = $2`;
      params.push(year, month);
    } else if (period === 'quarterly' && year && quarter) {
      const qStart = (parseInt(quarter) - 1) * 3 + 1;
      const qEnd = qStart + 2;
      dateFilter = `WHERE EXTRACT(YEAR FROM date_of_receipt) = $1 AND EXTRACT(MONTH FROM date_of_receipt) BETWEEN $2 AND $3`;
      params.push(year, qStart, qEnd);
    } else if (period === 'yearly' && year) {
      dateFilter = `WHERE EXTRACT(YEAR FROM date_of_receipt) = $1`;
      params.push(year);
    }

    const result = await pool.query(`
      SELECT assigned_bureau,
             COUNT(*) as total,
             COUNT(*) FILTER (WHERE status='pending') as pending,
             COUNT(*) FILTER (WHERE status='under_process') as under_process,
             COUNT(*) FILTER (WHERE status='transferred') as transferred,
             COUNT(*) FILTER (WHERE status='escalated') as escalated,
             COUNT(*) FILTER (WHERE status='disposed') as disposed,
             COUNT(*) FILTER (WHERE expected_disposal_date < NOW() AND status != 'disposed') as sla_breached,
             ROUND(COUNT(*) FILTER (WHERE status='disposed')::numeric / NULLIF(COUNT(*),0) * 100, 1) as disposal_rate
      FROM complaints
      ${dateFilter}
      GROUP BY assigned_bureau ORDER BY total DESC
    `, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
};

const regionReport = async (req, res) => {
  const { period, year, month, quarter } = req.query;
  try {
    let dateFilter = '';
    const params = [];
    if (period === 'monthly' && year && month) {
      dateFilter = `WHERE EXTRACT(YEAR FROM c.date_of_receipt) = $1 AND EXTRACT(MONTH FROM c.date_of_receipt) = $2`;
      params.push(year, month);
    } else if (period === 'quarterly' && year && quarter) {
      const qStart = (parseInt(quarter) - 1) * 3 + 1;
      dateFilter = `WHERE EXTRACT(YEAR FROM c.date_of_receipt) = $1 AND EXTRACT(MONTH FROM c.date_of_receipt) BETWEEN $2 AND $3`;
      params.push(year, qStart, qStart + 2);
    } else if (period === 'yearly' && year) {
      dateFilter = `WHERE EXTRACT(YEAR FROM c.date_of_receipt) = $1`;
      params.push(year);
    }
    const result = await pool.query(`
      SELECT i.region,
             COUNT(*) as total,
             COUNT(*) FILTER (WHERE c.status='pending') as pending,
             COUNT(*) FILTER (WHERE c.status='disposed') as disposed,
             COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status != 'disposed') as sla_breached,
             ROUND(COUNT(*) FILTER (WHERE c.status='disposed')::numeric / NULLIF(COUNT(*),0) * 100, 1) as disposal_rate
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${dateFilter}
      GROUP BY i.region ORDER BY total DESC
    `, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
};

const institutionReport = async (req, res) => {
  const { period, year, month, quarter } = req.query;
  try {
    let joinFilter = '';
    const params = [];
    if (period === 'monthly' && year && month) {
      joinFilter = `AND EXTRACT(YEAR FROM c.date_of_receipt) = $1 AND EXTRACT(MONTH FROM c.date_of_receipt) = $2`;
      params.push(year, month);
    } else if (period === 'quarterly' && year && quarter) {
      const qStart = (parseInt(quarter) - 1) * 3 + 1;
      joinFilter = `AND EXTRACT(YEAR FROM c.date_of_receipt) = $1 AND EXTRACT(MONTH FROM c.date_of_receipt) BETWEEN $2 AND $3`;
      params.push(year, qStart, qStart + 2);
    } else if (period === 'yearly' && year) {
      joinFilter = `AND EXTRACT(YEAR FROM c.date_of_receipt) = $1`;
      params.push(year);
    }
    const result = await pool.query(`
      SELECT i.id, i.name, i.aicte_id, i.region,
             COUNT(c.id) as total_complaints,
             COUNT(c.id) FILTER (WHERE c.status='pending') as pending,
             COUNT(c.id) FILTER (WHERE c.status='disposed') as disposed,
             COUNT(c.id) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status != 'disposed') as sla_breached,
             MAX(c.submitted_at) as last_complaint_date
      FROM institutions i
      LEFT JOIN complaints c ON i.id = c.institution_id ${joinFilter}
      GROUP BY i.id, i.name, i.aicte_id, i.region
      ORDER BY total_complaints DESC
    `, params);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
};

const ageingReport = async (req, res) => {
  const { period, year, month, quarter } = req.query;
  try {
    let dateFilter = "WHERE status != 'disposed'";
    const params = [];
    if (period === 'monthly' && year && month) {
      dateFilter += ` AND EXTRACT(YEAR FROM date_of_receipt) = $1 AND EXTRACT(MONTH FROM date_of_receipt) = $2`;
      params.push(year, month);
    } else if (period === 'quarterly' && year && quarter) {
      const qStart = (parseInt(quarter) - 1) * 3 + 1;
      dateFilter += ` AND EXTRACT(YEAR FROM date_of_receipt) = $1 AND EXTRACT(MONTH FROM date_of_receipt) BETWEEN $2 AND $3`;
      params.push(year, qStart, qStart + 2);
    } else if (period === 'yearly' && year) {
      dateFilter += ` AND EXTRACT(YEAR FROM date_of_receipt) = $1`;
      params.push(year);
    }
    const result = await pool.query(`
      SELECT
        SUM(CASE WHEN NOW()::date - date_of_receipt::date <= 7 THEN 1 ELSE 0 END) as within_7_days,
        SUM(CASE WHEN NOW()::date - date_of_receipt::date BETWEEN 8 AND 30 THEN 1 ELSE 0 END) as days_8_to_30,
        SUM(CASE WHEN NOW()::date - date_of_receipt::date BETWEEN 31 AND 60 THEN 1 ELSE 0 END) as days_31_to_60,
        SUM(CASE WHEN NOW()::date - date_of_receipt::date > 60 THEN 1 ELSE 0 END) as over_60_days
      FROM complaints ${dateFilter}
    `, params);
    res.json(result.rows[0]);
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
};

const overlapReport = async (req, res) => {
  try {
    const result = await pool.query(`
      SELECT o.id, o.detected_at, o.is_resolved, o.resolution_note,
             i.name as institution_name, i.aicte_id,
             c1.case_id as case1_id, c1.assigned_bureau as bureau1, c1.status as status1,
             c2.case_id as case2_id, c2.assigned_bureau as bureau2, c2.status as status2,
             u.name as resolved_by
      FROM overlap_flags o
      JOIN institutions i ON o.institution_id = i.id
      JOIN complaints c1 ON o.complaint_id_1 = c1.id
      JOIN complaints c2 ON o.complaint_id_2 = c2.id
      LEFT JOIN users u ON o.resolved_by = u.id
      ORDER BY o.is_resolved ASC, o.detected_at DESC
    `);
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ message: 'Server error.' });
  }
};

module.exports = { bureauReport, regionReport, institutionReport, ageingReport, overlapReport };

/* --------------------------------------------------------- status-wise report */

// GET /api/reports/status
// Filters: status, date_from, date_to, institution_id, region, bureau, period/year/month/quarter
// Returns the five statuses with counts, percentages, and the case rows behind them.
const statusReport = async (req, res) => {
  const { status, date_from, date_to, institution_id, region, bureau, period, year, month, quarter } = req.query;
  // The screen shows 500 rows; exports ask for the full set (capped at 10000).
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 10000);
  try {
    const scope = buildScope(req.user, 'c', 1);
    const params = [...scope.params];
    let idx = params.length + 1;
    let where = `WHERE ${scope.sql}`;

    if (status) { where += ` AND c.status = $${idx++}`; params.push(status); }
    if (date_from) { where += ` AND c.date_of_receipt >= $${idx++}`; params.push(date_from); }
    if (date_to) { where += ` AND c.date_of_receipt <= $${idx++}`; params.push(date_to); }
    if (institution_id) { where += ` AND c.institution_id = $${idx++}`; params.push(institution_id); }
    if (region) { where += ` AND i.region = $${idx++}`; params.push(region); }
    if (bureau) { where += ` AND c.assigned_bureau = $${idx++}`; params.push(bureau); }

    if (period === 'monthly' && year && month) {
      where += ` AND EXTRACT(YEAR FROM c.date_of_receipt) = $${idx++} AND EXTRACT(MONTH FROM c.date_of_receipt) = $${idx++}`;
      params.push(year, month);
    } else if (period === 'quarterly' && year && quarter) {
      const qStart = (parseInt(quarter, 10) - 1) * 3 + 1;
      where += ` AND EXTRACT(YEAR FROM c.date_of_receipt) = $${idx++} AND EXTRACT(MONTH FROM c.date_of_receipt) BETWEEN $${idx++} AND $${idx++}`;
      params.push(year, qStart, qStart + 2);
    } else if (period === 'yearly' && year) {
      where += ` AND EXTRACT(YEAR FROM c.date_of_receipt) = $${idx++}`;
      params.push(year);
    }

    const summary = await pool.query(`
      SELECT c.status,
             COUNT(*)::int AS count,
             COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status != 'disposed')::int AS sla_breached,
             COUNT(*) FILTER (WHERE c.assigned_officer IS NULL)::int AS unassigned,
             ROUND(COUNT(*)::numeric / NULLIF(SUM(COUNT(*)) OVER (), 0) * 100, 1) AS percentage
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${where}
      GROUP BY c.status
      ORDER BY c.status
    `, params);

    const cases = await pool.query(`
      SELECT c.id, c.case_id, c.assigned_bureau, c.status, c.category, c.priority,
             c.date_of_receipt, c.expected_disposal_date, c.submitted_at,
             i.name AS institution_name, i.aicte_id, i.region,
             u.name AS officer_name,
             CASE WHEN c.expected_disposal_date < NOW() AND c.status != 'disposed' THEN TRUE ELSE FALSE END AS sla_breached
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      LEFT JOIN users u ON c.assigned_officer = u.id
      ${where}
      ORDER BY c.date_of_receipt DESC
      LIMIT ${limit}
    `, params);

    const totals = await pool.query(`
      SELECT COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status != 'disposed')::int AS sla_breached,
             COUNT(*) FILTER (WHERE c.assigned_officer IS NULL)::int AS unassigned
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${where}
    `, params);

    res.json({
      summary: summary.rows,
      cases: cases.rows,
      truncated: cases.rows.length >= limit,
      limit,
      totals: totals.rows[0],
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

module.exports.statusReport = statusReport;

/* ------------------------------------------------------- trends by month */

// GET /api/reports/trends?months=12&bureau=&region=
// Month buckets are built here rather than in SQL: a month with no cases still
// appears on the chart, and the query stays plain grouping over the same scope
// rule the rest of the API uses.
const trendReport = async (req, res) => {
  const months = Math.min(Math.max(parseInt(req.query.months, 10) || 12, 3), 24);
  const { bureau, region } = req.query;
  try {
    const scope = buildScope(req.user, 'c', 1);
    const params = [...scope.params];
    let idx = params.length + 1;
    const extra = [];
    if (bureau) { extra.push(`c.assigned_bureau = $${idx++}`); params.push(bureau); }
    if (region) { extra.push(`i.region = $${idx++}`); params.push(region); }
    const filterSql = extra.length ? ` AND ${extra.join(' AND ')}` : '';

    const now = new Date();
    const buckets = [];
    for (let i = months - 1; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      buckets.push({
        key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`,
        label: `${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
      });
    }
    const from = `${buckets[0].key}-01`;
    const fromParam = `$${idx}`;

    const received = await pool.query(`
      SELECT to_char(c.date_of_receipt, 'YYYY-MM') AS month, c.category, COUNT(*)::int AS n
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql}${filterSql} AND c.date_of_receipt >= ${fromParam}
      GROUP BY 1, 2
    `, [...params, from]);

    // Disposals come from the recorded status change, not from a date column
    // that is overwritten later.
    const disposed = await pool.query(`
      SELECT to_char(ah.performed_at, 'YYYY-MM') AS month, COUNT(*)::int AS n
      FROM action_history ah
      JOIN complaints c ON ah.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE ah.new_status = 'disposed' AND ${scope.sql}${filterSql} AND ah.performed_at >= ${fromParam}
      GROUP BY 1
    `, [...params, from]);

    const found = new Set(received.rows.map((r) => r.category));
    const categories = [
      ...CATEGORIES.filter((c) => found.has(c)),
      ...[...found].filter((c) => !CATEGORIES.includes(c)).sort(),
    ];

    const series = buckets.map((b) => {
      const row = { month: b.key, label: b.label, total: 0, disposed: 0 };
      for (const cat of categories) row[cat] = 0;
      return row;
    });
    const byMonth = new Map(series.map((s) => [s.month, s]));
    for (const r of received.rows) {
      const bucket = byMonth.get(r.month);
      if (!bucket) continue;
      bucket[r.category] = (bucket[r.category] || 0) + r.n;
      bucket.total += r.n;
    }
    for (const r of disposed.rows) {
      const bucket = byMonth.get(r.month);
      if (bucket) bucket.disposed += r.n;
    }

    const topCategories = categories
      .map((category) => ({ category, total: series.reduce((a, s) => a + (s[category] || 0), 0) }))
      .sort((a, b) => b.total - a.total || a.category.localeCompare(b.category));

    res.json({
      window_months: months,
      months: buckets.map((b) => b.key),
      categories,
      series,
      top_categories: topCategories,
      totals: {
        received: series.reduce((a, s) => a + s.total, 0),
        disposed: series.reduce((a, s) => a + s.disposed, 0),
      },
      filters: { bureau: bureau || null, region: region || null },
      note: 'Counts follow your bureau or region scope. A month with no cases still appears.',
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

module.exports.trendReport = trendReport;
