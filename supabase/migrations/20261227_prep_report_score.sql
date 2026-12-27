-- The prep report ("דו"ח מכין") becomes a 0-100 score entered by staff,
-- weighted like before by its grade_components row, instead of a
-- submitted/not-submitted flag that counted as 100 or 0. NULL = not graded
-- yet, so the final grade stays partial until it's entered.
-- prep_report_marked_at now records when the score was last set.
-- prep_report_submitted is no longer read or written by the app.
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS prep_report_score NUMERIC
    CHECK (prep_report_score IS NULL OR prep_report_score BETWEEN 0 AND 100);

-- Keep any grade already counted as 100 under the old flag.
UPDATE projects SET prep_report_score = 100
WHERE prep_report_submitted AND prep_report_score IS NULL;
