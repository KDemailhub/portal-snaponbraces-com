-- Already live in the database before the migration journal recorded it.
-- Original SQL preserved in docs/db-direct/replayed-migrations/0007_circle_member_grant_preview.sql.
-- Replaying it would overwrite newer policies/functions, so it is a no-op here.
SELECT 1;
