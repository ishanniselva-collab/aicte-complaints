// Reference data. The live lists come from /api/complaints/meta; these are the
// fallbacks used before that request resolves.
export const STATUSES = [
  { value: 'pending', label: 'Pending' },
  { value: 'under_process', label: 'Under Process' },
  { value: 'transferred', label: 'Transferred' },
  { value: 'escalated', label: 'Escalated' },
  { value: 'disposed', label: 'Disposed' },
];

// RB (Regional Bureau) and PGRC (Public Grievance Redressal Cell) are the two
// bureaus whose overlapping cases must be coordinated.
export const BUREAUS = [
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

export const OVERLAP_BUREAUS = ['RB', 'PGRC'];

export const REGIONS = [
  'Northern Region',
  'Southern Region',
  'Western Region',
  'Eastern Region',
  'Central Region',
  'North-West Region',
  'South-West Region',
];

export const CATEGORIES = [
  'Fee Related',
  'Infrastructure',
  'Faculty Related',
  'Examination',
  'Ragging',
  'Admission',
  'Others',
];

export const PRIORITIES = ['low', 'normal', 'high', 'urgent'];

// Restrained status colours for a government interface.
export const STATUS_COLORS = {
  pending: { bg: 'bg-[#fdf5e6]', text: 'text-gov-amber', dot: 'bg-gov-amber', border: 'border-[#e6cfa3]' },
  under_process: { bg: 'bg-gov-sky', text: 'text-gov-blue', dot: 'bg-gov-blue', border: 'border-[#b8cde6]' },
  transferred: { bg: 'bg-[#f0eef8]', text: 'text-[#4b3f86]', dot: 'bg-[#4b3f86]', border: 'border-[#cfc7e6]' },
  escalated: { bg: 'bg-[#fdecec]', text: 'text-gov-red', dot: 'bg-gov-red', border: 'border-[#e8b6b6]' },
  disposed: { bg: 'bg-[#eaf5ef]', text: 'text-gov-green', dot: 'bg-gov-green', border: 'border-[#b6d8c5]' },
};

export const STATUS_LABELS = {
  pending: 'Pending',
  under_process: 'Under Process',
  transferred: 'Transferred',
  escalated: 'Escalated',
  disposed: 'Disposed',
};

export const ROLE_LABELS = {
  admin: 'Administrator',
  rb_officer: 'RB Officer',
  pgrc_officer: 'PGRC Officer',
  bureau_officer: 'Bureau Officer',
  regional_officer: 'Regional Officer',
  senior_management: 'Senior Management',
};

// Coordination of overlapping RB / PGRC cases: a named officer and a status
// that can be tracked, instead of a yes/no flag.
export const COORDINATION_STATUSES = [
  { value: 'open', label: 'Open' },
  { value: 'assigned', label: 'Coordinator assigned' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'coordinated', label: 'Coordinated' },
];

export const NEXT_ACTION_STATUS_LABELS = {
  open: 'Open',
  done: 'Done',
  cancelled: 'Cancelled',
};

// Institution response tracking. Nothing is sent to an institution from here.
export const RESPONSE_STATUS_LABELS = {
  awaiting: 'Awaiting reply',
  received: 'Reply received',
  closed: 'Closed',
  cancelled: 'Cancelled',
};

export const WRITE_ROLES = ['admin', 'rb_officer', 'pgrc_officer', 'bureau_officer', 'regional_officer'];
export const COORDINATION_ROLES = ['admin', 'rb_officer', 'pgrc_officer'];
