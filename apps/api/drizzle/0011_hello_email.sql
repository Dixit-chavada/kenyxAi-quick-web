-- Data only: the account that signed in as dixit.openmalo@gmail.com signs in as hello@openmalo.com.
-- Same user row: id, password, role, organization and meetings stay. Emails are stored lowercased,
-- so the exact match finds at most one row. Nothing happens when the old email is not there or the
-- new email already belongs to someone, so running it again changes nothing.
-- Its old sign-ins end, so it signs in again with the new email.
DELETE FROM "auth_sessions"
WHERE "user_id" IN (
  SELECT "id" FROM "users"
  WHERE "email" = 'dixit.openmalo@gmail.com'
    AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("email") = 'hello@openmalo.com')
);--> statement-breakpoint
-- The audit trail notes the change without the addresses themselves.
INSERT INTO "audit_logs" ("tenant_id", "actor_user_id", "action", "resource_type", "resource_id", "metadata")
SELECT "tenant_id", NULL, 'user.updated', 'user', "id"::text, '{"email": "changed", "by": "migration"}'::jsonb
FROM "users"
WHERE "email" = 'dixit.openmalo@gmail.com'
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("email") = 'hello@openmalo.com');--> statement-breakpoint
UPDATE "users" SET "email" = 'hello@openmalo.com', "updated_at" = now()
WHERE "email" = 'dixit.openmalo@gmail.com'
  AND NOT EXISTS (SELECT 1 FROM "users" WHERE lower("email") = 'hello@openmalo.com');
