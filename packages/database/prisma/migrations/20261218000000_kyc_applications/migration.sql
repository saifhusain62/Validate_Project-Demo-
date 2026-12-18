-- New-customer KYC: accountant + police roles, applications checked against the NID card
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'ACCOUNTANT';
ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'POLICE';

CREATE TYPE "KycStatus" AS ENUM ('draft', 'checking', 'passed', 'fraud', 'unreadable', 'sent_to_police', 'police_verified', 'police_rejected');

CREATE TABLE "kyc_applications" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "created_by" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "nid_enc" BYTEA NOT NULL,
    "nid_last4" TEXT NOT NULL,
    "phone_enc" BYTEA NOT NULL,
    "address" TEXT NOT NULL,
    "status" "KycStatus" NOT NULL DEFAULT 'draft',
    "nid_front_key" TEXT,
    "nid_back_key" TEXT,
    "extracted" JSONB,
    "match_result" JSONB,
    "ai_reason" TEXT,
    "ai_model" TEXT,
    "checked_at" TIMESTAMP(3),
    "sent_to_police_by" UUID,
    "sent_to_police_at" TIMESTAMP(3),
    "police_by" UUID,
    "police_note" TEXT,
    "police_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "kyc_applications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "kyc_applications_org_id_status_idx" ON "kyc_applications"("org_id", "status");
CREATE INDEX "kyc_applications_status_idx" ON "kyc_applications"("status");
