-- Works taken down by an admin. A row without lifted_at hides the work and its parts.
-- The work itself is not touched, so lifting brings it back as it was. See src/work-takedown.ts.
CREATE TABLE IF NOT EXISTS work_takedowns (
  work_id        UUID PRIMARY KEY REFERENCES user_works(id) ON DELETE CASCADE,
  report_id      UUID,
  taken_down_by  UUID,
  taken_down_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  lifted_by      UUID,
  lifted_at      TIMESTAMPTZ
);
