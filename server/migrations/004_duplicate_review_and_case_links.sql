-- Migration 004: duplicate review, case linking, audit trail
-- Run once against the demo database before restarting the server.
--
-- Nothing here merges or deletes a complaint. Linking records that a reviewer
-- decided two cases describe the same matter and that one of them is the lead.
-- Both cases, their histories and their documents stay exactly where they are.

-- ---------------------------------------------------------------- duplicates --
-- A reviewer's decision about two institutions whose names look alike.
-- institution_id_1 is always the lower id, so a pair is stored once.
CREATE TABLE IF NOT EXISTS institution_duplicate_candidates (
  id SERIAL PRIMARY KEY,
  institution_id_1 INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  institution_id_2 INTEGER NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  similarity NUMERIC(5,4),
  same_state BOOLEAN,
  status VARCHAR(20) NOT NULL DEFAULT 'suggested'
    CHECK (status IN ('suggested','confirmed_same','confirmed_distinct')),
  reviewed_by INTEGER REFERENCES users(id),
  reviewed_at TIMESTAMP,
  note TEXT,
  created_at TIMESTAMP DEFAULT NOW(),
  CONSTRAINT dup_pair_order CHECK (institution_id_1 < institution_id_2),
  UNIQUE (institution_id_1, institution_id_2)
);

CREATE INDEX IF NOT EXISTS idx_dup_candidates_pair
  ON institution_duplicate_candidates (institution_id_1, institution_id_2);

-- ------------------------------------------------------------------- links --
-- A case can sit under one lead case at a time. Chains are not allowed: a case
-- that is already a lead cannot itself be linked under another lead.
CREATE TABLE IF NOT EXISTS case_links (
  id SERIAL PRIMARY KEY,
  complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  lead_complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  linked_by INTEGER REFERENCES users(id),
  linked_at TIMESTAMP DEFAULT NOW(),
  note TEXT,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  unlinked_by INTEGER REFERENCES users(id),
  unlinked_at TIMESTAMP,
  CONSTRAINT no_self_link CHECK (complaint_id <> lead_complaint_id)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_case_links_active_child
  ON case_links (complaint_id) WHERE is_active;
CREATE UNIQUE INDEX IF NOT EXISTS uq_case_links_active_pair
  ON case_links (complaint_id, lead_complaint_id) WHERE is_active;
CREATE INDEX IF NOT EXISTS idx_case_links_lead ON case_links (lead_complaint_id) WHERE is_active;

-- ------------------------------------------------------------------- audit --
CREATE TABLE IF NOT EXISTS audit_log (
  id SERIAL PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id),
  action VARCHAR(60) NOT NULL,
  entity VARCHAR(40) NOT NULL,
  entity_id INTEGER,
  detail JSONB,
  created_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity, entity_id);

-- Regions are untouched here. Institution rows keep AICTE's published region
-- value, and no user's scope is rewritten.
