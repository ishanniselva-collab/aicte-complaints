// Canonical reference data for the AICTE complaint portal.
// BUREAUS is the authoritative list of Bureaus/Cells a case can be assigned or
// transferred to. RB (Regional Bureau) and PGRC (Public Grievance Redressal Cell)
// are first-class here; the API also unions any values already present in the DB
// so legacy spellings keep working.

const BUREAUS = [
  'RB',
  'PGRC',
  'Administration Bureau',
  'Finance Bureau',
  'Academic Bureau',
  'Planning Bureau',
  'Research Bureau',
  'Examination Bureau',
  'Approval Bureau',
];

// The two bureaus whose cases must be coordinated when they overlap.
const OVERLAP_BUREAUS = ['RB', 'PGRC'];

// The five statuses the database enforces. Never invent new ones.
const STATUSES = ['pending', 'under_process', 'transferred', 'escalated', 'disposed'];

const STATUS_LABELS = {
  pending: 'Pending',
  under_process: 'Under Process',
  transferred: 'Transferred',
  escalated: 'Escalated',
  disposed: 'Disposed',
};

const REGIONS = [
  'Northern Region',
  'Southern Region',
  'Western Region',
  'Eastern Region',
  'Central Region',
  'North-West Region',
  'South-West Region',
];

const CATEGORIES = [
  'Fee Related',
  'Infrastructure',
  'Faculty Related',
  'Examination',
  'Ragging',
  'Admission',
  'Others',
];

const ROLES = ['admin', 'rb_officer', 'pgrc_officer', 'bureau_officer', 'regional_officer', 'senior_management'];

// Roles allowed to change a case (mirrors the existing route guard).
const WRITE_ROLES = ['admin', 'rb_officer', 'pgrc_officer', 'bureau_officer', 'regional_officer'];

// Roles allowed to set a lead bureau / record coordination decisions.
const COORDINATION_ROLES = ['admin', 'rb_officer', 'pgrc_officer'];

const READ_ONLY_ROLES = ['senior_management'];

// Coordination of overlapping RB / PGRC cases. 'open' means the overlap is known
// and nobody owns it yet; 'assigned' means a coordinating officer has it.
const COORDINATION_STATUSES = ['open', 'assigned', 'in_progress', 'coordinated'];

const COORDINATION_STATUS_LABELS = {
  open: 'Open',
  assigned: 'Coordinator assigned',
  in_progress: 'In progress',
  coordinated: 'Coordinated',
};

// Roles a coordinating officer can hold. Coordination is a decision about two
// bureaus' cases, so it stays with the roles that can make that decision.
const COORDINATOR_ROLES = ['admin', 'rb_officer', 'pgrc_officer'];

// Complaint-to-complaint comparison. Weighting is fixed and documented so a
// reviewer can see why a pair was suggested; the score never decides anything.
const COMPLAINT_SIMILARITY_FLOOR = 0.2;
const COMPLAINT_TEXT_WEIGHT = 0.65;
const COMPLAINT_CATEGORY_WEIGHT = 0.35;
const COMPLAINT_SIMILARITY_LIMIT = 25;

// A next action is a step inside a case, with its own owner and deadline.
const NEXT_ACTION_STATUSES = ['open', 'done', 'cancelled'];

// Institution response tracking. Nothing is sent to an institution from the
// portal; these are records of a request made and a reply received.
const RESPONSE_STATUSES = ['awaiting', 'received', 'closed', 'cancelled'];

const DEADLINE_WINDOW_DAYS = 3;

module.exports = {
  BUREAUS,
  OVERLAP_BUREAUS,
  STATUSES,
  STATUS_LABELS,
  REGIONS,
  CATEGORIES,
  ROLES,
  WRITE_ROLES,
  COORDINATION_ROLES,
  READ_ONLY_ROLES,
  DEADLINE_WINDOW_DAYS,
  COORDINATION_STATUSES,
  COORDINATION_STATUS_LABELS,
  COORDINATOR_ROLES,
  COMPLAINT_SIMILARITY_FLOOR,
  COMPLAINT_TEXT_WEIGHT,
  COMPLAINT_CATEGORY_WEIGHT,
  COMPLAINT_SIMILARITY_LIMIT,
  NEXT_ACTION_STATUSES,
  RESPONSE_STATUSES,
};
