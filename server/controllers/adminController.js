const pool = require('../config/db');
const bcrypt = require('bcryptjs');
const { buildScope } = require('../middleware/scope');
const { BUREAUS, OVERLAP_BUREAUS, STATUSES, STATUS_LABELS, DEADLINE_WINDOW_DAYS } = require('../config/constants');

const getUsers = async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT id, name, email, role, bureau_cell, region, is_active, created_at FROM users ORDER BY created_at DESC'
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const updateUser = async (req, res) => {
  const { id } = req.params;
  const { name, role, bureau_cell, region } = req.body;
  try {
    const result = await pool.query(
      `UPDATE users SET name = COALESCE($1, name), role = COALESCE($2, role),
       bureau_cell = COALESCE($3, bureau_cell), region = COALESCE($4, region)
       WHERE id = $5 RETURNING id, name, email, role, bureau_cell, region, is_active`,
      [name, role, bureau_cell, region, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const toggleUserActive = async (req, res) => {
  const { id } = req.params;
  try {
    if (parseInt(id, 10) === req.user.id) {
      return res.status(400).json({ message: 'Cannot deactivate your own account.' });
    }
    const result = await pool.query(
      'UPDATE users SET is_active = NOT is_active WHERE id = $1 RETURNING id, name, email, role, is_active',
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const resetUserPassword = async (req, res) => {
  const { id } = req.params;
  const { password } = req.body;
  try {
    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password must be at least 6 characters.' });
    }
    const hashed = await bcrypt.hash(password, 10);
    const result = await pool.query('UPDATE users SET password = $1 WHERE id = $2 RETURNING id', [hashed, id]);
    if (result.rows.length === 0) return res.status(404).json({ message: 'User not found.' });
    res.json({ message: 'Password reset successfully.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ---------------------------------------------------------------- dashboard */

const getDashboardStats = async (req, res) => {
  try {
    const scope = buildScope(req.user, 'c', 1);
    const p = scope.params;
    const w = `WHERE ${scope.sql}`;

    const dayParam = '$' + (p.length + 1);
    const stats = await pool.query(`
      SELECT
        COUNT(*)::int AS total,
        COUNT(*) FILTER (WHERE c.status = 'pending')::int AS pending,
        COUNT(*) FILTER (WHERE c.status = 'under_process')::int AS under_process,
        COUNT(*) FILTER (WHERE c.status = 'transferred')::int AS transferred,
        COUNT(*) FILTER (WHERE c.status = 'escalated')::int AS escalated,
        COUNT(*) FILTER (WHERE c.status = 'disposed')::int AS disposed,
        COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed'))::int AS sla_breached,
        COUNT(*) FILTER (WHERE c.expected_disposal_date::date BETWEEN NOW()::date AND (NOW() + (${dayParam}::text || ' days')::interval)::date
                          AND c.status NOT IN ('disposed'))::int AS due_soon,
        COUNT(*) FILTER (WHERE c.assigned_officer IS NULL AND c.status NOT IN ('disposed'))::int AS unassigned,
        COUNT(*) FILTER (WHERE c.is_coordinated)::int AS coordinated
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${w}
    `, [...p, String(DEADLINE_WINDOW_DAYS)]);

    const byBureau = await pool.query(`
      SELECT c.assigned_bureau, COUNT(*)::int as total,
             COUNT(*) FILTER (WHERE c.status != 'disposed')::int as active,
             COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed'))::int as overdue,
             COUNT(*) FILTER (WHERE c.assigned_officer IS NULL AND c.status NOT IN ('disposed'))::int as unassigned
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${w}
      GROUP BY c.assigned_bureau ORDER BY total DESC
    `, p);

    const byRegion = await pool.query(`
      SELECT i.region, COUNT(*)::int as total,
             COUNT(*) FILTER (WHERE c.status != 'disposed')::int as active
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${w}
      GROUP BY i.region ORDER BY total DESC
    `, p);

    const byStatus = await pool.query(`
      SELECT c.status, COUNT(*)::int AS total
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${w}
      GROUP BY c.status
    `, p);

    // Only overlaps that touch a case in the caller's scope are counted.
    const overlapCount = await pool.query(`
      SELECT COUNT(DISTINCT o.id)::int AS count
      FROM overlap_flags o
      JOIN complaints c ON o.complaint_id_1 = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE o.is_resolved = FALSE AND ${scope.sql}
    `, p);

    const recentActivity = await pool.query(`
      SELECT c.case_id, c.id, c.status, c.updated_at, c.assigned_bureau, i.name as institution_name
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      ${w}
      ORDER BY c.updated_at DESC LIMIT 8
    `, p);

    const slaBreaching = await pool.query(`
      SELECT c.case_id, c.id, c.status, c.expected_disposal_date, c.assigned_bureau, i.name as institution_name,
             NOW()::date - c.expected_disposal_date::date as days_overdue,
             (c.assigned_officer IS NULL) as unassigned
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql} AND c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed')
      ORDER BY c.expected_disposal_date ASC LIMIT 10
    `, p);

    const dueSoon = await pool.query(`
      SELECT c.case_id, c.id, c.status, c.expected_disposal_date, c.assigned_bureau, i.name as institution_name,
             (c.expected_disposal_date::date - NOW()::date) as days_remaining,
             (c.assigned_officer IS NULL) as unassigned, u.name AS officer_name
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      LEFT JOIN users u ON c.assigned_officer = u.id
      WHERE ${scope.sql} AND c.status NOT IN ('disposed')
        AND c.expected_disposal_date::date BETWEEN NOW()::date AND (NOW() + ($${p.length + 1}::text || ' days')::interval)::date
      ORDER BY c.expected_disposal_date ASC LIMIT 10
    `, [...p, String(DEADLINE_WINDOW_DAYS)]);

    const pendingReminders = await pool.query(`
      SELECT c.id, c.case_id, c.status, c.date_of_receipt, c.assigned_bureau, c.priority,
             i.name as institution_name,
             NOW()::date - c.date_of_receipt::date as days_pending
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql} AND c.status IN ('pending', 'under_process')
        AND NOW()::date - c.date_of_receipt::date >= 15
      ORDER BY days_pending DESC LIMIT 10
    `, p);

    // My work queue: cases assigned to the signed-in officer.
    const myQueue = await pool.query(`
      SELECT c.id, c.case_id, c.status, c.expected_disposal_date, c.assigned_bureau, c.priority,
             i.name as institution_name,
             (c.expected_disposal_date::date - NOW()::date) as days_remaining
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      WHERE c.assigned_officer = $1 AND c.status NOT IN ('disposed')
      ORDER BY c.expected_disposal_date ASC LIMIT 8
    `, [req.user.id]);

    // Latest updates are derived from real recorded actions, never seeded text.
    const announcements = await pool.query(`
      SELECT ah.id, ah.action_type, ah.action_description, ah.performed_at,
             c.case_id, c.id AS complaint_id, i.name AS institution_name
      FROM action_history ah
      JOIN complaints c ON ah.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE ${buildScope(req.user, 'c', 1).sql}
      ORDER BY ah.performed_at DESC LIMIT 6
    `, p);

    // Follow-up work added in migration 005: next actions with their own owner
    // and deadline, and institution responses still awaited. Both are counted
    // inside the caller's scope, separately from the case statistics above.
    const uidParam = '$' + (p.length + 1);
    const followUp = await pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE a.status = 'open')::int AS open_next_actions,
        COUNT(*) FILTER (WHERE a.status = 'open' AND a.due_date IS NOT NULL AND a.due_date < NOW()::date)::int AS overdue_next_actions,
        COUNT(*) FILTER (WHERE a.status = 'open' AND a.owner_id = ${uidParam}::int)::int AS my_open_next_actions
      FROM case_next_actions a
      JOIN complaints c ON a.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql} AND c.status NOT IN ('disposed')
    `, [...p, req.user.id]);

    const responseStats = await pool.query(`
      SELECT
        COUNT(*) FILTER (WHERE r.status = 'awaiting')::int AS awaiting_responses,
        COUNT(*) FILTER (WHERE r.status = 'awaiting' AND r.due_date IS NOT NULL AND r.due_date < NOW()::date)::int AS overdue_responses
      FROM institution_response_requests r
      JOIN complaints c ON r.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql}
    `, p);

    const myNextActions = await pool.query(`
      SELECT a.id, a.action_text, a.due_date, a.complaint_id,
             (a.due_date - NOW()::date) AS days_remaining,
             c.case_id, c.priority, i.name AS institution_name
      FROM case_next_actions a
      JOIN complaints c ON a.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE a.owner_id = ${uidParam}::int AND a.status = 'open' AND c.status NOT IN ('disposed')
        AND ${scope.sql}
      ORDER BY a.due_date ASC NULLS LAST, a.id DESC
      LIMIT 8
    `, [...p, req.user.id]);

    const responsesDue = await pool.query(`
      SELECT r.id, r.subject, r.due_date, r.status, r.complaint_id,
             (r.due_date - NOW()::date) AS days_remaining,
             c.case_id, i.name AS institution_name,
             CASE WHEN r.due_date IS NOT NULL AND r.due_date < NOW()::date THEN TRUE ELSE FALSE END AS overdue
      FROM institution_response_requests r
      JOIN complaints c ON r.complaint_id = c.id
      JOIN institutions i ON c.institution_id = i.id
      WHERE r.status = 'awaiting' AND ${scope.sql}
      ORDER BY (CASE WHEN r.due_date IS NULL THEN 1 ELSE 0 END), r.due_date ASC, r.id DESC
      LIMIT 6
    `, p);

    res.json({
      stats: { ...stats.rows[0], ...followUp.rows[0], ...responseStats.rows[0] },
      byBureau: byBureau.rows,
      byRegion: byRegion.rows,
      byStatus: STATUSES.map((s) => ({
        status: s, label: STATUS_LABELS[s],
        total: (byStatus.rows.find((r) => r.status === s) || { total: 0 }).total,
      })),
      overlapCount: overlapCount.rows[0].count,
      recentActivity: recentActivity.rows,
      slaBreaching: slaBreaching.rows,
      dueSoon: dueSoon.rows,
      pendingReminders: pendingReminders.rows,
      myQueue: myQueue.rows,
      myNextActions: myNextActions.rows,
      institutionResponses: responsesDue.rows,
      announcements: announcements.rows,
      deadline_window_days: DEADLINE_WINDOW_DAYS,
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ------------------------------------------------------------------ bureaus */

// GET /api/admin/bureaus — bureau workload and staffing from real records.
const getBureaus = async (req, res) => {
  try {
    const scope = buildScope(req.user, 'c', 1);
    const { rows: counts } = await pool.query(`
      SELECT c.assigned_bureau, COUNT(*)::int AS total,
             COUNT(*) FILTER (WHERE c.status != 'disposed')::int AS active,
             COUNT(*) FILTER (WHERE c.status = 'disposed')::int AS disposed,
             COUNT(*) FILTER (WHERE c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed'))::int AS overdue,
             COUNT(*) FILTER (WHERE c.assigned_officer IS NULL AND c.status NOT IN ('disposed'))::int AS unassigned,
             COUNT(*) FILTER (WHERE c.status = 'escalated')::int AS escalated
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      WHERE ${scope.sql}
      GROUP BY c.assigned_bureau
    `, scope.params);

    const { rows: officers } = await pool.query(
      `SELECT id, name, email, role, bureau_cell, region, is_active FROM users
       WHERE bureau_cell IS NOT NULL OR role IN ('admin','senior_management') ORDER BY name`
    );

    const all = [...new Set([...BUREAUS, ...counts.map((c) => c.assigned_bureau).filter(Boolean)])];
    const payload = all.map((b) => {
      const row = counts.find((c) => c.assigned_bureau === b) || {};
      return {
        bureau: b,
        is_coordination_bureau: OVERLAP_BUREAUS.includes(b),
        total: row.total || 0,
        active: row.active || 0,
        disposed: row.disposed || 0,
        overdue: row.overdue || 0,
        unassigned: row.unassigned || 0,
        escalated: row.escalated || 0,
        officers: officers.filter((o) => o.bureau_cell === b),
      };
    }).sort((a, b) => {
      const ai = OVERLAP_BUREAUS.indexOf(a.bureau); const bi = OVERLAP_BUREAUS.indexOf(b.bureau);
      if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
      return b.active - a.active;
    });

    res.json({ bureaus: payload });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* -------------------------------------------------------- manual deadline run */

const runDeadlineCheck = async (req, res) => {
  try {
    const { runSlaCheck } = require('../jobs/slaReminder');
    const result = await runSlaCheck();
    res.json({ message: 'Deadline check completed.', ...result });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

module.exports = {
  getDashboardStats, getUsers, updateUser, toggleUserActive, resetUserPassword,
  getBureaus, runDeadlineCheck,
};
