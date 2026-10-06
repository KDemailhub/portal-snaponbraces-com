-- Already live in the database before the migration journal recorded it.
-- Original SQL preserved in docs/db-direct/replayed-migrations/0002_admin_branch_patient_scoped_actions.sql.
-- Replaying it would overwrite newer policies/functions, so it is a no-op here.
SELECT 1;
