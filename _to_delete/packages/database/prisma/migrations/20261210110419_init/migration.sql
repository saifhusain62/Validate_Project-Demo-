-- CreateEnum
CREATE TYPE "Role" AS ENUM ('SUPER_ADMIN', 'ORG_ADMIN', 'HR_OPERATOR', 'AUDITOR', 'EMPLOYEE', 'VERIFICATION_ANALYST', 'SENIOR_ANALYST');

-- CreateEnum
CREATE TYPE "OrgStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'CLOSED');

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('INVITED', 'ACTIVE', 'DEACTIVATED');

-- CreateEnum
CREATE TYPE "BatchStatus" AS ENUM ('UPLOADED', 'VALIDATING', 'VALIDATED', 'PARTIALLY_FAILED', 'FAILED', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "ConsentStatus" AS ENUM ('PENDING', 'GRANTED', 'WITHDRAWN', 'EXPIRED');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('UPLOADED', 'SCANNING', 'CLEAN', 'INFECTED', 'REJECTED', 'PROCESSED');

-- CreateEnum
CREATE TYPE "CaseState" AS ENUM ('CREATED', 'CONSENT_PENDING', 'CONSENT_GRANTED', 'DOCUMENTS_PENDING', 'DOCUMENTS_UPLOADED', 'AI_PROCESSING', 'AI_COMPLETED', 'IDENTITY_CHECKED', 'ANALYST_REVIEW', 'ISSUER_VERIFICATION_PENDING', 'EVIDENCE_COLLECTED', 'DECISION_PROPOSED', 'DECISION_APPROVED', 'REPORT_GENERATED', 'CLOSED', 'CONSENT_WITHDRAWN', 'CANCELLED');

-- CreateEnum
CREATE TYPE "Outcome" AS ENUM ('VERIFIED_AUTHENTIC', 'DISCREPANCY_FOUND', 'FORGERY_CONFIRMED_BY_ISSUER', 'UNABLE_TO_VERIFY');

-- CreateEnum
CREATE TYPE "CheckType" AS ENUM ('OCR_EXTRACTION', 'LAYOUT_ANALYSIS', 'IMAGE_TAMPERING', 'METADATA_ANALYSIS', 'DUPLICATE_DETECTION', 'NAME_MATCH', 'DOB_MATCH', 'NID_VERIFICATION', 'ISSUER_CONFIRMATION');

-- CreateEnum
CREATE TYPE "CheckStatus" AS ENUM ('PENDING', 'RUNNING', 'PASSED', 'FLAGGED', 'FAILED', 'ERROR');

-- CreateEnum
CREATE TYPE "VerificationSource" AS ENUM ('MOCK', 'AI_INDICATOR', 'OFFICIAL_PROVIDER', 'ISSUER', 'HUMAN');

-- CreateEnum
CREATE TYPE "DecisionStatus" AS ENUM ('PROPOSED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "IssuerType" AS ENUM ('UNIVERSITY', 'EDUCATION_BOARD', 'OTHER');

-- CreateEnum
CREATE TYPE "IssuerRequestStatus" AS ENUM ('DRAFT', 'SENT', 'ACKNOWLEDGED', 'RESPONDED', 'OVERDUE', 'ESCALATED', 'CLOSED');

-- CreateEnum
CREATE TYPE "InvoiceStatus" AS ENUM ('DRAFT', 'ISSUED', 'PAID', 'OVERDUE', 'VOID');

-- CreateTable
CREATE TABLE "organizations" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "status" "OrgStatus" NOT NULL DEFAULT 'ACTIVE',
    "price_per_check_paisa" INTEGER NOT NULL DEFAULT 0,
    "risk_thresholds" JSONB NOT NULL DEFAULT '{"review":40,"high":70}',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "organizations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "organization_id" UUID,
    "keycloak_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "status" "UserStatus" NOT NULL DEFAULT 'INVITED',
    "mfa_enrolled" BOOLEAN NOT NULL DEFAULT false,
    "last_login_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "batches" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "uploaded_by_id" UUID NOT NULL,
    "file_name" TEXT NOT NULL,
    "file_sha256" TEXT NOT NULL,
    "status" "BatchStatus" NOT NULL DEFAULT 'UPLOADED',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "valid_rows" INTEGER NOT NULL DEFAULT 0,
    "error_rows" INTEGER NOT NULL DEFAULT 0,
    "error_report" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subjects" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "batch_id" UUID,
    "employee_code" TEXT NOT NULL,
    "full_name_en" TEXT NOT NULL,
    "full_name_bn" TEXT,
    "name_normalized" TEXT NOT NULL,
    "email" TEXT,
    "nid_enc" BYTEA,
    "nid_hash" TEXT,
    "dob_enc" BYTEA,
    "phone_enc" BYTEA,
    "enc_key_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "subjects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "consent_links" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "status" "ConsentStatus" NOT NULL DEFAULT 'PENDING',
    "language" TEXT NOT NULL DEFAULT 'bn',
    "consent_text_version" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),
    "granted_at" TIMESTAMP(3),
    "withdrawn_at" TIMESTAMP(3),
    "ip_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "consent_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issuers" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "name_bn" TEXT,
    "type" "IssuerType" NOT NULL,
    "organization_id" UUID,
    "contact_email" TEXT,
    "postal_address" TEXT,
    "sla_days" INTEGER NOT NULL DEFAULT 14,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issuers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "certificates" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "issuer_id" UUID,
    "level" TEXT NOT NULL,
    "claimed_roll_no" TEXT,
    "claimed_reg_no" TEXT,
    "claimed_passing_year" INTEGER,
    "claimed_result" TEXT,
    "extracted" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "certificates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "certificate_id" UUID NOT NULL,
    "storage_key" TEXT NOT NULL,
    "mime_type" TEXT NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "perceptual_hash" TEXT,
    "status" "DocumentStatus" NOT NULL DEFAULT 'UPLOADED',
    "scan_result" TEXT,
    "uploaded_via" TEXT NOT NULL DEFAULT 'web',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_cases" (
    "id" UUID NOT NULL,
    "case_number" TEXT NOT NULL,
    "organization_id" UUID NOT NULL,
    "subject_id" UUID NOT NULL,
    "certificate_id" UUID NOT NULL,
    "state" "CaseState" NOT NULL DEFAULT 'CREATED',
    "version" INTEGER NOT NULL DEFAULT 0,
    "risk_score" INTEGER,
    "risk_band" TEXT,
    "assigned_to_id" UUID,
    "outcome" "Outcome",
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "verification_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checks" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "type" "CheckType" NOT NULL,
    "status" "CheckStatus" NOT NULL DEFAULT 'PENDING',
    "source" "VerificationSource" NOT NULL,
    "score" INTEGER,
    "flags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "details" JSONB,
    "model_version" TEXT,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "issuer_requests" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "issuer_id" UUID NOT NULL,
    "channel" TEXT NOT NULL,
    "status" "IssuerRequestStatus" NOT NULL DEFAULT 'DRAFT',
    "reference_no" TEXT NOT NULL,
    "sent_at" TIMESTAMP(3),
    "due_at" TIMESTAMP(3),
    "responded_at" TIMESTAMP(3),
    "escalation_level" INTEGER NOT NULL DEFAULT 0,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "issuer_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "evidence" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "issuer_request_id" UUID,
    "kind" TEXT NOT NULL,
    "storage_key" TEXT,
    "sha256" TEXT,
    "note" TEXT,
    "uploaded_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "evidence_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "decisions" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "outcome" "Outcome" NOT NULL,
    "reason_codes" TEXT[],
    "rationale" TEXT NOT NULL,
    "status" "DecisionStatus" NOT NULL DEFAULT 'PROPOSED',
    "proposed_by_id" UUID NOT NULL,
    "reviewed_by_id" UUID,
    "review_comment" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "reviewed_at" TIMESTAMP(3),

    CONSTRAINT "decisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "reports" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "storage_key" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "qr_token" TEXT NOT NULL,
    "superseded_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),
    "generated_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "reports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_events" (
    "id" BIGSERIAL NOT NULL,
    "organization_id" UUID,
    "actor_id" UUID,
    "actor_role" TEXT,
    "action" TEXT NOT NULL,
    "entity_type" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "metadata" JSONB,
    "ip_hash" TEXT,
    "request_id" TEXT,
    "prev_hash" TEXT,
    "hash" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_records" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "case_id" UUID,
    "metric" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "unit_price_paisa" INTEGER NOT NULL,
    "period_month" TEXT NOT NULL,
    "invoice_id" UUID,
    "idempotency_key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "invoices" (
    "id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "invoice_number" TEXT NOT NULL,
    "period_month" TEXT NOT NULL,
    "subtotal_paisa" INTEGER NOT NULL,
    "vat_paisa" INTEGER NOT NULL,
    "total_paisa" INTEGER NOT NULL,
    "status" "InvoiceStatus" NOT NULL DEFAULT 'DRAFT',
    "issued_at" TIMESTAMP(3),
    "due_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "payment_ref" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fraud_patterns" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "signature" TEXT NOT NULL,
    "description" TEXT,
    "severity" INTEGER NOT NULL DEFAULT 50,
    "hit_count" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3),

    CONSTRAINT "fraud_patterns_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "organizations_slug_key" ON "organizations"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "users_keycloak_id_key" ON "users"("keycloak_id");

-- CreateIndex
CREATE INDEX "users_organization_id_role_idx" ON "users"("organization_id", "role");

-- CreateIndex
CREATE UNIQUE INDEX "users_organization_id_email_key" ON "users"("organization_id", "email");

-- CreateIndex
CREATE INDEX "batches_organization_id_created_at_idx" ON "batches"("organization_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "batches_organization_id_file_sha256_key" ON "batches"("organization_id", "file_sha256");

-- CreateIndex
CREATE INDEX "subjects_organization_id_nid_hash_idx" ON "subjects"("organization_id", "nid_hash");

-- CreateIndex
CREATE INDEX "subjects_organization_id_name_normalized_idx" ON "subjects"("organization_id", "name_normalized");

-- CreateIndex
CREATE UNIQUE INDEX "subjects_organization_id_employee_code_key" ON "subjects"("organization_id", "employee_code");

-- CreateIndex
CREATE UNIQUE INDEX "consent_links_token_hash_key" ON "consent_links"("token_hash");

-- CreateIndex
CREATE INDEX "consent_links_organization_id_subject_id_idx" ON "consent_links"("organization_id", "subject_id");

-- CreateIndex
CREATE UNIQUE INDEX "issuers_name_type_key" ON "issuers"("name", "type");

-- CreateIndex
CREATE INDEX "certificates_organization_id_subject_id_idx" ON "certificates"("organization_id", "subject_id");

-- CreateIndex
CREATE INDEX "certificates_issuer_id_claimed_roll_no_claimed_passing_year_idx" ON "certificates"("issuer_id", "claimed_roll_no", "claimed_passing_year");

-- CreateIndex
CREATE UNIQUE INDEX "documents_storage_key_key" ON "documents"("storage_key");

-- CreateIndex
CREATE INDEX "documents_organization_id_certificate_id_idx" ON "documents"("organization_id", "certificate_id");

-- CreateIndex
CREATE INDEX "documents_sha256_idx" ON "documents"("sha256");

-- CreateIndex
CREATE INDEX "documents_perceptual_hash_idx" ON "documents"("perceptual_hash");

-- CreateIndex
CREATE UNIQUE INDEX "verification_cases_case_number_key" ON "verification_cases"("case_number");

-- CreateIndex
CREATE INDEX "verification_cases_organization_id_state_idx" ON "verification_cases"("organization_id", "state");

-- CreateIndex
CREATE INDEX "verification_cases_organization_id_risk_band_idx" ON "verification_cases"("organization_id", "risk_band");

-- CreateIndex
CREATE INDEX "verification_cases_organization_id_assigned_to_id_idx" ON "verification_cases"("organization_id", "assigned_to_id");

-- CreateIndex
CREATE UNIQUE INDEX "checks_idempotency_key_key" ON "checks"("idempotency_key");

-- CreateIndex
CREATE INDEX "checks_organization_id_case_id_idx" ON "checks"("organization_id", "case_id");

-- CreateIndex
CREATE UNIQUE INDEX "issuer_requests_reference_no_key" ON "issuer_requests"("reference_no");

-- CreateIndex
CREATE INDEX "issuer_requests_organization_id_status_due_at_idx" ON "issuer_requests"("organization_id", "status", "due_at");

-- CreateIndex
CREATE UNIQUE INDEX "evidence_storage_key_key" ON "evidence"("storage_key");

-- CreateIndex
CREATE INDEX "evidence_organization_id_case_id_idx" ON "evidence"("organization_id", "case_id");

-- CreateIndex
CREATE INDEX "decisions_organization_id_case_id_idx" ON "decisions"("organization_id", "case_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_storage_key_key" ON "reports"("storage_key");

-- CreateIndex
CREATE UNIQUE INDEX "reports_qr_token_key" ON "reports"("qr_token");

-- CreateIndex
CREATE INDEX "reports_organization_id_idx" ON "reports"("organization_id");

-- CreateIndex
CREATE UNIQUE INDEX "reports_case_id_version_key" ON "reports"("case_id", "version");

-- CreateIndex
CREATE INDEX "audit_events_organization_id_created_at_idx" ON "audit_events"("organization_id", "created_at");

-- CreateIndex
CREATE INDEX "audit_events_entity_type_entity_id_idx" ON "audit_events"("entity_type", "entity_id");

-- CreateIndex
CREATE UNIQUE INDEX "usage_records_idempotency_key_key" ON "usage_records"("idempotency_key");

-- CreateIndex
CREATE INDEX "usage_records_organization_id_period_month_idx" ON "usage_records"("organization_id", "period_month");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_invoice_number_key" ON "invoices"("invoice_number");

-- CreateIndex
CREATE UNIQUE INDEX "invoices_organization_id_period_month_key" ON "invoices"("organization_id", "period_month");

-- CreateIndex
CREATE UNIQUE INDEX "fraud_patterns_kind_signature_key" ON "fraud_patterns"("kind", "signature");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "batches" ADD CONSTRAINT "batches_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subjects" ADD CONSTRAINT "subjects_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "consent_links" ADD CONSTRAINT "consent_links_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "issuers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_cases" ADD CONSTRAINT "verification_cases_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_cases" ADD CONSTRAINT "verification_cases_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "subjects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_cases" ADD CONSTRAINT "verification_cases_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "certificates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "checks" ADD CONSTRAINT "checks_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issuer_requests" ADD CONSTRAINT "issuer_requests_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "issuer_requests" ADD CONSTRAINT "issuer_requests_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "issuers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "evidence" ADD CONSTRAINT "evidence_issuer_request_id_fkey" FOREIGN KEY ("issuer_request_id") REFERENCES "issuer_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "decisions" ADD CONSTRAINT "decisions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reports" ADD CONSTRAINT "reports_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "verification_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usage_records" ADD CONSTRAINT "usage_records_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "invoices" ADD CONSTRAINT "invoices_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
