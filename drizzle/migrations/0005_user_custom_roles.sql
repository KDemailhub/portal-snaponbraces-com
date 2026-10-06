-- Already live in the database before the migration journal recorded it.
-- Original SQL preserved in docs/db-direct/replayed-migrations/0005_user_custom_roles.sql.
-- Replaying it would overwrite newer policies/functions, so it is a no-op here.
SELECT 1;
