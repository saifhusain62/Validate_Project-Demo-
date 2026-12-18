-- Accountants can remove an application from their list; the row is kept (deleted_at) for the audit trail.
ALTER TABLE "kyc_applications" ADD COLUMN IF NOT EXISTS "deleted_at" TIMESTAMP(3);
ALTER TABLE "kyc_applications" ADD COLUMN IF NOT EXISTS "deleted_by" UUID;
