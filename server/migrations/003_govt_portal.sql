-- Migration 003: case movement audit trail, bureau coordination and deadlines
-- Safe to run more than once. Does not drop or rewrite existing data.

-- 1. Case movement: one row per bureau transfer, never overwritten.
CREATE TABLE IF NOT EXISTS case_transfers (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER REFERENCES complaints(id) ON DELETE CASCADE,
  from_bureau VARCHAR(100),
  to_bureau VARCHAR(100),
  from_officer INTEGER REFERENCES users(id),
  to_officer INTEGER REFERENCES users(id),
  transferred_by INTEGER REFERENCES users(id),
  reason VARCHAR(200),
  remarks TEXT,
  transferred_at TIMESTAMP DEFAULT NOW()
);

-- to_bureau stays nullable so a legacy movement can be recorded without inventing a destination.
ALTER TABLE case_transfers ALTER COLUMN to_bureau DROP NOT NULL;

CREATE INDEX IF NOT EXISTS idx_case_transfers_complaint ON case_transfers(complaint_id);
CREATE INDEX IF NOT EXISTS idx_case_transfers_bureaus ON case_transfers(from_bureau, to_bureau);

-- 2. Institution-level coordination between RB and PGRC.
CREATE TABLE IF NOT EXISTS coordination_notes (
  id SERIAL PRIMARY KEY,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE CASCADE,
  complaint_id INTEGER REFERENCES complaints(id) ON DELETE SET NULL,
  note_type VARCHAR(30) NOT NULL DEFAULT 'remark',
  note TEXT,
  lead_bureau VARCHAR(100),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coordination_notes_institution ON coordination_notes(institution_id);

ALTER TABLE institutions ADD COLUMN IF NOT EXISTS lead_bureau VARCHAR(100);
ALTER TABLE institutions ADD COLUMN IF NOT EXISTS coordination_status VARCHAR(20) DEFAULT 'open';
ALTER TABLE institutions ADD COLUMN IF NOT EXISTS coordinated_at TIMESTAMP;
ALTER TABLE institutions ADD COLUMN IF NOT EXISTS coordinated_by INTEGER REFERENCES users(id);

ALTER TABLE complaints ADD COLUMN IF NOT EXISTS is_coordinated BOOLEAN DEFAULT FALSE;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS coordinated_at TIMESTAMP;
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS coordinated_by INTEGER REFERENCES users(id);
ALTER TABLE complaints ADD COLUMN IF NOT EXISTS transfer_reason VARCHAR(200);

-- 3. Backfill transfer history from existing action_history rows so past movements
--    stay visible in the case timeline. action_history never recorded the origin or
--    destination bureau, so both are left NULL here: the current assigned_bureau is
--    NOT used, because that would invent a destination that was never recorded.
--    The original rows remain in action_history and are shown in the Timeline tab.
INSERT INTO case_transfers (complaint_id, from_bureau, to_bureau, transferred_by, transferred_at, reason, remarks)
SELECT ah.complaint_id, NULL, NULL, ah.performed_by, ah.performed_at,
       'Recorded before movement tracking; origin and destination not recorded', ah.remarks
FROM action_history ah
WHERE ah.action_type = 'transfer'
  AND NOT EXISTS (
    SELECT 1 FROM case_transfers t
    WHERE t.complaint_id = ah.complaint_id AND t.transferred_at = ah.performed_at
  );
