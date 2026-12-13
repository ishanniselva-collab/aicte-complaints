// Role-based data scope. The rule is applied in SQL, not only in the UI.
//
// admin and senior_management see everything. Bureau officers see their own
// bureau, regional officers see their own region. Cross-bureau coordination is
// still possible for a case that an active overlap flag links to a case the
// user can already see.

const OVERLAP_READABLE_ROLES = ['rb_officer', 'pgrc_officer', 'bureau_officer', 'regional_officer'];

/**
 * Build a SQL condition that limits `alias` (default c) to rows the user may see.
 * Returns { sql, params } where params are positional values starting at $1.
 */
const buildScope = (user, alias = 'c', startIndex = 1) => {
  if (!user) return { sql: '1=0', params: [] };
  if (user.role === 'admin' || user.role === 'senior_management') return { sql: '1=1', params: [] };
  if (user.role === 'rb_officer') return { sql: `${alias}.assigned_bureau = $${startIndex}`, params: ['RB'] };
  if (user.role === 'pgrc_officer') return { sql: `${alias}.assigned_bureau = $${startIndex}`, params: ['PGRC'] };
  if (user.role === 'bureau_officer') {
    if (!user.bureau_cell) return { sql: '1=0', params: [] };
    return { sql: `${alias}.assigned_bureau = $${startIndex}`, params: [user.bureau_cell] };
  }
  if (user.role === 'regional_officer') {
    if (!user.region) return { sql: '1=0', params: [] };
    // needs institutions joined as i
    return { sql: `i.region = $${startIndex}`, params: [user.region] };
  }
  return { sql: '1=0', params: [] };
};

/** True when the user is unrestricted (admin / senior management). */
const isUnrestricted = (user) =>
  !!user && (user.role === 'admin' || user.role === 'senior_management');

/**
 * Row-level check for a single case. `row` must carry assigned_bureau and inst_region.
 */
const inScope = (user, row) => {
  if (!user || !row) return false;
  if (isUnrestricted(user)) return true;
  if (user.role === 'rb_officer') return row.assigned_bureau === 'RB';
  if (user.role === 'pgrc_officer') return row.assigned_bureau === 'PGRC';
  if (user.role === 'bureau_officer') return !!user.bureau_cell && row.assigned_bureau === user.bureau_cell;
  if (user.role === 'regional_officer') return !!user.region && row.inst_region === user.region;
  return false;
};

module.exports = { buildScope, inScope, isUnrestricted, OVERLAP_READABLE_ROLES };
