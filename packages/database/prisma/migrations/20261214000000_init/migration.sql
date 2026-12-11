-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "OrgType" AS ENUM ('bank', 'nbfi', 'corporate');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('active', 'suspended', 'closed');

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR', 'ANALYST', 'RELYN_ADMIN');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('invited', 'active', 'deactivated');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('draft', 'consenting', 'processing', 'completed');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('pending', 'given', 'refused', 'withdrawn', 'expired');

-- CreateEnum
CREATE TYPE "CertificateLevel" AS ENUM ('SSC', 'HSC', 'diploma', 'bachelor', 'master', 'professional');

-- CreateEnum
CREATE TYPE "UploaderType" AS ENUM ('hr_operator', 'employee', 'analyst');

-- CreateEnum
CREATE TYPE "CheckType" AS ENUM ('ai_document', 'identity', 'issuer');

-- CreateEnum
CREATE TYPE "CheckStatus" AS ENUM ('pending', 'passed', 'flagged', 'failed', 'cleared', 'error');

-- CreateEnum
CREATE TYPE "CaseState" AS ENUM ('CREATED', 'AWAITING_CONSENT', 'AI_CHECK', 'IDENTITY_CHECK', 'IN_REVIEW', 'ISSUER_PENDING', 'OUTCOME_PROPOSED', 'FINAL', 'CONSENT_REFUSED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('verified', 'not_genuine', 'unable_to_verify', 'consent_refused', 'withdrawn');

-- CreateEnum
CREATE TYPE "IssuerType" AS ENUM ('education_board', 'public_university', 'private_university', 'professional_body', 'foreign', 'other');

-- CreateEnum
CREATE TYPE "IssuerChannel" AS ENUM ('eapostille', 'email', 'portal', 'letter', 'visit');

-- CreateEnum
CREATE TYPE "IssuerRequestStatus" AS ENUM ('draft', 'sent', 'responded', 'overdue', 'closed');

-- CreateEnum
CREATE TYPE "EvidenceType" AS ENUM ('issuer_letter', 'issuer_email', 'portal_screenshot', 'eapostille_record', 'note');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('user', 'employee', 'system', 'provider');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('draft', 'issued', 'paid', 'void');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "OrgType" NOT NULL,
    "plan" TEXT NOT NULL DEFAULT 'standard',
    "price_per_check_bdt" INTEGER NOT NULL,
    "status" "OrgStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "auth_user_id" TEXT NOT NULL,
    "org_id" UUID,
    "role" "Role" NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'invited',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "created_by" UUID NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'draft',
    "target_date" DATE,
    "validation" JSONB,
    "submitted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "batch_id" UUID NOT NULL,
    "employee_ref" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "name_bn" TEXT,
    "dob_enc" BYTEA NOT NULL,
    "nid_enc" BYTEA NOT NULL,
    "nid_last4" CHAR(4) NOT NULL,
    "nid_hash" TEXT NOT NULL,
    "phone_enc" BYTEA NOT NULL,
    "email" TEXT,
    "department" TEXT,
    "consent_status" "ConsentStatus" NOT NULL DEFAULT 'pending',
    "consent_at" TIMESTAMP(3),
    "consent_version" TEXT,
    "consent_ip_hash" TEXT,
    "consent_user_agent" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_links" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'consent',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "reminders_sent" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "level" "CertificateLevel" NOT NULL,
    "issuer_id" UUID,
    "issuer_raw" TEXT NOT NULL,
    "roll_no" TEXT,
    "registration_no" TEXT,
    "passing_year" INTEGER NOT NULL,
    "result" TEXT,
    "degree_name" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "certificate_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "pages" INTEGER NOT NULL DEFAULT 1,
    "size_bytes" INTEGER NOT NULL,
    "scan_status" TEXT NOT NULL DEFAULT 'pending',
    "uploaded_by_type" "UploaderType" NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "uploaded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checks" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "certificate_id" UUID NOT NULL,
    "type" "CheckType" NOT NULL,
    "status" "CheckStatus" NOT NULL DEFAULT 'pending',
    "score" INTEGER,
    "flags" JSONB NOT NULL DEFAULT '[]',
    "provider" TEXT NOT NULL,
    "provider_ref" TEXT,
    "model_version" TEXT,
    "is_mock" BOOLEAN NOT NULL DEFAULT false,
    "cost_bdt" INTEGER NOT NULL DEFAULT 0,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_cases" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "certificate_id" UUID NOT NULL,
    "state" "CaseState" NOT NULL DEFAULT 'CREATED',
    "outcome" "Outcome",
    "outcome_reason" TEXT,
    "outcome_note" TEXT,
    "proposed_by" UUID,
    "approved_by" UUID,
    "assigned_analyst_id" UUID,
    "sla_due_at" TIMESTAMP(3),
    "decided_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issuers" (
    "id" UUID NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_bn" TEXT,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "type" "IssuerType" NOT NULL,
    "channel" "IssuerChannel" NOT NULL,
    "contact" TEXT,
    "fee_bdt" INTEGER NOT NULL DEFAULT 0,
    "avg_response_days" INTEGER NOT NULL DEFAULT 14,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "issuers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issuer_requests" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "issuer_id" UUID NOT NULL,
    "channel" "IssuerChannel" NOT NULL,
    "status" "IssuerRequestStatus" NOT NULL DEFAULT 'draft',
    "sent_at" TIMESTAMP(3),
    "sent_by" UUID,
    "fee_paid_bdt" INTEGER NOT NULL DEFAULT 0,
    "payment_ref" TEXT,
    "issuer_reference" TEXT,
    "result" TEXT,
    "note" TEXT,
    "response_at" TIMESTAMP(3),
    "follow_up_count" INTEGER NOT NULL DEFAULT 0,
    "next_follow_up_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issuer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "type" "EvidenceType" NOT NULL,
    "document_id" UUID,
    "note" TEXT,
    "added_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "case_id" UUID,
    "batch_id" UUID,
    "version" INTEGER NOT NULL,
    "pdf_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "verify_token" TEXT NOT NULL,
    "superseded_at" TIMESTAMP(3),
    "generated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" BIGSERIAL NOT NULL,
    "org_id" UUID,
    "actor_type" "ActorType" NOT NULL,
    "actor_id" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip" TEXT,
    "user_agent" TEXT,
    "request_id" TEXT,
    "prev_hash" TEXT,
    "hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "event" TEXT NOT NULL,
    "unit_price_bdt" INTEGER NOT NULL,
    "pass_through_bdt" INTEGER NOT NULL DEFAULT 0,
    "invoice_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "org_id" UUID NOT NULL,
    "period" TEXT NOT NULL,
    "subtotal_bdt" INTEGER NOT NULL,
    "pass_through_bdt" INTEGER NOT NULL,
    "vat_bdt" INTEGER NOT NULL,
    "total_bdt" INTEGER NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'draft',
    "pdf_key" TEXT,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updated_by" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "fraud_patterns" (
    "id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "source_case_id" UUID,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fraud_patterns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_user_id_key" ON "users"("auth_user_id");

-- CreateIndex
CREATE INDEX "users_org_id_role_idx" ON "users"("org_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "users_org_id_email_key" ON "users"("org_id", "email");

-- CreateIndex
CREATE INDEX "batches_org_id_created_at_idx" ON "batches"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "subjects_org_id_nid_hash_idx" ON "subjects"("org_id", "nid_hash");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_batch_id_employee_ref_key" ON "subjects"("batch_id", "employee_ref");

-- CreateIndex
CREATE UNIQUE INDEX "consent_links_token_hash_key" ON "consent_links"("token_hash");

-- CreateIndex
CREATE INDEX "consent_links_org_id_subject_id_idx" ON "consent_links"("org_id", "subject_id");

-- CreateIndex
CREATE INDEX "certificates_org_id_subject_id_idx" ON "certificates"("org_id", "subject_id");

-- CreateIndex
CREATE INDEX "certificates_issuer_id_roll_no_passing_year_idx" ON "certificates"("issuer_id", "roll_no", "passing_year");

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_org_id_certificate_id_idx" ON "documents"("org_id", "certificate_id");

-- CreateIndex
CREATE INDEX "documents_sha256_idx" ON "documents"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "checks_idempotency_key_key" ON "checks"("idempotency_key");

-- CreateIndex
CREATE INDEX "checks_org_id_certificate_id_type_idx" ON "checks"("org_id", "certificate_id", "type");

-- CreateIndex
CREATE UNIQUE INDEX "verification_cases_certificate_id_key" ON "verification_cases"("certificate_id");

-- CreateIndex
CREATE INDEX "verification_cases_org_id_state_idx" ON "verification_cases"("org_id", "state");

-- CreateIndex
CREATE INDEX "verification_cases_state_sla_due_at_idx" ON "verification_cases"("state", "sla_due_at");

-- CreateIndex
CREATE INDEX "verification_cases_assigned_analyst_id_state_idx" ON "verification_cases"("assigned_analyst_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "issuers_name_en_key" ON "issuers"("name_en");

-- CreateIndex
CREATE INDEX "issuer_requests_org_id_case_id_idx" ON "issuer_requests"("org_id", "case_id");

-- CreateIndex
CREATE INDEX "issuer_requests_issuer_id_status_idx" ON "issuer_requests"("issuer_id", "status");

-- CreateIndex
CREATE INDEX "issuer_requests_status_next_follow_up_at_idx" ON "issuer_requests"("status", "next_follow_up_at");

-- CreateIndex
CREATE INDEX "evidence_org_id_case_id_idx" ON "evidence"("org_id", "case_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_pdf_key_key" ON "reports"("pdf_key");

-- CreateIndex
CREATE UNIQUE INDEX "reports_verify_token_key" ON "reports"("verify_token");

-- CreateIndex
CREATE INDEX "reports_org_id_idx" ON "reports"("org_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_case_id_version_key" ON "reports"("case_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "reports_batch_id_version_key" ON "reports"("batch_id", "version");

-- CreateIndex
CREATE INDEX "audit_events_org_id_created_at_idx" ON "audit_events"("org_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_entity_type_entity_id_idx" ON "audit_events"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "usage_records_case_id_key" ON "usage_records"("case_id");

-- CreateIndex
CREATE INDEX "usage_records_org_id_created_at_idx" ON "usage_records"("org_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_org_id_period_key" ON "invoices"("org_id", "period");

-- CreateIndex
CREATE INDEX "fraud_patterns_type_idx" ON "fraud_patterns"("type");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_links" ADD CONSTRAINT "consent_links_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "issuers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checks" ADD CONSTRAINT "checks_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_cases" ADD CONSTRAINT "verification_cases_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issuer_requests" ADD CONSTRAINT "issuer_requests_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issuer_requests" ADD CONSTRAINT "issuer_requests_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "issuers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

