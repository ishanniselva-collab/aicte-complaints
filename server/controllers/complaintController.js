const pool = require('../config/db');
const { v4: uuidv4 } = require('uuid');
const {
  BUREAUS, OVERLAP_BUREAUS, STATUSES, STATUS_LABELS, REGIONS, CATEGORIES, COORDINATION_ROLES,
  WRITE_ROLES, COORDINATION_STATUSES, COORDINATION_STATUS_LABELS, COORDINATOR_ROLES,
  COMPLAINT_SIMILARITY_FLOOR, COMPLAINT_TEXT_WEIGHT, COMPLAINT_CATEGORY_WEIGHT,
  COMPLAINT_SIMILARITY_LIMIT, NEXT_ACTION_STATUSES, RESPONSE_STATUSES,
} = require('../config/constants');
const { buildScope, inScope, isUnrestricted } = require('../middleware/scope');

const SLA_DAYS = parseInt(process.env.SLA_DAYS || '30', 10);

/* ------------------------------------------------------------------ helpers */

const distinctBureaus = async (client = pool) => {
  const { rows } = await client.query(`
    SELECT DISTINCT assigned_bureau AS b FROM complaints WHERE assigned_bureau IS NOT NULL
    UNION SELECT DISTINCT bureau_cell FROM users WHERE bureau_cell IS NOT NULL
  `);
  const found = rows.map((r) => r.b).filter(Boolean);
  return [...new Set([...BUREAUS, ...found])].sort((a, b) => {
    const ai = OVERLAP_BUREAUS.indexOf(a); const bi = OVERLAP_BUREAUS.indexOf(b);
    if (ai !== -1 || bi !== -1) return (ai === -1 ? 99 : ai) - (bi === -1 ? 99 : bi);
    return a.localeCompare(b);
  });
};

const distinctRegions = async (client = pool) => {
  const { rows } = await client.query('SELECT DISTINCT region FROM institutions WHERE region IS NOT NULL ORDER BY region');
  return [...new Set([...rows.map((r) => r.region), ...REGIONS])];
};

const canCoordinate = (user) => !!user && COORDINATION_ROLES.includes(user.role);

const isBureauInList = async (bureau) => {
  if (!bureau) return false;
  const list = await distinctBureaus();
  return list.includes(bureau);
};

const notifyUsers = async (userIds, message, type, complaintId, client = pool) => {
  const unique = [...new Set(userIds.filter(Boolean))];
  for (const uid of unique) {
    await client.query(
      'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,$4)',
      [uid, message, type, complaintId || null]
    );
  }
  return unique.length;
};

/** Officers of a bureau plus admins: the people who administer it. */
const bureauAdministrators = async (bureau, client = pool) => {
  const { rows } = await client.query(
    `SELECT id FROM users WHERE is_active IS NOT FALSE AND (
       role = 'admin'
       OR (role = 'rb_officer' AND $1 = 'RB')
       OR (role = 'pgrc_officer' AND $1 = 'PGRC')
       OR (role = 'bureau_officer' AND bureau_cell = $1)
     )`,
    [bureau]
  );
  return rows.map((r) => r.id);
};

const sendOverlapNotifications = async (complaintId, otherId, institutionId, matchType, client) => {
  const allOfficers = await client.query(
    `SELECT DISTINCT assigned_officer FROM complaints WHERE id IN ($1,$2) AND assigned_officer IS NOT NULL`,
    [complaintId, otherId]
  );
  const admins = await client.query("SELECT id FROM users WHERE role = 'admin'");
  const coordinators = await client.query("SELECT id FROM users WHERE role IN ('rb_officer','pgrc_officer')");
  const targets = [
    ...allOfficers.rows.map((r) => r.assigned_officer),
    ...admins.rows.map((r) => r.id),
    ...coordinators.rows.map((r) => r.id),
  ];
  const inst = await client.query('SELECT name FROM institutions WHERE id = $1', [institutionId]);
  const label = matchType === 'fuzzy' ? 'AI-Detected Potential Overlap' : 'Overlap Alert';
  const msg = `${label}: Multiple bureaus handling complaints for "${inst.rows[0]?.name}". Coordination required.`;
  await notifyUsers(targets, msg, 'overlap', complaintId, client);
};

const createOverlapFlag = async (complaintId, otherId, institutionId, matchType, client) => {
  const exists = await client.query(
    `SELECT id FROM overlap_flags
     WHERE ((complaint_id_1 = $1 AND complaint_id_2 = $2) OR (complaint_id_1 = $2 AND complaint_id_2 = $1))
       AND is_resolved = FALSE`,
    [complaintId, otherId]
  );
  if (exists.rows.length > 0) return;
  await client.query(
    'INSERT INTO overlap_flags (complaint_id_1, complaint_id_2, institution_id, match_type) VALUES ($1,$2,$3,$4)',
    [complaintId, otherId, institutionId, matchType]
  );
  await sendOverlapNotifications(complaintId, otherId, institutionId, matchType, client);
};

const detectOverlap = async (complaintId, institutionId, bureau, client) => {
  const exactOthers = await client.query(
    `SELECT id FROM complaints
     WHERE institution_id = $1 AND id != $2 AND assigned_bureau != $3 AND status NOT IN ('disposed')`,
    [institutionId, complaintId, bureau]
  );
  for (const other of exactOthers.rows) {
    await createOverlapFlag(complaintId, other.id, institutionId, 'exact', client);
  }

  const sameBureauOthers = await client.query(
    `SELECT id FROM complaints
     WHERE institution_id = $1 AND id != $2 AND assigned_bureau = $3 AND status NOT IN ('disposed')`,
    [institutionId, complaintId, bureau]
  );
  for (const other of sameBureauOthers.rows) {
    await createOverlapFlag(complaintId, other.id, institutionId, 'same_bureau', client);
  }

  let fuzzyInstitutions = { rows: [] };
  try {
    await client.query('SAVEPOINT fuzzy_check');
    fuzzyInstitutions = await client.query(
      `SELECT i2.id
       FROM institutions i1
       JOIN institutions i2 ON i2.id != i1.id
       WHERE i1.id = $1 AND similarity(i1.name, i2.name) > 0.5`,
      [institutionId]
    );
    await client.query('RELEASE SAVEPOINT fuzzy_check');
  } catch (_) {
    await client.query('ROLLBACK TO SAVEPOINT fuzzy_check');
  }

  for (const simInst of fuzzyInstitutions.rows) {
    const fuzzyOthers = await client.query(
      `SELECT id FROM complaints
       WHERE institution_id = $1 AND assigned_bureau != $2 AND status NOT IN ('disposed')`,
      [simInst.id, bureau]
    );
    for (const other of fuzzyOthers.rows) {
      await createOverlapFlag(complaintId, other.id, institutionId, 'fuzzy', client);
    }
  }
};

/* ------------------------------------------------------------ reference data */

const getMeta = async (req, res) => {
  try {
    const [bureaus, regions] = await Promise.all([distinctBureaus(), distinctRegions()]);
    res.json({
      bureaus,
      regions,
      categories: CATEGORIES,
      statuses: STATUSES.map((s) => ({ value: s, label: STATUS_LABELS[s] })),
      overlap_bureaus: OVERLAP_BUREAUS,
      can_coordinate: canCoordinate(req.user),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ---------------------------------------------------------- duplicate check */

// GET /api/complaints/duplicates?institution_id=&category=&description=
// Read-only pre-submission check. It warns; it never blocks registration.
const checkDuplicates = async (req, res) => {
  const { institution_id, category, description } = req.query;
  if (!institution_id) return res.status(400).json({ message: 'institution_id is required.' });
  try {
    const inst = await pool.query('SELECT * FROM institutions WHERE id = $1', [institution_id]);
    if (inst.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });

    const { rows } = await pool.query(
      `SELECT c.id, c.case_id, c.assigned_bureau, c.status, c.category, c.priority,
              c.date_of_receipt, c.expected_disposal_date, c.submitted_at,
              c.is_coordinated, u.name AS officer_name,
              CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END AS sla_breached,
              CASE WHEN $2::text IS NOT NULL AND length(trim($2::text)) > 0 AND c.description IS NOT NULL
                   THEN ROUND(similarity(c.description, $2::text)::numeric, 2) ELSE 0 END AS description_similarity
       FROM complaints c
       LEFT JOIN users u ON c.assigned_officer = u.id
       WHERE c.institution_id = $1 AND c.status NOT IN ('disposed')
       ORDER BY c.submitted_at DESC`,
      [institution_id, description || null]
    );

    const visible = rows.filter((r) => inScope(req.user, { ...r, inst_region: inst.rows[0].region }));
    const hidden = rows.filter((r) => !visible.includes(r));
    const bureausInvolved = [...new Set(rows.map((r) => r.assigned_bureau))];
    const rbPgrc = OVERLAP_BUREAUS.filter((b) => bureausInvolved.includes(b));

    res.json({
      institution: {
        id: inst.rows[0].id, name: inst.rows[0].name, aicte_id: inst.rows[0].aicte_id,
        region: inst.rows[0].region, lead_bureau: inst.rows[0].lead_bureau || null,
      },
      existing: visible,
      // Counts only for bureaus outside the caller's scope: enough to warn about a
      // coordination issue, no case data.
      other_bureau_summary: hidden.length > 0
        ? { cases: hidden.length, bureaus: [...new Set(hidden.map((r) => r.assigned_bureau))] }
        : null,
      has_duplicate_risk: rows.length > 0,
      rb_pgrc_overlap: rbPgrc.length === 2,
      rb_pgrc_bureaus: rbPgrc,
      same_category: category ? rows.filter((r) => r.category === category).map((r) => r.case_id) : [],
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ---------------------------------------------------------------- create case */

const createComplaint = async (req, res) => {
  const {
    institution_id, date_of_receipt, category, description,
    complainant_name, complainant_contact, assigned_bureau,
    assigned_officer, priority, expected_disposal_date, next_action,
  } = req.body;

  if (!institution_id) return res.status(400).json({ message: 'Institution is required.' });
  if (!category) return res.status(400).json({ message: 'Category is required.' });
  if (!assigned_bureau) return res.status(400).json({ message: 'Assigned bureau is required.' });
  if (!date_of_receipt) return res.status(400).json({ message: 'Date of receipt is required.' });

  if (!(await isBureauInList(assigned_bureau))) {
    return res.status(400).json({ message: `Unknown bureau: ${assigned_bureau}` });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const inst = await client.query('SELECT id, region FROM institutions WHERE id = $1', [institution_id]);
    if (inst.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Institution not found.' });
    }
    if (req.user.role === 'regional_officer' && req.user.region && inst.rows[0].region !== req.user.region) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Institution is outside your region.' });
    }

    const case_id = 'CASE-' + Date.now() + '-' + uuidv4().slice(0, 6).toUpperCase();
    const disposal_date = expected_disposal_date || new Date(Date.now() + SLA_DAYS * 86400000).toISOString().split('T')[0];
    const document_url = req.file ? `/uploads/${req.file.filename}` : null;
    const document_name = req.file ? req.file.originalname : null;

    const result = await client.query(
      `INSERT INTO complaints
        (case_id, institution_id, date_of_receipt, category, description, complainant_name, complainant_contact,
         assigned_bureau, assigned_officer, priority, expected_disposal_date, next_action)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [case_id, institution_id, date_of_receipt, category, description, complainant_name, complainant_contact,
        assigned_bureau, assigned_officer || null, priority || 'normal', disposal_date, next_action || null]
    );
    const complaint = result.rows[0];

    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, document_url, document_name, new_status)
       VALUES ($1,'created','Complaint registered',$2,$3,$4,$5,$6,'pending')`,
      [complaint.id, req.user.id, assigned_bureau, description, document_url, document_name]
    );

    if (assigned_officer) {
      await notifyUsers([assigned_officer], `New case assigned to you: ${case_id}`, 'assignment', complaint.id, client);
    } else {
      const admins = await bureauAdministrators(assigned_bureau, client);
      await notifyUsers(admins,
        `Unassigned case registered: ${case_id} (${assigned_bureau}). Assign an officer and monitor its deadline.`,
        'unassigned_case', complaint.id, client);
    }

    await detectOverlap(complaint.id, institution_id, assigned_bureau, client);

    await client.query('COMMIT');
    res.status(201).json({ message: 'Complaint registered.', complaint });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

/* --------------------------------------------------------------- read cases */

const getComplaints = async (req, res) => {
  const { status, bureau, region, category, search, date_from, date_to, institution_id, overdue, due_soon, unassigned } = req.query;
  try {
    const scope = buildScope(req.user, 'c', 1);
    const params = [...scope.params];
    let idx = params.length + 1;
    let query = `
      SELECT c.*, i.name as institution_name, i.aicte_id, i.region as inst_region,
             u.name as officer_name, u.bureau_cell as officer_bureau,
             CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END as sla_breached,
             (c.expected_disposal_date::date - NOW()::date) as days_remaining,
             EXISTS(SELECT 1 FROM overlap_flags o WHERE (o.complaint_id_1 = c.id OR o.complaint_id_2 = c.id) AND o.is_resolved = FALSE) as has_overlap,
             (SELECT COUNT(*) FROM case_transfers t WHERE t.complaint_id = c.id) as transfer_count
      FROM complaints c
      JOIN institutions i ON c.institution_id = i.id
      LEFT JOIN users u ON c.assigned_officer = u.id
      WHERE ${scope.sql}
    `;

    if (status) { query += ` AND c.status = $${idx++}`; params.push(status); }
    if (bureau) { query += ` AND c.assigned_bureau = $${idx++}`; params.push(bureau); }
    if (region) { query += ` AND i.region = $${idx++}`; params.push(region); }
    if (category) { query += ` AND c.category = $${idx++}`; params.push(category); }
    if (institution_id) { query += ` AND c.institution_id = $${idx++}`; params.push(institution_id); }
    if (date_from) { query += ` AND c.date_of_receipt >= $${idx++}`; params.push(date_from); }
    if (date_to) { query += ` AND c.date_of_receipt <= $${idx++}`; params.push(date_to); }
    if (overdue === 'true') { query += ` AND c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed')`; }
    if (due_soon === 'true') { query += ` AND c.status NOT IN ('disposed') AND c.expected_disposal_date::date BETWEEN NOW()::date AND (NOW() + INTERVAL '3 days')::date`; }
    if (unassigned === 'true') { query += ` AND c.assigned_officer IS NULL`; }
    if (search) {
      query += ` AND (i.name ILIKE $${idx} OR i.aicte_id ILIKE $${idx} OR c.case_id ILIKE $${idx} OR c.category ILIKE $${idx})`;
      params.push(`%${search}%`);
      idx++;
    }

    query += ' ORDER BY c.submitted_at DESC';
    const result = await pool.query(query, params);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const getComplaintById = async (req, res) => {
  const { id } = req.params;
  try {
    const result = await pool.query(
      `SELECT c.*, i.name as institution_name, i.aicte_id, i.region as inst_region, i.address, i.state, i.type,
              i.lead_bureau, i.coordination_status, i.coordinating_officer,
              (SELECT name FROM users WHERE id = i.coordinating_officer) AS institution_coordinator_name,
              u.name as officer_name, u.bureau_cell as officer_bureau,
              CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END as sla_breached,
              EXISTS(SELECT 1 FROM overlap_flags o WHERE (o.complaint_id_1 = c.id OR o.complaint_id_2 = c.id) AND o.is_resolved = FALSE) as has_overlap
       FROM complaints c
       JOIN institutions i ON c.institution_id = i.id
       LEFT JOIN users u ON c.assigned_officer = u.id
       WHERE c.id = $1`,
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Complaint not found.' });

    const row = result.rows[0];
    // Strict scope: a case outside your bureau/region is not readable, even when
    // an overlap flag links it. Cross-bureau coordination is served by the
    // coordination endpoints, which only authorized roles can call.
    if (!inScope(req.user, row)) {
      return res.status(403).json({ message: 'This case is outside your assigned bureau or region.' });
    }

    const history = await pool.query(
      `SELECT ah.*, u.name as officer_name, u.role as officer_role
       FROM action_history ah
       LEFT JOIN users u ON ah.performed_by = u.id
       WHERE ah.complaint_id = $1
       ORDER BY ah.performed_at ASC`,
      [id]
    );

    const transfers = await pool.query(
      `SELECT t.*, fb.name AS transferred_by_name, fo.name AS from_officer_name, tu.name AS to_officer_name
       FROM case_transfers t
       LEFT JOIN users fb ON t.transferred_by = fb.id
       LEFT JOIN users fo ON t.from_officer = fo.id
       LEFT JOIN users tu ON t.to_officer = tu.id
       WHERE t.complaint_id = $1
       ORDER BY t.transferred_at ASC`,
      [id]
    );

    const overlaps = await pool.query(
      `SELECT o.*,
              c1.case_id as case1_id, c1.assigned_bureau as bureau1, c1.status as status1,
              c2.case_id as case2_id, c2.assigned_bureau as bureau2, c2.status as status2
       FROM overlap_flags o
       JOIN complaints c1 ON o.complaint_id_1 = c1.id
       JOIN complaints c2 ON o.complaint_id_2 = c2.id
       WHERE (o.complaint_id_1 = $1 OR o.complaint_id_2 = $1) AND o.is_resolved = FALSE`,
      [id]
    );

    // Related cases for the same institution, limited to the caller's scope.
    const scope = buildScope(req.user, 'c', 3);
    const related = await pool.query(
      `SELECT c.id, c.case_id, c.assigned_bureau, c.status, c.category, c.priority,
              c.date_of_receipt, c.expected_disposal_date, u.name AS officer_name,
              CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END AS sla_breached
       FROM complaints c
       JOIN institutions i ON c.institution_id = i.id
       LEFT JOIN users u ON c.assigned_officer = u.id
       WHERE c.institution_id = $1 AND c.id != $2 AND ${scope.sql}
       ORDER BY c.submitted_at DESC`,
      [row.institution_id, parseInt(id, 10), ...scope.params]
    );

    const others = await pool.query(
      `SELECT COUNT(*)::int AS n FROM complaints c
       WHERE c.institution_id = $1 AND c.id != $2 AND c.status NOT IN ('disposed')`,
      [row.institution_id, id]
    );

    let coordination = [];
    if (canCoordinate(req.user) || isUnrestricted(req.user)) {
      coordination = (await pool.query(
        `SELECT n.*, u.name AS created_by_name FROM coordination_notes n
         LEFT JOIN users u ON n.created_by = u.id
         WHERE n.institution_id = $1 ORDER BY n.created_at DESC`,
        [row.institution_id]
      )).rows;
    }

    // Next actions carry their own owner and deadline; the case keeps its single
    // expected disposal date. Overdue is derived, never stored.
    const nextActions = await pool.query(
      `SELECT a.*, u.name AS owner_name, cu.name AS created_by_name, du.name AS completed_by_name,
              CASE WHEN a.status = 'open' AND a.due_date IS NOT NULL AND a.due_date < NOW()::date
                   THEN TRUE ELSE FALSE END AS overdue
       FROM case_next_actions a
       LEFT JOIN users u ON a.owner_id = u.id
       LEFT JOIN users cu ON a.created_by = cu.id
       LEFT JOIN users du ON a.completed_by = du.id
       WHERE a.complaint_id = $1
       ORDER BY (a.status = 'open') DESC, a.due_date ASC NULLS LAST, a.id DESC`,
      [id]
    );

    // Institution response tracking is an internal record. Nothing here has been
    // sent to the institution by the portal.
    const responses = await pool.query(
      `SELECT r.*, u.name AS requested_by_name, ru.name AS recorded_by_name,
              CASE WHEN r.status = 'awaiting' AND r.due_date IS NOT NULL AND r.due_date < NOW()::date
                   THEN TRUE ELSE FALSE END AS overdue
       FROM institution_response_requests r
       LEFT JOIN users u ON r.requested_by = u.id
       LEFT JOIN users ru ON r.recorded_by = ru.id
       WHERE r.complaint_id = $1
       ORDER BY r.requested_on DESC, r.id DESC`,
      [id]
    );

    res.json({
      complaint: row,
      history: history.rows,
      transfers: transfers.rows,
      overlaps: overlaps.rows,
      related: related.rows,
      related_hidden_count: Math.max(0, others.rows[0].n - related.rows.length),
      coordination,
      next_actions: nextActions.rows,
      institution_responses: responses.rows,
      can_coordinate: canCoordinate(req.user),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ------------------------------------------------------------- case movement */

const updateComplaintStatus = async (req, res) => {
  const { id } = req.params;
  const {
    status, remarks, next_action, last_action,
    transferred_to_bureau, transferred_to_officer, transfer_reason, transfer_remarks,
  } = req.body;

  if (!STATUSES.includes(status)) {
    return res.status(400).json({ message: `Invalid status. Allowed: ${STATUSES.join(', ')}` });
  }

  const knownBureaus = await distinctBureaus();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const curr = await client.query(
      `SELECT c.*, i.region AS inst_region FROM complaints c
       JOIN institutions i ON c.institution_id = i.id WHERE c.id = $1`,
      [id]
    );
    if (curr.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Not found.' });
    }

    const complaint = curr.rows[0];
    if (!inScope(req.user, complaint)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your assigned bureau or region.' });
    }

    const isTransfer = status === 'transferred';
    if (isTransfer) {
      if (!transferred_to_bureau) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'A transfer needs a receiving bureau.' });
      }
      if (!knownBureaus.includes(transferred_to_bureau)) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: `Unknown bureau: ${transferred_to_bureau}` });
      }
      if (transferred_to_bureau === complaint.assigned_bureau) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'The receiving bureau is the same as the current bureau.' });
      }
    }

    let updateQuery = `UPDATE complaints SET status=$1, last_action=$2, next_action=$3, last_action_date=NOW(), updated_at=NOW()`;
    const params = [status, last_action || remarks || `Status changed to ${STATUS_LABELS[status]}`, next_action || null];
    let idx = 4;

    if (isTransfer) {
      updateQuery += `, assigned_bureau=$${idx++}, transfer_reason=$${idx++}, assigned_officer=$${idx++}`;
      params.push(transferred_to_bureau, transfer_reason || null, transferred_to_officer || null);
    }
    updateQuery += ` WHERE id=$${idx}`;
    params.push(id);
    await client.query(updateQuery, params);

    const description = isTransfer
      ? `Case transferred from ${complaint.assigned_bureau} to ${transferred_to_bureau}`
      : status === 'escalated' ? 'Case escalated' : `Status changed to ${STATUS_LABELS[status]}`;

    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [id, isTransfer ? 'transfer' : status === 'escalated' ? 'escalation' : 'status_change',
        description, req.user.id, req.user.bureau_cell, transfer_remarks || remarks || null, status]
    );

    if (isTransfer) {
      // Append-only: earlier movement records are never rewritten.
      await client.query(
        `INSERT INTO case_transfers
          (complaint_id, from_bureau, to_bureau, from_officer, to_officer, transferred_by, reason, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [id, complaint.assigned_bureau, transferred_to_bureau, complaint.assigned_officer || null,
          transferred_to_officer || null, req.user.id, transfer_reason || null, transfer_remarks || remarks || null]
      );

      if (transferred_to_officer) {
        await notifyUsers([transferred_to_officer],
          `Case ${complaint.case_id} transferred to you from ${complaint.assigned_bureau}`, 'transfer', complaint.id, client);
      } else {
        const admins = await bureauAdministrators(transferred_to_bureau, client);
        await notifyUsers(admins,
          `Case ${complaint.case_id} transferred to ${transferred_to_bureau} without an assigned officer.`, 'transfer', complaint.id, client);
      }

      await detectOverlap(parseInt(id, 10), complaint.institution_id, transferred_to_bureau, client);
    }

    await client.query('COMMIT');
    res.json({ message: `Status updated to ${STATUS_LABELS[status]}.` });

    if (status === 'escalated') {
      pool.query(`SELECT id FROM users WHERE role IN ('senior_management', 'admin')`)
        .then(async ({ rows: targets }) => {
          const instRes = await pool.query('SELECT name FROM institutions WHERE id = $1', [complaint.institution_id]);
          const instName = instRes.rows[0]?.name || 'Unknown';
          const msg = `Escalation Alert: Case ${complaint.case_id} for "${instName}" has been escalated and requires senior review.`;
          await notifyUsers(targets.map((u) => u.id), msg, 'escalation', complaint.id);
        })
        .catch((err) => console.error('Escalation notification error (non-fatal):', err.message));
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

const addRemark = async (req, res) => {
  const { id } = req.params;
  const { remarks, next_action } = req.body;
  if (!remarks || !remarks.trim()) return res.status(400).json({ message: 'A remark is required.' });
  try {
    const curr = await pool.query(
      `SELECT c.*, i.region AS inst_region FROM complaints c JOIN institutions i ON c.institution_id = i.id WHERE c.id = $1`,
      [id]
    );
    if (curr.rows.length === 0) return res.status(404).json({ message: 'Not found.' });
    if (!inScope(req.user, curr.rows[0])) {
      return res.status(403).json({ message: 'This case is outside your assigned bureau or region.' });
    }

    await pool.query(
      `UPDATE complaints SET last_action=$1, next_action=$2, last_action_date=NOW(), updated_at=NOW() WHERE id=$3`,
      [remarks, next_action || null, id]
    );
    const doc_url = req.file ? `/uploads/${req.file.filename}` : null;
    const doc_name = req.file ? req.file.originalname : null;
    await pool.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, document_url, document_name)
       VALUES ($1,'remark',$2,$3,$4,$5,$6,$7)`,
      [id, remarks, req.user.id, req.user.bureau_cell, remarks, doc_url, doc_name]
    );
    res.json({ message: 'Remark added.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* ------------------------------------------------------------ coordination */

// POST /api/complaints/:id/coordinate — mark a case coordinated with a note.
const coordinateCase = async (req, res) => {
  const { id } = req.params;
  const { note, is_coordinated } = req.body;
  try {
    if (!canCoordinate(req.user) && !isUnrestricted(req.user)) {
      return res.status(403).json({ message: 'Only coordinating roles can record coordination decisions.' });
    }
    const curr = await pool.query(
      `SELECT c.*, i.region AS inst_region FROM complaints c JOIN institutions i ON c.institution_id = i.id WHERE c.id = $1`,
      [id]
    );
    if (curr.rows.length === 0) return res.status(404).json({ message: 'Not found.' });
    const complaint = curr.rows[0];

    const flag = is_coordinated === false ? false : true;
    await pool.query(
      `UPDATE complaints SET is_coordinated=$1, coordinated_at=CASE WHEN $1 THEN NOW() ELSE NULL END,
       coordinated_by=CASE WHEN $1 THEN $2 ELSE NULL END WHERE id=$3`,
      [flag, req.user.id, id]
    );
    await pool.query(
      `INSERT INTO coordination_notes (institution_id, complaint_id, note_type, note, created_by)
       VALUES ($1,$2,$3,$4,$5)`,
      [complaint.institution_id, id, flag ? 'case_coordinated' : 'case_reopened', note || null, req.user.id]
    );
    res.json({ message: flag ? 'Case marked coordinated.' : 'Case coordination re-opened.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// GET /api/complaints/institutions/:id/coordination
const getInstitutionCoordination = async (req, res) => {
  const { id } = req.params;
  try {
    const inst = await pool.query('SELECT * FROM institutions WHERE id = $1', [id]);
    if (inst.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });

    // Aggregates per bureau are safe for every role: they carry no case data.
    const perBureau = await pool.query(
      `SELECT assigned_bureau, COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status NOT IN ('disposed'))::int AS active,
              COUNT(*) FILTER (WHERE expected_disposal_date < NOW() AND status NOT IN ('disposed'))::int AS overdue
       FROM complaints WHERE institution_id = $1 GROUP BY assigned_bureau ORDER BY assigned_bureau`,
      [id]
    );

    const scope = buildScope(req.user, 'c', 2);
    const cases = await pool.query(
      `SELECT c.id, c.case_id, c.assigned_bureau, c.status, c.category, c.priority,
              c.date_of_receipt, c.expected_disposal_date, c.is_coordinated, u.name AS officer_name,
              CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END AS sla_breached
       FROM complaints c JOIN institutions i ON c.institution_id = i.id
       LEFT JOIN users u ON c.assigned_officer = u.id
       WHERE c.institution_id = $1 AND ${scope.sql}
       ORDER BY c.submitted_at DESC`,
      [id, ...scope.params]
    );

    const notes = canCoordinate(req.user) || isUnrestricted(req.user)
      ? (await pool.query(
        `SELECT n.*, u.name AS created_by_name FROM coordination_notes n
         LEFT JOIN users u ON n.created_by = u.id WHERE n.institution_id = $1
         ORDER BY n.created_at DESC`, [id]
      )).rows
      : [];

    res.json({
      institution: {
        id: inst.rows[0].id, name: inst.rows[0].name, aicte_id: inst.rows[0].aicte_id,
        region: inst.rows[0].region, lead_bureau: inst.rows[0].lead_bureau,
        coordination_status: inst.rows[0].coordination_status || 'open',
        coordinated_at: inst.rows[0].coordinated_at,
        coordinating_officer: inst.rows[0].coordinating_officer || null,
        coordinating_officer_name: inst.rows[0].coordinating_officer
          ? (await pool.query('SELECT name FROM users WHERE id = $1', [inst.rows[0].coordinating_officer])).rows[0]?.name || null
          : null,
      },
      per_bureau: perBureau.rows,
      cases: cases.rows,
      hidden_case_count: Math.max(0, perBureau.rows.reduce((a, r) => a + r.total, 0) - cases.rows.length),
      notes,
      can_coordinate: canCoordinate(req.user),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// POST /api/complaints/institutions/:id/coordination
const recordCoordination = async (req, res) => {
  const { id } = req.params;
  const { note, lead_bureau, mark_coordinated, note_type } = req.body;
  try {
    if (!canCoordinate(req.user) && !isUnrestricted(req.user)) {
      return res.status(403).json({ message: 'Only coordinating roles can record coordination decisions.' });
    }
    const inst = await pool.query('SELECT * FROM institutions WHERE id = $1', [id]);
    if (inst.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });

    if (lead_bureau && !OVERLAP_BUREAUS.includes(lead_bureau)) {
      return res.status(400).json({ message: 'Lead bureau must be RB or PGRC.' });
    }
    if (!note && !lead_bureau && mark_coordinated === undefined) {
      return res.status(400).json({ message: 'Nothing to record.' });
    }

    if (lead_bureau) {
      await pool.query('UPDATE institutions SET lead_bureau = $1 WHERE id = $2', [lead_bureau, id]);
      await pool.query(
        `INSERT INTO coordination_notes (institution_id, note_type, note, lead_bureau, created_by)
         VALUES ($1,'lead_bureau',$2,$3,$4)`,
        [id, note || `Lead bureau set to ${lead_bureau}`, lead_bureau, req.user.id]
      );
    }

    if (mark_coordinated !== undefined) {
      const flag = !!mark_coordinated;
      await pool.query(
        `UPDATE institutions SET coordination_status=$1,
           coordinated_at = CASE WHEN $2 THEN NOW() ELSE NULL END,
           coordinated_by = CASE WHEN $2 THEN $3::int ELSE NULL END
         WHERE id=$4`,
        [flag ? 'coordinated' : 'open', flag, req.user.id, id]
      );
      await pool.query(
        `INSERT INTO coordination_notes (institution_id, note_type, note, created_by)
         VALUES ($1,$2,$3,$4)`,
        [id, flag ? 'coordinated' : 'reopened', note || (flag ? 'Overlap coordinated' : 'Coordination re-opened'), req.user.id]
      );
      if (flag) {
        await pool.query(
          `UPDATE complaints SET is_coordinated = TRUE, coordinated_at = NOW(), coordinated_by = $1
           WHERE institution_id = $2 AND status NOT IN ('disposed')`,
          [req.user.id, id]
        );
      }
    }

    if (note && !lead_bureau && mark_coordinated === undefined) {
      await pool.query(
        `INSERT INTO coordination_notes (institution_id, note_type, note, created_by)
         VALUES ($1,$2,$3,$4)`,
        [id, note_type === 'decision' ? 'decision' : 'remark', note, req.user.id]
      );
    }

    res.json({ message: 'Coordination recorded.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* --------------------------------------------------------- overlap / RB+PGRC */

// GET /api/complaints/institution-overlaps
// Institutions where RB and PGRC both hold active cases. Aggregates are visible
// to every signed-in role; case rows are limited to the caller's scope.
const getInstitutionOverlaps = async (req, res) => {
  try {
    // The register is for the bureaus that must coordinate. Other roles see only
    // the institutions they already work on, and regional officers only their region.
    let instScope = '1=1';
    const instParams = [];
    if (req.user.role === 'regional_officer') {
      if (!req.user.region) instScope = '1=0';
      else { instScope = 'i.region = $1'; instParams.push(req.user.region); }
    } else if (req.user.role === 'bureau_officer') {
      if (!req.user.bureau_cell) instScope = '1=0';
      else {
        instScope = `EXISTS (SELECT 1 FROM complaints c3 WHERE c3.institution_id = i.id
                     AND c3.assigned_bureau = $1 AND c3.status NOT IN ('disposed'))`;
        instParams.push(req.user.bureau_cell);
      }
    } else if (!['admin', 'senior_management', 'rb_officer', 'pgrc_officer'].includes(req.user.role)) {
      instScope = '1=0';
    }

    const { rows: institutions } = await pool.query(`
      SELECT i.id, i.name, i.aicte_id, i.region, i.lead_bureau, i.coordination_status,
             i.coordinating_officer,
             (SELECT name FROM users WHERE id = i.coordinating_officer) AS coordinating_officer_name,
             COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'RB')::int AS rb_active,
             COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'PGRC')::int AS pgrc_active,
             COUNT(c.id)::int AS active_total,
             COUNT(c.id) FILTER (WHERE c.expected_disposal_date < NOW())::int AS overdue,
             MAX(c.updated_at) AS last_activity
      FROM institutions i
      JOIN complaints c ON c.institution_id = i.id AND c.status NOT IN ('disposed')
      WHERE c.assigned_bureau IN ('RB','PGRC') AND ${instScope}
      GROUP BY i.id, i.name, i.aicte_id, i.region, i.lead_bureau, i.coordination_status, i.coordinating_officer
      HAVING COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'RB') > 0
         AND COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'PGRC') > 0
      ORDER BY (COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'RB') + COUNT(c.id) FILTER (WHERE c.assigned_bureau = 'PGRC')) DESC,
               i.name ASC
    `, instParams);

    if (institutions.length === 0) {
      return res.json({ institutions: [], can_coordinate: canCoordinate(req.user) });
    }

    const scope = buildScope(req.user, 'c', 2);
    const ids = institutions.map((i) => i.id);
    const { rows: cases } = await pool.query(
      `SELECT c.id, c.institution_id, c.case_id, c.assigned_bureau, c.status, c.category, c.priority,
              c.date_of_receipt, c.expected_disposal_date, c.is_coordinated, u.name AS officer_name,
              CASE WHEN c.expected_disposal_date < NOW() AND c.status NOT IN ('disposed') THEN TRUE ELSE FALSE END AS sla_breached
       FROM complaints c JOIN institutions i ON c.institution_id = i.id
       LEFT JOIN users u ON c.assigned_officer = u.id
       WHERE c.institution_id = ANY($1::int[]) AND c.status NOT IN ('disposed') AND ${scope.sql}
       ORDER BY c.submitted_at DESC`,
      [ids, ...scope.params]
    );

    const notes = canCoordinate(req.user) || isUnrestricted(req.user)
      ? (await pool.query(
        `SELECT n.institution_id, n.note, n.note_type, n.lead_bureau, n.created_at, u.name AS created_by_name
         FROM coordination_notes n LEFT JOIN users u ON n.created_by = u.id
         WHERE n.institution_id = ANY($1::int[]) ORDER BY n.created_at DESC`, [ids]
      )).rows
      : [];

    const payload = institutions.map((inst) => {
      const instCases = cases.filter((c) => c.institution_id === inst.id);
      return {
        ...inst,
        cases: instCases,
        hidden_case_count: Math.max(0, inst.active_total - instCases.length),
        latest_note: notes.find((n) => n.institution_id === inst.id) || null,
      };
    });

    res.json({ institutions: payload, can_coordinate: canCoordinate(req.user) });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const resolveOverlap = async (req, res) => {
  const { id } = req.params;
  const { resolution_note } = req.body;
  try {
    if (!canCoordinate(req.user) && !isUnrestricted(req.user)) {
      return res.status(403).json({ message: 'Only coordinating roles can resolve an overlap.' });
    }
    const flag = await pool.query('SELECT * FROM overlap_flags WHERE id = $1', [id]);
    if (flag.rows.length === 0) return res.status(404).json({ message: 'Overlap not found.' });

    await pool.query(
      'UPDATE overlap_flags SET is_resolved=TRUE, resolved_at=NOW(), resolved_by=$1, resolution_note=$2 WHERE id=$3',
      [req.user.id, resolution_note || null, id]
    );
    await pool.query(
      `INSERT INTO coordination_notes (institution_id, complaint_id, note_type, note, created_by)
       VALUES ($1,$2,'overlap_resolved',$3,$4)`,
      [flag.rows[0].institution_id, flag.rows[0].complaint_id_1, resolution_note || 'Overlap resolved', req.user.id]
    );
    res.json({ message: 'Overlap resolved.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// Pairwise flags stay available, but only rows the caller may see are returned.
const getOverlapAlerts = async (req, res) => {
  try {
    const scope = buildScope(req.user, 'c1', 1);
    const result = await pool.query(
      `SELECT o.*, i.name as institution_name, i.aicte_id, i.lead_bureau, i.coordination_status,
              c1.case_id as case1_id, c1.assigned_bureau as bureau1, c1.status as status1, c1.category as cat1,
              c2.case_id as case2_id, c2.assigned_bureau as bureau2, c2.status as status2, c2.category as cat2,
              u.name as resolved_by_name
       FROM overlap_flags o
       JOIN institutions i ON o.institution_id = i.id
       JOIN complaints c1 ON o.complaint_id_1 = c1.id
       JOIN complaints c2 ON o.complaint_id_2 = c2.id
       LEFT JOIN users u ON o.resolved_by = u.id
       WHERE ${scope.sql}
       ORDER BY o.is_resolved ASC, o.detected_at DESC`,
      scope.params
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* -------------------------------------------------------------- notifications */

const getNotifications = async (req, res) => {
  const { unread_only } = req.query;
  try {
    const result = await pool.query(
      `SELECT n.*, c.case_id FROM notifications n
       LEFT JOIN complaints c ON n.complaint_id = c.id
       WHERE n.user_id = $1 ${unread_only === 'true' ? 'AND n.is_read = FALSE' : ''}
       ORDER BY n.created_at DESC LIMIT 100`,
      [req.user.id]
    );
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const markNotificationsRead = async (req, res) => {
  const { id } = req.body || {};
  try {
    if (id) {
      await pool.query('UPDATE notifications SET is_read=TRUE WHERE user_id=$1 AND id=$2', [req.user.id, id]);
    } else {
      await pool.query('UPDATE notifications SET is_read=TRUE WHERE user_id=$1', [req.user.id]);
    }
    res.json({ message: 'Done.' });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

/* --------------------------------------------------------------- institutions */

const getInstitutions = async (req, res) => {
  const { search } = req.query;
  try {
    let q = 'SELECT * FROM institutions WHERE 1=1';
    const p = [];
    if (search) { q += ' AND (name ILIKE $1 OR aicte_id ILIKE $1)'; p.push(`%${search}%`); }
    q += ' ORDER BY name LIMIT 50';
    const result = await pool.query(q, p);
    res.json(result.rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const createInstitution = async (req, res) => {
  const { aicte_id, name, address, region, state, type } = req.body;
  if (!aicte_id || !name) return res.status(400).json({ message: 'AICTE ID and name are required.' });
  try {
    const result = await pool.query(
      'INSERT INTO institutions (aicte_id, name, address, region, state, type) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [aicte_id, name, address, region, state, type]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    if (err.code === '23505') return res.status(400).json({ message: 'AICTE ID already exists.' });
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const updateInstitution = async (req, res) => {
  const { id } = req.params;
  const { name, address, region, state, type } = req.body;
  try {
    const result = await pool.query(
      'UPDATE institutions SET name=$1, address=$2, region=$3, state=$4, type=$5 WHERE id=$6 RETURNING *',
      [name, address, region, state, type, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

const getInstitutionProfile = async (req, res) => {
  const { id } = req.params;
  try {
    const inst = await pool.query(
      `SELECT i.*, (SELECT name FROM users WHERE id = i.coordinating_officer) AS coordinating_officer_name
       FROM institutions i WHERE i.id = $1`,
      [id]
    );
    if (inst.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });

    // Aggregate counters carry no case data and stay visible to every role.
    const stats = await pool.query(`
      SELECT COUNT(*)::int as total,
        COUNT(*) FILTER (WHERE status='pending')::int as pending,
        COUNT(*) FILTER (WHERE status='under_process')::int as under_process,
        COUNT(*) FILTER (WHERE status='transferred')::int as transferred,
        COUNT(*) FILTER (WHERE status='escalated')::int as escalated,
        COUNT(*) FILTER (WHERE status='disposed')::int as disposed,
        COUNT(*) FILTER (WHERE expected_disposal_date < NOW() AND status != 'disposed')::int as sla_breached
      FROM complaints WHERE institution_id = $1
    `, [id]);

    const scope = buildScope(req.user, 'c', 2);
    const complaints = await pool.query(`
      SELECT c.*, u.name as officer_name,
             CASE WHEN c.expected_disposal_date < NOW() AND c.status != 'disposed' THEN TRUE ELSE FALSE END as sla_breached
      FROM complaints c JOIN institutions i ON c.institution_id = i.id
      LEFT JOIN users u ON c.assigned_officer = u.id
      WHERE c.institution_id = $1 AND ${scope.sql}
      ORDER BY c.submitted_at DESC
    `, [id, ...scope.params]);

    const perBureau = await pool.query(
      `SELECT assigned_bureau, COUNT(*)::int AS total,
              COUNT(*) FILTER (WHERE status NOT IN ('disposed'))::int AS active
       FROM complaints WHERE institution_id = $1 GROUP BY assigned_bureau ORDER BY assigned_bureau`,
      [id]
    );

    const overlaps = await pool.query(
      'SELECT COUNT(*)::int as count FROM overlap_flags WHERE institution_id = $1 AND is_resolved = FALSE', [id]
    );

    res.json({
      institution: inst.rows[0],
      stats: stats.rows[0],
      complaints: complaints.rows,
      hidden_case_count: Math.max(0, stats.rows[0].total - complaints.rows.length),
      per_bureau: perBureau.rows,
      active_overlaps: overlaps.rows[0].count,
      can_coordinate: canCoordinate(req.user),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};


/* ------------------------------------------- duplicate review and case links */

// Nothing in this section merges, moves or deletes a complaint. A confirmation
// records what a reviewer decided; a link records which case is the lead. Both
// leave every original case, its history and its documents untouched.

const DUPLICATE_SIMILARITY_THRESHOLD = 0.5;
const DUPLICATE_CANDIDATE_LIMIT = 25;

const logAudit = async (client, { actorId, action, entity, entityId, detail }) => {
  await client.query(
    'INSERT INTO audit_log (actor_id, action, entity, entity_id, detail) VALUES ($1,$2,$3,$4,$5)',
    [actorId || null, action, entity, entityId || null, detail ? JSON.stringify(detail) : null]
  );
};

const loadCaseForScope = async (client, id) => {
  const { rows } = await client.query(
    `SELECT c.id, c.case_id, c.status, c.assigned_bureau, c.assigned_officer,
            c.institution_id, i.region AS inst_region, i.name AS institution_name
     FROM complaints c JOIN institutions i ON c.institution_id = i.id
     WHERE c.id = $1`,
    [id]
  );
  return rows[0] || null;
};

// GET /api/complaints/institutions/:id/duplicate-candidates
const getInstitutionDuplicateCandidates = async (req, res) => {
  const { id } = req.params;
  try {
    const inst = await pool.query('SELECT id, name, state, region FROM institutions WHERE id = $1', [id]);
    if (inst.rows.length === 0) return res.status(404).json({ message: 'Institution not found.' });

    const { rows } = await pool.query(
      `SELECT i2.id, i2.aicte_id, i2.name, i2.state, i2.region, i2.address,
              similarity(i1.name, i2.name) AS similarity,
              (upper(btrim(coalesce(i1.state,''))) = upper(btrim(coalesce(i2.state,'')))
               AND btrim(coalesce(i1.state,'')) <> '') AS same_state,
              d.id AS review_id, d.status AS review_status, d.note AS review_note,
              d.reviewed_at, u.name AS reviewed_by_name
       FROM institutions i1
       JOIN institutions i2 ON i2.id <> i1.id AND similarity(i1.name, i2.name) >= $2
       LEFT JOIN institution_duplicate_candidates d
         ON d.institution_id_1 = LEAST(i1.id, i2.id)
        AND d.institution_id_2 = GREATEST(i1.id, i2.id)
       LEFT JOIN users u ON d.reviewed_by = u.id
       WHERE i1.id = $1
       ORDER BY same_state DESC, similarity DESC, i2.name ASC
       LIMIT $3`,
      [id, DUPLICATE_SIMILARITY_THRESHOLD, DUPLICATE_CANDIDATE_LIMIT]
    );

    res.json({
      institution: inst.rows[0],
      candidates: rows,
      can_review: WRITE_ROLES.includes(req.user.role),
      note: 'A similar name is a suggestion, not a match. Different states mean different institutions.',
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// POST /api/complaints/institutions/:id/duplicate-review
// body: { other_institution_id, status: 'confirmed_same' | 'confirmed_distinct', note }
const reviewInstitutionDuplicate = async (req, res) => {
  const { id } = req.params;
  const { other_institution_id, status, note } = req.body || {};
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot review duplicates.' });
  }
  if (!['confirmed_same', 'confirmed_distinct'].includes(status)) {
    return res.status(400).json({ message: 'status must be confirmed_same or confirmed_distinct.' });
  }
  const other = parseInt(other_institution_id, 10);
  const self = parseInt(id, 10);
  if (!other || !self) return res.status(400).json({ message: 'Both institution ids are required.' });
  if (other === self) return res.status(400).json({ message: 'An institution cannot be compared with itself.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const both = await client.query(
      'SELECT id, name, state FROM institutions WHERE id IN ($1, $2)',
      [self, other]
    );
    if (both.rows.length !== 2) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'One of the institutions does not exist.' });
    }
    const a = both.rows.find((r) => r.id === Math.min(self, other));
    const b = both.rows.find((r) => r.id === Math.max(self, other));
    const sameState = !!a.state && !!b.state && a.state.trim().toLowerCase() === b.state.trim().toLowerCase();

    const sim = await client.query('SELECT similarity($1, $2) AS s', [a.name, b.name]);

    const saved = await client.query(
      `INSERT INTO institution_duplicate_candidates
         (institution_id_1, institution_id_2, similarity, same_state, status, reviewed_by, reviewed_at, note)
       VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7)
       ON CONFLICT (institution_id_1, institution_id_2) DO UPDATE
         SET status = EXCLUDED.status, reviewed_by = EXCLUDED.reviewed_by,
             reviewed_at = NOW(), note = EXCLUDED.note
       RETURNING *`,
      [Math.min(self, other), Math.max(self, other), sim.rows[0].s, sameState, status, req.user.id, note || null]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: 'institution_duplicate_' + status,
      entity: 'institution',
      entityId: Math.min(self, other),
      detail: { institution_id_1: Math.min(self, other), institution_id_2: Math.max(self, other), same_state: sameState, note: note || null },
    });

    const activeCases = await client.query(
      `SELECT institution_id, COUNT(*)::int AS n FROM complaints
       WHERE institution_id IN ($1, $2) AND status <> 'disposed'
       GROUP BY institution_id`,
      [self, other]
    );

    await client.query('COMMIT');
    res.json({
      review: saved.rows[0],
      active_cases: activeCases.rows,
      message: status === 'confirmed_same'
        ? 'Marked as the same institution. Cases are not merged; link them individually if they describe the same matter.'
        : 'Marked as different institutions.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// GET /api/complaints/:id/links
const getCaseLinks = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'Invalid case id.' });
  try {
    const self = await loadCaseForScope(pool, id);
    if (!self) return res.status(404).json({ message: 'Case not found.' });
    if (!inScope(req.user, self)) return res.status(403).json({ message: 'This case is outside your scope.' });

    const asChild = await pool.query(
      `SELECT l.id AS link_id, l.lead_complaint_id, l.linked_at, l.note, u.name AS linked_by_name,
              c.case_id AS lead_case_id, c.status AS lead_status, c.assigned_bureau AS lead_bureau,
              i.region AS lead_region
       FROM case_links l
       JOIN complaints c ON c.id = l.lead_complaint_id
       JOIN institutions i ON i.id = c.institution_id
       LEFT JOIN users u ON l.linked_by = u.id
       WHERE l.complaint_id = $1 AND l.is_active`,
      [id]
    );
    const leadRow = asChild.rows[0] || null;
    const leadVisible = leadRow
      ? inScope(req.user, { assigned_bureau: leadRow.lead_bureau, inst_region: leadRow.lead_region })
      : false;

    const childrenRaw = await pool.query(
      `SELECT l.id AS link_id, l.complaint_id, l.linked_at, l.note, u.name AS linked_by_name,
              c.case_id, c.status, c.assigned_bureau, c.category, i.region AS inst_region
       FROM case_links l
       JOIN complaints c ON c.id = l.complaint_id
       JOIN institutions i ON i.id = c.institution_id
       LEFT JOIN users u ON l.linked_by = u.id
       WHERE l.lead_complaint_id = $1 AND l.is_active
       ORDER BY c.case_id`,
      [id]
    );
    const children = childrenRaw.rows.filter((r) => inScope(req.user, r));

    res.json({
      lead: leadVisible ? {
        link_id: leadRow.link_id,
        complaint_id: leadRow.lead_complaint_id,
        case_id: leadRow.lead_case_id,
        status: leadRow.lead_status,
        assigned_bureau: leadRow.lead_bureau,
        linked_at: leadRow.linked_at,
        linked_by_name: leadRow.linked_by_name,
        note: leadRow.note,
      } : null,
      lead_out_of_scope: !!leadRow && !leadVisible,
      linked_cases: children,
      hidden_linked_cases: childrenRaw.rows.length - children.length,
      can_link: WRITE_ROLES.includes(req.user.role),
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// POST /api/complaints/:id/link   body: { lead_complaint_id, note }
const linkCaseToLead = async (req, res) => {
  const childId = parseInt(req.params.id, 10);
  let leadId = parseInt(req.body && req.body.lead_complaint_id, 10);
  const leadCaseId = req.body && req.body.lead_case_id ? String(req.body.lead_case_id).trim() : null;
  const note = (req.body && req.body.note) || null;
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot link cases.' });
  }
  if (!childId || (!leadId && !leadCaseId)) {
    return res.status(400).json({ message: 'A lead case id is required.' });
  }
  if (leadId && childId === leadId) return res.status(400).json({ message: 'A case cannot be its own lead.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const child = await loadCaseForScope(client, childId);
    if (!leadId && leadCaseId) {
      const found = await client.query('SELECT id FROM complaints WHERE case_id = $1', [leadCaseId]);
      if (found.rows.length) leadId = found.rows[0].id;
    }
    if (!leadId) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'No case with that case id.' });
    }
    if (leadId === childId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'A case cannot be its own lead.' });
    }
    const lead = await loadCaseForScope(client, leadId);
    if (!child || !lead) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, child) || !inScope(req.user, lead)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Both cases must be inside your scope.' });
    }
    if (child.status === 'disposed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'A disposed case cannot be linked.' });
    }

    const existing = await client.query(
      'SELECT lead_complaint_id FROM case_links WHERE complaint_id = $1 AND is_active',
      [childId]
    );
    if (existing.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This case is already linked to a lead case. Unlink it first.' });
    }

    const leadIsChild = await client.query(
      'SELECT 1 FROM case_links WHERE complaint_id = $1 AND is_active',
      [leadId]
    );
    if (leadIsChild.rows.length) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'That case is itself linked under another lead. Chains are not allowed.' });
    }

    const inserted = await client.query(
      `INSERT INTO case_links (complaint_id, lead_complaint_id, linked_by, note)
       VALUES ($1,$2,$3,$4) RETURNING *`,
      [childId, leadId, req.user.id, note]
    );

    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, new_status)
       VALUES ($1,'linked',$2,$3,$4,$5)`,
      [childId, `Linked under lead case ${lead.case_id}`, req.user.id, child.assigned_bureau, child.status]
    );
    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, new_status)
       VALUES ($1,'lead_for',$2,$3,$4,$5)`,
      [leadId, `Lead case for ${child.case_id}`, req.user.id, lead.assigned_bureau, lead.status]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: 'case_linked',
      entity: 'complaint',
      entityId: childId,
      detail: { child_case: child.case_id, lead_case: lead.case_id, note },
    });

    const notify = [];
    if (lead.assigned_officer && lead.assigned_officer !== req.user.id) {
      notify.push([lead.assigned_officer, `Case ${child.case_id} was linked under your lead case ${lead.case_id}.`, 'overlap', childId]);
    }
    for (const row of notify) {
      await client.query(
        'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,$4)',
        row
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ link: inserted.rows[0], message: `Linked ${child.case_id} under ${lead.case_id}.` });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') {
      return res.status(409).json({ message: 'That pair is already linked.' });
    }
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// POST /api/complaints/:id/unlink
const unlinkCase = async (req, res) => {
  const childId = parseInt(req.params.id, 10);
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot unlink cases.' });
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const child = await loadCaseForScope(client, childId);
    if (!child) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, child)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }
    const closed = await client.query(
      `UPDATE case_links SET is_active = FALSE, unlinked_by = $1, unlinked_at = NOW()
       WHERE complaint_id = $2 AND is_active RETURNING lead_complaint_id`,
      [req.user.id, childId]
    );
    if (!closed.rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'This case is not linked to a lead case.' });
    }
    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, new_status)
       VALUES ($1,'unlinked',$2,$3,$4,$5)`,
      [childId, 'Unlinked from its lead case', req.user.id, child.assigned_bureau, child.status]
    );
    await logAudit(client, {
      actorId: req.user.id,
      action: 'case_unlinked',
      entity: 'complaint',
      entityId: childId,
      detail: { child_case: child.case_id, lead_complaint_id: closed.rows[0].lead_complaint_id },
    });
    await client.query('COMMIT');
    res.json({ message: 'Unlinked. The case keeps its own record and history.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

/* --------------------------------------------- workflow gaps (migration 005) */

// Cross-bureau coordination, complaint-to-complaint comparison, next actions
// with their own owner and deadline, and institution response tracking.
//
// Nothing here merges, moves, deletes or sends anything. A coordination
// assignment is a new row in an append-only history, a similarity review is a
// reviewer's recorded decision, a next action is a follow-up inside the case,
// and an institution response is an internal record of a request made and a
// reply received. The portal never contacts an institution.

const isoDate = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const s = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return undefined; // undefined = invalid input
  const d = new Date(`${s}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? undefined : s;
};

const todayIso = () => new Date().toISOString().slice(0, 10);

const parseUserId = (value) => {
  if (value === undefined || value === null || value === '') return null;
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : NaN;
};

// ------------------------------------------------------- 1. coordination --

// POST /api/complaints/institutions/:id/coordinator
// body: { coordinator_id, status, note }
// Assigns a named coordinating officer and/or moves the coordination status.
// Each change appends to coordination_assignments; the previous coordinator and
// status stay in the history.
const assignCoordinatingOfficer = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'Invalid institution id.' });
  if (!canCoordinate(req.user)) {
    return res.status(403).json({
      message: 'Only administrators, RB officers and PGRC officers can assign a coordinating officer.',
    });
  }

  const body = req.body || {};
  const coordinatorId = parseUserId(body.coordinator_id);
  const status = body.status ? String(body.status) : null;
  const note = body.note ? String(body.note).trim() : null;

  if (Number.isNaN(coordinatorId)) return res.status(400).json({ message: 'Invalid coordinator id.' });
  if (!coordinatorId && !status) {
    return res.status(400).json({ message: 'Choose a coordinating officer or a coordination status.' });
  }
  if (status && !COORDINATION_STATUSES.includes(status)) {
    return res.status(400).json({ message: `Unknown coordination status. Allowed: ${COORDINATION_STATUSES.join(', ')}` });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const inst = await client.query(
      'SELECT id, name, lead_bureau, coordination_status, coordinating_officer FROM institutions WHERE id = $1',
      [id]
    );
    if (inst.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Institution not found.' });
    }
    const current = inst.rows[0];

    let coordinatorName = null;
    if (coordinatorId) {
      const officer = await client.query('SELECT id, name, role, is_active FROM users WHERE id = $1', [coordinatorId]);
      if (officer.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'No officer with that id.' });
      }
      if (officer.rows[0].is_active === false) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'That account is inactive.' });
      }
      if (!COORDINATOR_ROLES.includes(officer.rows[0].role)) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          message: 'A coordinating officer must be an administrator, an RB officer or a PGRC officer.',
        });
      }
      coordinatorName = officer.rows[0].name;
    }

    const nextCoordinator = coordinatorId || current.coordinating_officer || null;
    const nextStatus = status || current.coordination_status || 'open';
    if (nextStatus === 'assigned' && !nextCoordinator) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Choose a coordinating officer before setting that status.' });
    }
    const sameCoordinator = (coordinatorId || null) === (current.coordinating_officer || null);
    const sameStatus = nextStatus === (current.coordination_status || 'open');
    if (sameCoordinator && sameStatus && !note) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Nothing to change.' });
    }

    await client.query(
      `UPDATE institutions SET coordinating_officer = $1, coordination_status = $2::varchar,
         coordinated_at = CASE WHEN $2::varchar = 'coordinated' THEN NOW() ELSE NULL END,
         coordinated_by = CASE WHEN $2::varchar = 'coordinated' THEN $3::int ELSE NULL END
       WHERE id = $4`,
      [nextCoordinator, nextStatus, req.user.id, id]
    );

    const assignment = await client.query(
      `INSERT INTO coordination_assignments
         (institution_id, coordinator_id, previous_coordinator_id, status, note, assigned_by)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [id, nextCoordinator, current.coordinating_officer || null, nextStatus, note, req.user.id]
    );

    if (!coordinatorName && nextCoordinator) {
      const named = await client.query('SELECT name FROM users WHERE id = $1', [nextCoordinator]);
      coordinatorName = named.rows[0] ? named.rows[0].name : null;
    }
    const label = COORDINATION_STATUS_LABELS[nextStatus] || nextStatus;
    const noteText = note || `Coordination status set to ${label}`
      + (coordinatorName ? `; coordinating officer ${coordinatorName}` : '');

    await client.query(
      `INSERT INTO coordination_notes (institution_id, note_type, note, lead_bureau, created_by)
       VALUES ($1,'coordinator',$2,NULL,$3)`,
      [id, noteText, req.user.id]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: 'coordination_assigned',
      entity: 'institution',
      entityId: id,
      detail: {
        coordinator_id: nextCoordinator,
        previous_coordinator_id: current.coordinating_officer || null,
        status: nextStatus,
        note,
      },
    });

    if (nextCoordinator && nextCoordinator !== req.user.id) {
      await client.query(
        'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,NULL)',
        [nextCoordinator, `You are the coordinating officer for ${current.name} (${label}).`, 'coordination']
      );
    }

    await client.query('COMMIT');
    res.json({
      institution: {
        id,
        name: current.name,
        lead_bureau: current.lead_bureau,
        coordinating_officer: nextCoordinator,
        coordinating_officer_name: coordinatorName,
        coordination_status: nextStatus,
      },
      assignment: assignment.rows[0],
      message: `Coordination status is now ${label}.`,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// --------------------------------------------- 3. complaint comparison --

// GET /api/complaints/:id/similar
// Compares this complaint's text and category with other complaints. This is
// separate from the institution-identity check: the question here is whether two
// complaints describe the same issue, not whether two colleges are one college.
const getSimilarComplaints = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ message: 'Invalid case id.' });
  try {
    const self = await loadCaseForScope(pool, id);
    if (!self) return res.status(404).json({ message: 'Case not found.' });
    if (!inScope(req.user, self)) {
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }

    const own = await pool.query('SELECT description, category FROM complaints WHERE id = $1', [id]);
    const text = own.rows[0].description || '';
    const category = own.rows[0].category;

    const scope = buildScope(req.user, 'c', 9);
    const { rows } = await pool.query(
      `SELECT c.id, c.case_id, c.category, c.status, c.assigned_bureau, c.date_of_receipt, c.priority,
              i.name AS institution_name, i.aicte_id, i.region AS inst_region,
              (c.institution_id = $2) AS same_institution,
              (c.category = $3) AS same_category,
              ROUND(similarity(COALESCE(c.description, ''), $1)::numeric, 3) AS description_similarity,
              ROUND(($5::numeric * similarity(COALESCE(c.description, ''), $1)
                     + $6::numeric * CASE WHEN c.category = $3 THEN 1 ELSE 0 END)::numeric, 3) AS score,
              r.id AS review_id, r.status AS review_status, r.note AS review_note,
              r.reviewed_at, ru.name AS reviewed_by_name
       FROM complaints c
       JOIN institutions i ON c.institution_id = i.id
       LEFT JOIN complaint_similarity_reviews r
         ON r.complaint_id_1 = LEAST(c.id, $4::int) AND r.complaint_id_2 = GREATEST(c.id, $4::int)
       LEFT JOIN users ru ON r.reviewed_by = ru.id
       WHERE c.id <> $4 AND c.status <> 'disposed'
         AND (c.category = $3 OR similarity(COALESCE(c.description, ''), $1) >= $7)
         AND ${scope.sql}
       ORDER BY score DESC, c.date_of_receipt DESC
       LIMIT $8`,
      [text, self.institution_id, category, id,
        COMPLAINT_TEXT_WEIGHT, COMPLAINT_CATEGORY_WEIGHT, COMPLAINT_SIMILARITY_FLOOR,
        COMPLAINT_SIMILARITY_LIMIT, ...scope.params]
    );

    // Counted, never listed: suggestions outside the caller's scope.
    const total = await pool.query(
      `SELECT COUNT(*)::int AS n FROM complaints c
       WHERE c.id <> $1 AND c.status <> 'disposed'
         AND (c.category = $2 OR similarity(COALESCE(c.description, ''), $3) >= $4)`,
      [id, category, text, COMPLAINT_SIMILARITY_FLOOR]
    );

    res.json({
      case: { id: self.id, case_id: self.case_id, category, has_description: !!text.trim() },
      candidates: rows,
      hidden_candidate_count: Math.max(0, total.rows[0].n - rows.length),
      can_review: WRITE_ROLES.includes(req.user.role),
      method: {
        text_weight: COMPLAINT_TEXT_WEIGHT,
        category_weight: COMPLAINT_CATEGORY_WEIGHT,
        similarity_floor: COMPLAINT_SIMILARITY_FLOOR,
      },
      note: 'Similar wording is a suggestion, not a match. A reviewer confirms; no case is merged or closed here.',
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  }
};

// POST /api/complaints/:id/similar-review
// body: { other_complaint_id, status: 'confirmed_same_issue' | 'confirmed_distinct', note }
const reviewComplaintSimilarity = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const otherId = parseInt(req.body && req.body.other_complaint_id, 10);
  const status = req.body && req.body.status;
  const note = (req.body && req.body.note) || null;

  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot review a possible duplicate.' });
  }
  if (!id || !otherId) return res.status(400).json({ message: 'Both case ids are required.' });
  if (id === otherId) return res.status(400).json({ message: 'A case cannot be compared with itself.' });
  if (!['confirmed_same_issue', 'confirmed_distinct'].includes(status)) {
    return res.status(400).json({ message: 'status must be confirmed_same_issue or confirmed_distinct.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const both = await client.query(
      `SELECT c.id, c.case_id, c.category, c.description, c.status, c.assigned_bureau, c.assigned_officer,
              i.region AS inst_region
       FROM complaints c JOIN institutions i ON c.institution_id = i.id
       WHERE c.id IN ($1, $2)`,
      [id, otherId]
    );
    if (both.rows.length !== 2) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'One of the cases does not exist.' });
    }
    const first = both.rows.find((r) => r.id === Math.min(id, otherId));
    const second = both.rows.find((r) => r.id === Math.max(id, otherId));
    if (!inScope(req.user, first) || !inScope(req.user, second)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Both cases must be inside your scope.' });
    }

    const sim = await client.query('SELECT similarity(COALESCE($1, \'\'), COALESCE($2, \'\')) AS s',
      [first.description, second.description]);
    const sameCategory = first.category === second.category;
    const score = COMPLAINT_TEXT_WEIGHT * Number(sim.rows[0].s || 0)
      + COMPLAINT_CATEGORY_WEIGHT * (sameCategory ? 1 : 0);

    const saved = await client.query(
      `INSERT INTO complaint_similarity_reviews
         (complaint_id_1, complaint_id_2, score, same_category, status, reviewed_by, reviewed_at, note)
       VALUES ($1,$2,$3,$4,$5,$6,NOW(),$7)
       ON CONFLICT (complaint_id_1, complaint_id_2) DO UPDATE
         SET score = EXCLUDED.score, same_category = EXCLUDED.same_category,
             status = EXCLUDED.status, reviewed_by = EXCLUDED.reviewed_by,
             reviewed_at = NOW(), note = EXCLUDED.note
       RETURNING *`,
      [first.id, second.id, score.toFixed(3), sameCategory, status, req.user.id, note]
    );

    const verdict = status === 'confirmed_same_issue' ? 'same issue as' : 'not the same as';
    for (const [row, other] of [[first, second], [second, first]]) {
      await client.query(
        `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
         VALUES ($1,'similarity_review',$2,$3,$4,$5,$6)`,
        [row.id, `Reviewed as ${verdict} ${other.case_id}`, req.user.id, row.assigned_bureau, note, row.status]
      );
    }

    await logAudit(client, {
      actorId: req.user.id,
      action: `complaint_similarity_${status}`,
      entity: 'complaint',
      entityId: first.id,
      detail: { complaint_id_1: first.id, complaint_id_2: second.id, score, same_category: sameCategory, note },
    });

    const otherOfficer = second.assigned_officer !== req.user.id ? second.assigned_officer : null;
    if (otherOfficer) {
      await client.query(
        'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,$4)',
        [otherOfficer, `Case ${second.case_id} was reviewed against ${first.case_id} and marked ${verdict}.`, 'similarity', second.id]
      );
    }

    await client.query('COMMIT');
    res.json({
      review: saved.rows[0],
      message: status === 'confirmed_same_issue'
        ? 'Recorded as the same issue. Both cases stay separate; link one under the other if one should lead.'
        : 'Recorded as different issues.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// ----------------------------------------------- 5. next actions --

// POST /api/complaints/:id/next-actions
// body: { action_text, owner_id, due_date }
const createNextAction = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = req.body || {};
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot add a next action.' });
  }
  const actionText = (body.action_text || '').trim();
  if (!actionText) return res.status(400).json({ message: 'Describe the next action.' });
  if (actionText.length > 500) return res.status(400).json({ message: 'Keep the next action under 500 characters.' });
  const dueDate = isoDate(body.due_date);
  if (dueDate === undefined) return res.status(400).json({ message: 'due_date must be YYYY-MM-DD.' });
  const ownerId = parseUserId(body.owner_id);
  if (Number.isNaN(ownerId)) return res.status(400).json({ message: 'Invalid owner id.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await loadCaseForScope(client, id);
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, row)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }
    if (row.status === 'disposed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'A disposed case cannot take a new next action.' });
    }

    let ownerName = null;
    if (ownerId) {
      const owner = await client.query('SELECT id, name, is_active FROM users WHERE id = $1', [ownerId]);
      if (owner.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'No officer with that id.' });
      }
      if (owner.rows[0].is_active === false) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'That account is inactive.' });
      }
      ownerName = owner.rows[0].name;
    }

    const inserted = await client.query(
      `INSERT INTO case_next_actions (complaint_id, action_text, owner_id, due_date, created_by)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [id, actionText, ownerId, dueDate, req.user.id]
    );

    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
       VALUES ($1,'next_action',$2,$3,$4,$5,$6)`,
      [id, `Next action set: ${actionText}`, req.user.id, row.assigned_bureau,
        [ownerName ? `Owner: ${ownerName}` : 'Owner: not assigned', dueDate ? `Due: ${dueDate}` : 'No due date'].join(' · '),
        row.status]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: 'next_action_created',
      entity: 'complaint',
      entityId: id,
      detail: { next_action_id: inserted.rows[0].id, owner_id: ownerId, due_date: dueDate, action_text: actionText },
    });

    if (ownerId && ownerId !== req.user.id) {
      await client.query(
        'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,$4)',
        [ownerId, `Next action assigned to you on ${row.case_id}: ${actionText}${dueDate ? ` (due ${dueDate})` : ''}.`, 'next_action', id]
      );
    }

    await client.query('COMMIT');
    res.status(201).json({ next_action: inserted.rows[0], message: 'Next action recorded.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// PATCH /api/complaints/:id/next-actions/:actionId
// body: { status, completion_note, due_date, owner_id, action_text }
const updateNextAction = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const actionId = parseInt(req.params.actionId, 10);
  const body = req.body || {};
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot change a next action.' });
  }
  if (!id || !actionId) return res.status(400).json({ message: 'Invalid id.' });
  if (body.status !== undefined && !NEXT_ACTION_STATUSES.includes(body.status)) {
    return res.status(400).json({ message: `Unknown status. Allowed: ${NEXT_ACTION_STATUSES.join(', ')}` });
  }
  const dueDate = body.due_date === undefined ? undefined : isoDate(body.due_date);
  if (dueDate === undefined && body.due_date !== undefined) {
    return res.status(400).json({ message: 'due_date must be YYYY-MM-DD.' });
  }
  const ownerId = body.owner_id === undefined ? undefined : parseUserId(body.owner_id);
  if (ownerId !== undefined && Number.isNaN(ownerId)) {
    return res.status(400).json({ message: 'Invalid owner id.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await loadCaseForScope(client, id);
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, row)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }
    const existing = await client.query(
      'SELECT * FROM case_next_actions WHERE id = $1 AND complaint_id = $2',
      [actionId, id]
    );
    if (existing.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Next action not found on this case.' });
    }
    const action = existing.rows[0];

    const nextStatus = body.status || action.status;
    const nextText = body.action_text !== undefined ? String(body.action_text).trim() : action.action_text;
    if (!nextText) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Describe the next action.' });
    }
    const nextOwner = ownerId === undefined ? action.owner_id : ownerId;
    const nextDue = dueDate === undefined ? action.due_date : dueDate;
    const completionNote = body.completion_note !== undefined ? body.completion_note : action.completion_note;

    if (nextOwner) {
      const owner = await client.query('SELECT id, name, is_active FROM users WHERE id = $1', [nextOwner]);
      if (owner.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(404).json({ message: 'No officer with that id.' });
      }
      if (owner.rows[0].is_active === false) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'That account is inactive.' });
      }
    }

    const justCompleted = nextStatus === 'done' && action.status !== 'done';
    const updated = await client.query(
      `UPDATE case_next_actions SET
         action_text = $1, owner_id = $2, due_date = $3, status = $4::varchar,
         completed_at = CASE WHEN $4::varchar = 'done' THEN COALESCE(completed_at, NOW()) ELSE NULL END,
         completed_by = CASE WHEN $4::varchar = 'done' THEN COALESCE(completed_by, $5::int) ELSE NULL END,
         completion_note = $6
       WHERE id = $7 RETURNING *`,
      [nextText, nextOwner, nextDue, nextStatus, req.user.id, completionNote, actionId]
    );

    const description = nextStatus === 'done'
      ? `Next action completed: ${nextText}`
      : nextStatus === 'cancelled' ? `Next action cancelled: ${nextText}` : `Next action updated: ${nextText}`;
    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
       VALUES ($1,'next_action',$2,$3,$4,$5,$6)`,
      [id, description, req.user.id, row.assigned_bureau, completionNote || null, row.status]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: `next_action_${nextStatus}`,
      entity: 'complaint',
      entityId: id,
      detail: { next_action_id: actionId, status: nextStatus, owner_id: nextOwner, due_date: nextDue },
    });

    if (nextOwner && nextOwner !== req.user.id && (justCompleted || nextOwner !== action.owner_id)) {
      await client.query(
        'INSERT INTO notifications (user_id, message, type, complaint_id) VALUES ($1,$2,$3,$4)',
        [nextOwner, `Next action on ${row.case_id} is now ${nextStatus}: ${nextText}.`, 'next_action', id]
      );
    }

    await client.query('COMMIT');
    res.json({ next_action: updated.rows[0], message: 'Next action updated.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// --------------------------------------- 6. institution response tracking --

// POST /api/complaints/:id/institution-requests
// body: { subject, details, due_date, requested_on }
// Internal record only: the portal never sends this to the institution.
const createInstitutionRequest = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const body = req.body || {};
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot record a request to an institution.' });
  }
  const subject = (body.subject || '').trim();
  if (!subject) return res.status(400).json({ message: 'Say what was asked of the institution.' });
  if (subject.length > 200) return res.status(400).json({ message: 'Keep the subject under 200 characters.' });
  const details = body.details ? String(body.details).trim() : null;
  const dueDate = isoDate(body.due_date);
  if (dueDate === undefined) return res.status(400).json({ message: 'due_date must be YYYY-MM-DD.' });
  const requestedOn = isoDate(body.requested_on);
  if (requestedOn === undefined) return res.status(400).json({ message: 'requested_on must be YYYY-MM-DD.' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await loadCaseForScope(client, id);
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, row)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }

    const inserted = await client.query(
      `INSERT INTO institution_response_requests
         (complaint_id, institution_id, subject, details, requested_by, requested_on, due_date)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [id, row.institution_id, subject, details, req.user.id, requestedOn || todayIso(), dueDate]
    );

    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
       VALUES ($1,'institution_request',$2,$3,$4,$5,$6)`,
      [id, `Information requested from the institution: ${subject}`, req.user.id, row.assigned_bureau,
        [details, dueDate ? `Reply due ${dueDate}` : 'No reply date set'].filter(Boolean).join(' · '), row.status]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: 'institution_response_requested',
      entity: 'complaint',
      entityId: id,
      detail: { request_id: inserted.rows[0].id, subject, due_date: dueDate },
    });

    await client.query('COMMIT');
    res.status(201).json({
      request: inserted.rows[0],
      message: 'Request recorded. Nothing has been sent to the institution.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

// PATCH /api/complaints/:id/institution-requests/:requestId
// body: { status, response_summary, response_received_on, due_date }
const updateInstitutionRequest = async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const requestId = parseInt(req.params.requestId, 10);
  const body = req.body || {};
  if (!WRITE_ROLES.includes(req.user.role)) {
    return res.status(403).json({ message: 'Read-only roles cannot update a response record.' });
  }
  if (!id || !requestId) return res.status(400).json({ message: 'Invalid id.' });
  if (body.status !== undefined && !RESPONSE_STATUSES.includes(body.status)) {
    return res.status(400).json({ message: `Unknown status. Allowed: ${RESPONSE_STATUSES.join(', ')}` });
  }
  const receivedOn = body.response_received_on === undefined ? undefined : isoDate(body.response_received_on);
  if (receivedOn === undefined && body.response_received_on !== undefined) {
    return res.status(400).json({ message: 'response_received_on must be YYYY-MM-DD.' });
  }
  const dueDate = body.due_date === undefined ? undefined : isoDate(body.due_date);
  if (dueDate === undefined && body.due_date !== undefined) {
    return res.status(400).json({ message: 'due_date must be YYYY-MM-DD.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const row = await loadCaseForScope(client, id);
    if (!row) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Case not found.' });
    }
    if (!inScope(req.user, row)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'This case is outside your scope.' });
    }
    const existing = await client.query(
      'SELECT * FROM institution_response_requests WHERE id = $1 AND complaint_id = $2',
      [requestId, id]
    );
    if (existing.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Response record not found on this case.' });
    }
    const record = existing.rows[0];
    const nextStatus = body.status || record.status;
    const summary = body.response_summary !== undefined ? body.response_summary : record.response_summary;
    if (nextStatus === 'received' && !(summary && String(summary).trim())) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Record what the institution replied before marking it received.' });
    }
    const nextReceivedOn = receivedOn !== undefined
      ? receivedOn
      : (nextStatus === 'received' ? (record.response_received_on || todayIso()) : record.response_received_on);
    const nextDue = dueDate !== undefined ? dueDate : record.due_date;

    const updated = await client.query(
      `UPDATE institution_response_requests SET
         status = $1, response_summary = $2, response_received_on = $3, due_date = $4,
         recorded_by = $5, updated_at = NOW()
       WHERE id = $6 RETURNING *`,
      [nextStatus, summary, nextReceivedOn, nextDue, req.user.id, requestId]
    );

    const description = nextStatus === 'received'
      ? `Institution response recorded: ${record.subject}`
      : `Institution response record marked ${nextStatus}: ${record.subject}`;
    await client.query(
      `INSERT INTO action_history (complaint_id, action_type, action_description, performed_by, bureau, remarks, new_status)
       VALUES ($1,'institution_response',$2,$3,$4,$5,$6)`,
      [id, description, req.user.id, row.assigned_bureau, summary || null, row.status]
    );

    await logAudit(client, {
      actorId: req.user.id,
      action: `institution_response_${nextStatus}`,
      entity: 'complaint',
      entityId: id,
      detail: { request_id: requestId, status: nextStatus, received_on: nextReceivedOn },
    });

    await client.query('COMMIT');
    res.json({ request: updated.rows[0], message: 'Response record updated.' });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ message: 'Server error.' });
  } finally {
    client.release();
  }
};

module.exports = {
  createComplaint, getComplaints, getComplaintById, updateComplaintStatus,
  addRemark, resolveOverlap, getOverlapAlerts, getNotifications,
  markNotificationsRead, getInstitutions, createInstitution, updateInstitution, getInstitutionProfile,
  getMeta, checkDuplicates, getInstitutionOverlaps, getInstitutionCoordination,
  recordCoordination, coordinateCase,
  getInstitutionDuplicateCandidates, reviewInstitutionDuplicate,
  getCaseLinks, linkCaseToLead, unlinkCase,
  assignCoordinatingOfficer, getSimilarComplaints, reviewComplaintSimilarity,
  createNextAction, updateNextAction, createInstitutionRequest, updateInstitutionRequest,
};

