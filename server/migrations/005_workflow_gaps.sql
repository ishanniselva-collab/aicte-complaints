-- Migration 005: the six workflow gaps
-- Additive and idempotent. Safe to run on a database that already has
-- schema.sql + 003 + 004, and safe to run twice.
--
-- Nothing here deletes or rewrites a complaint, a case history, an overlap flag
-- or a coordination note. Every new table records a decision or a follow-up; the
-- original rows stay exactly as they are.

-- --------------------------------------------------------- 1. coordination --
-- A named officer who owns the coordination of an institution's overlapping
-- cases, and a status that can be tracked instead of a yes/no flag.
ALTER TABLE institutions ADD COLUMN IF NOT EXISTS coordinating_officer INTEGER REFERENCES users(id);

-- Append-only history: each assignment or status change is a new row, so the
-- earlier coordinator and status stay visible.
CREATE TABLE IF NOT EXISTS coordination_assignments (
  id SERIAL PRIMARY KEY,
  institution_id INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  coordinator_id INTEGER REFERENCES users(id),
  previous_coordinator_id INTEGER REFERENCES users(id),
  status VARCHAR(20) NOT NULL CHECK (status IN ('open','assigned','in_progress','coordinated')),
  note TEXT,
  assigned_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_coordination_assignments_inst
  ON coordination_assignments (institution_id, created_at DESC);

-- ------------------------------------------------- 3. complaint comparison --
-- Complaint text is compared with complaint text. This is separate from the
-- institution-identity check: two cases about the same issue are not the same
-- case, and a suggestion is never a decision.
CREATE INDEX IF NOT EXISTS idx_complaints_description_trgm
  ON complaints USING GIN (description gin_trgm_ops);

CREATE TABLE IF NOT EXISTS complaint_similarity_reviews (
  id SERIAL PRIMARY KEY,
  complaint_id_1 INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  complaint_id_2 INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  score NUMERIC(5,4),
  same_category BOOLEAN,
  status VARCHAR(20) NOT NULL DEFAULT 'suggested'
    CHECK (status IN ('suggested','confirmed_same_issue','confirmed_distinct')),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TIMESTAMP,
  note TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  CONSTRAINT similarity_pair_order CHECK (complaint_id_1 < complaint_id_2),
  UNIQUE (complaint_id_1, complaint_id_2)
);

CREATE INDEX IF NOT EXISTS idx_similarity_reviews_pair
  ON complaint_similarity_reviews (complaint_id_1, complaint_id_2);

-- ------------------------------------------------------- 5. next actions --
-- A next action carries its own owner and its own deadline. The case keeps its
-- single expected disposal date; these are the steps inside it.
CREATE TABLE IF NOT EXISTS case_next_actions (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  action_text TEXT NOT NULL,
  owner_id INTEGER REFERENCES users(id),
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','cancelled')),
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  completed_at TIMESTAMP,
  completed_by INTEGER REFERENCES users(id),
  completion_note TEXT
);

CREATE INDEX IF NOT EXISTS idx_next_actions_case ON case_next_actions (complaint_id, status);
CREATE INDEX IF NOT EXISTS idx_next_actions_owner ON case_next_actions (owner_id, due_date);
CREATE INDEX IF NOT EXISTS idx_next_actions_due ON case_next_actions (status, due_date);

-- --------------------------------------------- 6. institution responses --
-- An internal record of what was asked of an institution, when the reply is
-- due, and whether it came. The portal never sends anything to a college from
-- here: the request is recorded, the reply is recorded, nothing is dispatched.
CREATE TABLE IF NOT EXISTS institution_response_requests (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  institution_id INTEGER REFERENCES institutions(id) ON DELETE SET NULL,
  subject VARCHAR(200) NOT NULL,
  details TEXT,
  requested_by INTEGER REFERENCES users(id),
  requested_on DATE NOT NULL DEFAULT CURRENT_DATE,
  due_date DATE,
  status VARCHAR(20) NOT NULL DEFAULT 'awaiting'
    CHECK (status IN ('awaiting','received','closed','cancelled')),
  response_received_on DATE,
  response_summary TEXT,
  recorded_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_response_requests_case
  ON institution_response_requests (complaint_id, status);
CREATE INDEX IF NOT EXISTS idx_response_requests_due
  ON institution_response_requests (status, due_date);
