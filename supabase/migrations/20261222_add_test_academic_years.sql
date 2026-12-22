-- Test academic years: a year flagged is_test is hidden from the public
-- site (year pickers on /projects and /assigned) and its projects are left
-- out of the advisor portal's "pick an existing advisor as judge" list.
-- Admins still see it in the admin year picker, so grading emails can be
-- tried end to end on a dummy project without touching the real year.
ALTER TABLE academic_years ADD COLUMN IF NOT EXISTS is_test BOOLEAN NOT NULL DEFAULT FALSE;
