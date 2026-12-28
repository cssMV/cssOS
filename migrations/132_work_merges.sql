-- W2549: same-title works merged into one. The merged-away work is only hidden (status 'draft');
-- its media, tracks and versions stay untouched. Share links follow into_work_id.
-- Undo a batch: UPDATE user_works w SET status = m.prev_status FROM work_merges m
--   WHERE m.work_id = w.id AND m.batch = '<batch>'; DELETE FROM work_merges WHERE batch = '<batch>';
CREATE TABLE IF NOT EXISTS work_merges (
  work_id      uuid PRIMARY KEY REFERENCES user_works(id) ON DELETE CASCADE,
  into_work_id uuid NOT NULL REFERENCES user_works(id) ON DELETE CASCADE,
  prev_status  text NOT NULL,
  batch        text NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
