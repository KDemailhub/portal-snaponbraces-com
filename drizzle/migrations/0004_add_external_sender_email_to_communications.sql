-- Already live in the database before the migration journal recorded it.
-- Original SQL preserved in docs/db-direct/replayed-migrations/0004_add_external_sender_email_to_communications.sql.
-- Replaying it would overwrite newer policies/functions, so it is a no-op here.
SELECT 1;
