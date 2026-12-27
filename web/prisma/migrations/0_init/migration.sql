-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Status" AS ENUM ('NEW', 'IN_PROGRESS', 'APPLIED', 'GOT_REPLY', 'INTERVIEW', 'SELECTED', 'NOT_SELECTED', 'GHOSTED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "WorkMode" AS ENUM ('ONSITE', 'HYBRID', 'REMOTE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "Bucket" AS ENUM ('SCOTLAND', 'UK', 'INTERNATIONAL_REMOTE', 'ABROAD_IRELAND', 'ABROAD_EUROPE', 'ABROAD_WORLD');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'INTERNSHIP', 'GRADUATE_SCHEME', 'PLACEMENT', 'APPRENTICESHIP', 'CONTRACT', 'PART_TIME', 'TEMPORARY', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "ExperienceLevel" AS ENUM ('INTERN', 'ENTRY', 'GRADUATE', 'JUNIOR', 'MID', 'SENIOR', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "SponsorshipStatus" AS ENUM ('AVAILABLE', 'NOT_AVAILABLE', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "DrivingRequirement" AS ENUM ('NOT_MENTIONED', 'DESIRABLE', 'REQUIRED');

-- CreateEnum
CREATE TYPE "LinkCheck" AS ENUM ('NOT_CHECKED', 'OK', 'BLOCKED', 'GONE', 'FAILED', 'PDF_ADDED', 'NO_LINK');

-- CreateEnum
CREATE TYPE "JobTrack" AS ENUM ('IT', 'OTHER', 'ABROAD');

-- CreateEnum
CREATE TYPE "JobCategory" AS ENUM ('SOFTWARE_ENGINEERING', 'SECURITY', 'DATA_AI', 'DEVOPS_CLOUD', 'IT_SUPPORT', 'WAREHOUSE', 'PRODUCTION', 'MACHINING', 'HYDRAULICS_WORKSHOP', 'OTHER');

-- CreateEnum
CREATE TYPE "AttachmentKind" AS ENUM ('JOB_DESCRIPTION_PDF', 'SCREENSHOT', 'TAILORED_CV', 'COVER_LETTER', 'CORRESPONDENCE', 'OTHER');

-- CreateEnum
CREATE TYPE "ActivityType" AS ENUM ('CREATED', 'STATUS_CHANGED', 'NOTE_EDITED', 'ATTACHMENT_ADDED', 'ATTACHMENT_REMOVED', 'SCORED', 'DOCUMENT_GENERATED', 'FIELD_UPDATED');

-- CreateEnum
CREATE TYPE "PracticeTrack" AS ENUM ('INTERVIEW', 'GENERAL');

-- CreateEnum
CREATE TYPE "PracticeCardKind" AS ENUM ('QUESTION', 'PHRASE', 'SCENARIO', 'DECODER');

-- CreateEnum
CREATE TYPE "PracticeRating" AS ENUM ('AGAIN', 'HARD', 'GOOD', 'EASY');

-- CreateEnum
CREATE TYPE "ContactStage" AS ENUM ('TO_CONTACT', 'REQUEST_SENT', 'CONNECTED', 'MESSAGED', 'REPLIED', 'CALL_BOOKED', 'REFERRED', 'NO_REPLY', 'CLOSED');

-- CreateEnum
CREATE TYPE "ContactKind" AS ENUM ('ALUMNI', 'HIRING_MANAGER', 'ENGINEER', 'INTERNAL_RECRUITER', 'AGENCY', 'FRIEND', 'EVENT', 'COMPANY', 'OTHER');

-- CreateEnum
CREATE TYPE "ContactChannel" AS ENUM ('LINKEDIN', 'EMAIL', 'PHONE', 'IN_PERSON', 'REFERRAL', 'OTHER');

-- CreateEnum
CREATE TYPE "CertTrack" AS ENUM ('FREE', 'IT_SUPPORT', 'SOFTWARE_CLOUD', 'AI_DATA', 'CYBER', 'OTHER');

-- CreateEnum
CREATE TYPE "CertPhase" AS ENUM ('NOW', 'NEXT', 'LATER', 'FUTURE');

-- CreateEnum
CREATE TYPE "CertLevel" AS ENUM ('FOUNDATION', 'ASSOCIATE', 'PROFESSIONAL', 'EXPERT');

-- CreateEnum
CREATE TYPE "CertStatus" AS ENUM ('SHORTLIST', 'PLANNED', 'STUDYING', 'BOOKED', 'PASSED', 'HELD', 'DROPPED');

-- CreateEnum
CREATE TYPE "ResearchKind" AS ENUM ('COMPANY', 'INTERVIEW', 'EVENT', 'TOPIC');

-- CreateEnum
CREATE TYPE "ResearchStatus" AS ENUM ('TO_DO', 'RESEARCHING', 'READY', 'DONE');

-- CreateEnum
CREATE TYPE "LlmKind" AS ENUM ('ANTHROPIC', 'OPENAI_COMPATIBLE', 'OLLAMA');

-- CreateEnum
CREATE TYPE "ChatRole" AS ENUM ('USER', 'ASSISTANT');

-- CreateTable
CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT '',
    "companyUrl" TEXT,
    "location" TEXT NOT NULL DEFAULT '',
    "city" TEXT,
    "region" TEXT,
    "country" TEXT NOT NULL DEFAULT 'United Kingdom',
    "countryCode" TEXT NOT NULL DEFAULT 'GB',
    "workMode" "WorkMode" NOT NULL DEFAULT 'UNKNOWN',
    "bucket" "Bucket" NOT NULL,
    "visaRoute" TEXT,
    "track" "JobTrack" NOT NULL DEFAULT 'IT',
    "employmentType" "EmploymentType" NOT NULL DEFAULT 'UNKNOWN',
    "category" "JobCategory" NOT NULL DEFAULT 'SOFTWARE_ENGINEERING',
    "seniority" TEXT,
    "experienceLevel" "ExperienceLevel" NOT NULL DEFAULT 'UNKNOWN',
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "salaryMin" INTEGER,
    "salaryMax" INTEGER,
    "salaryCurrency" TEXT DEFAULT 'GBP',
    "salaryPeriod" TEXT,
    "salaryRaw" TEXT,
    "applyUrl" TEXT,
    "source" TEXT NOT NULL,
    "sourceJobId" TEXT,
    "dedupeKey" TEXT NOT NULL,
    "postedAt" TIMESTAMP(3),
    "closingAt" TIMESTAMP(3),
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "description" TEXT,
    "summary" TEXT,
    "fitScore" DOUBLE PRECISION,
    "fitVerdict" TEXT,
    "fitBreakdown" JSONB,
    "fitRationale" TEXT,
    "strengths" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "gaps" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "redFlags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keywordsToMirror" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "provisional" BOOLEAN NOT NULL DEFAULT false,
    "scoredAt" TIMESTAMP(3),
    "requiresSecurityClearance" BOOLEAN NOT NULL DEFAULT false,
    "visaSponsorship" "SponsorshipStatus" NOT NULL DEFAULT 'UNKNOWN',
    "drivingLicence" "DrivingRequirement" NOT NULL DEFAULT 'NOT_MENTIONED',
    "linkCheck" "LinkCheck" NOT NULL DEFAULT 'NOT_CHECKED',
    "linkCheckNote" TEXT,
    "linkCheckedAt" TIMESTAMP(3),
    "status" "Status" NOT NULL DEFAULT 'NEW',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "appliedAt" TIMESTAMP(3),
    "deadlineAt" TIMESTAMP(3),
    "hasAssignment" BOOLEAN NOT NULL DEFAULT false,
    "assignmentNote" TEXT,
    "assignmentDueAt" TIMESTAMP(3),
    "assignmentDoneAt" TIMESTAMP(3),
    "contactName" TEXT,
    "contactEmail" TEXT,
    "notesJson" JSONB,
    "notesText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "searchRunId" TEXT,

    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Attachment" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" "AttachmentKind" NOT NULL DEFAULT 'OTHER',
    "filename" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA,
    "sha256" TEXT,
    "extractedText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Document" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "path" TEXT,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "type" "ActivityType" NOT NULL,
    "message" TEXT NOT NULL,
    "meta" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SearchRun" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "queries" JSONB,
    "sources" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "jobsFound" INTEGER NOT NULL DEFAULT 0,
    "track" "JobTrack" NOT NULL DEFAULT 'IT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SearchRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AtsScore" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "attachmentId" TEXT,
    "filename" TEXT NOT NULL,
    "score" DOUBLE PRECISION NOT NULL,
    "band" TEXT NOT NULL,
    "report" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AtsScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticeDeck" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "track" "PracticeTrack" NOT NULL,
    "title" TEXT NOT NULL,
    "blurb" TEXT NOT NULL DEFAULT '',
    "teaching" TEXT,
    "icon" TEXT NOT NULL DEFAULT 'MessageSquare',
    "order" INTEGER NOT NULL DEFAULT 0,
    "jobId" TEXT,
    "pinnedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeDeck_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticeDeckJob" (
    "deckId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeDeckJob_pkey" PRIMARY KEY ("deckId","jobId")
);

-- CreateTable
CREATE TABLE "PracticeCard" (
    "id" TEXT NOT NULL,
    "deckId" TEXT NOT NULL,
    "kind" "PracticeCardKind" NOT NULL DEFAULT 'QUESTION',
    "order" INTEGER NOT NULL DEFAULT 0,
    "prompt" TEXT NOT NULL,
    "context" TEXT,
    "answer" TEXT NOT NULL,
    "variants" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "keyPoints" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pitfalls" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notes" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "seconds" INTEGER,
    "jobId" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "sourceKey" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeCard_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticeProgress" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "reps" INTEGER NOT NULL DEFAULT 0,
    "lapses" INTEGER NOT NULL DEFAULT 0,
    "ease" DOUBLE PRECISION NOT NULL DEFAULT 2.5,
    "intervalDays" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastRating" "PracticeRating",
    "streak" INTEGER NOT NULL DEFAULT 0,
    "bestCoverage" DOUBLE PRECISION,
    "starred" BOOLEAN NOT NULL DEFAULT false,
    "lastPractisedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PracticeProgress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PracticeAttempt" (
    "id" TEXT NOT NULL,
    "cardId" TEXT NOT NULL,
    "mode" TEXT NOT NULL DEFAULT 'self',
    "rating" "PracticeRating" NOT NULL,
    "coverage" DOUBLE PRECISION,
    "transcript" TEXT,
    "seconds" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PracticeAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT,
    "company" TEXT NOT NULL DEFAULT '',
    "location" TEXT,
    "kind" "ContactKind" NOT NULL DEFAULT 'OTHER',
    "channel" "ContactChannel" NOT NULL DEFAULT 'LINKEDIN',
    "profileUrl" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "companyUrl" TEXT,
    "companyLinkedin" TEXT,
    "stage" "ContactStage" NOT NULL DEFAULT 'TO_CONTACT',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "firstContactedAt" TIMESTAMP(3),
    "lastContactedAt" TIMESTAMP(3),
    "nextFollowUpAt" TIMESTAMP(3),
    "messagesSent" INTEGER NOT NULL DEFAULT 0,
    "notesJson" JSONB,
    "notesText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactJob" (
    "contactId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ContactJob_pkey" PRIMARY KEY ("contactId","jobId")
);

-- CreateTable
CREATE TABLE "Certification" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT,
    "provider" TEXT NOT NULL DEFAULT '',
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "track" "CertTrack" NOT NULL DEFAULT 'OTHER',
    "phase" "CertPhase" NOT NULL DEFAULT 'LATER',
    "level" "CertLevel" NOT NULL DEFAULT 'FOUNDATION',
    "costGbp" INTEGER,
    "costNote" TEXT,
    "freeRoute" TEXT,
    "examFormat" TEXT,
    "studyHours" INTEGER,
    "validityYears" INTEGER,
    "url" TEXT,
    "whatItProves" TEXT,
    "whyHim" TEXT,
    "bridge" TEXT,
    "watchOuts" TEXT,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "order" INTEGER NOT NULL DEFAULT 0,
    "demandCountable" BOOLEAN NOT NULL DEFAULT true,
    "fromFile" BOOLEAN NOT NULL DEFAULT true,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "status" "CertStatus" NOT NULL DEFAULT 'SHORTLIST',
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "targetDate" TIMESTAMP(3),
    "bookedFor" TIMESTAMP(3),
    "passedAt" TIMESTAMP(3),
    "costPaidGbp" INTEGER,
    "hoursDone" INTEGER NOT NULL DEFAULT 0,
    "notesJson" JSONB,
    "notesText" TEXT,
    "demandAdverts" INTEGER NOT NULL DEFAULT 0,
    "demandCorpus" INTEGER NOT NULL DEFAULT 0,
    "demandByTrack" JSONB,
    "demandSamples" JSONB,
    "demandCheckedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Certification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CertMention" (
    "certificationId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "snippet" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CertMention_pkey" PRIMARY KEY ("certificationId","jobId")
);

-- CreateTable
CREATE TABLE "Research" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT NOT NULL DEFAULT '',
    "kind" "ResearchKind" NOT NULL DEFAULT 'COMPANY',
    "status" "ResearchStatus" NOT NULL DEFAULT 'TO_DO',
    "summary" TEXT,
    "location" TEXT,
    "websiteUrl" TEXT,
    "careersUrl" TEXT,
    "linkedinUrl" TEXT,
    "readyBy" TIMESTAMP(3),
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "notesJson" JSONB,
    "notesText" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Research_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ResearchJob" (
    "researchId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchJob_pkey" PRIMARY KEY ("researchId","jobId")
);

-- CreateTable
CREATE TABLE "ResearchContact" (
    "researchId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchContact_pkey" PRIMARY KEY ("researchId","contactId")
);

-- CreateTable
CREATE TABLE "ResearchCert" (
    "researchId" TEXT NOT NULL,
    "certificationId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ResearchCert_pkey" PRIMARY KEY ("researchId","certificationId")
);

-- CreateTable
CREATE TABLE "Blob" (
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Blob_pkey" PRIMARY KEY ("sha256")
);

-- CreateTable
CREATE TABLE "Doc" (
    "id" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "text" TEXT,
    "blobSha" TEXT,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "rev" INTEGER NOT NULL DEFAULT 1,
    "deletedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Doc_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DocRevision" (
    "id" TEXT NOT NULL,
    "docId" TEXT NOT NULL,
    "rev" INTEGER NOT NULL,
    "text" TEXT,
    "blobSha" TEXT,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DocRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppState" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AppState_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "HarvestAdvert" (
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "sourceJobId" TEXT,
    "url" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "company" TEXT,
    "location" TEXT,
    "postedAt" TIMESTAMP(3),
    "description" TEXT,
    "descLength" INTEGER NOT NULL DEFAULT 0,
    "salaryRaw" TEXT,
    "employmentType" TEXT,
    "workMode" TEXT,
    "sides" TEXT[],
    "raw" JSONB NOT NULL,
    "firstSeenAt" TIMESTAMP(3) NOT NULL,
    "lastSeenAt" TIMESTAMP(3) NOT NULL,
    "seenCount" INTEGER NOT NULL DEFAULT 1,
    "firstFile" TEXT NOT NULL,
    "lastFile" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HarvestAdvert_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "HarvestFile" (
    "name" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "ranAt" TIMESTAMP(3),
    "records" INTEGER NOT NULL,
    "adverts" INTEGER NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "HarvestFile_pkey" PRIMARY KEY ("name")
);

-- CreateTable
CREATE TABLE "LlmProvider" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "LlmKind" NOT NULL,
    "preset" TEXT NOT NULL DEFAULT 'custom',
    "baseUrl" TEXT NOT NULL,
    "apiKeyEnc" TEXT,
    "apiKeyEnv" TEXT,
    "model" TEXT NOT NULL DEFAULT '',
    "contextWindow" INTEGER NOT NULL DEFAULT 32000,
    "maxTokens" INTEGER,
    "temperature" DOUBLE PRECISION,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "lastTestAt" TIMESTAMP(3),
    "lastTestOk" BOOLEAN,
    "lastTestNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LlmProvider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatThread" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT 'New chat',
    "jobId" TEXT,
    "jobLabel" TEXT,
    "providerId" TEXT,
    "model" TEXT,
    "context" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "pinned" BOOLEAN NOT NULL DEFAULT false,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ChatThread_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChatMessage" (
    "id" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "role" "ChatRole" NOT NULL,
    "content" TEXT NOT NULL,
    "thinking" TEXT,
    "providerName" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "durationMs" INTEGER,
    "status" TEXT NOT NULL DEFAULT 'ok',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ChatMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Job_dedupeKey_key" ON "Job"("dedupeKey");

-- CreateIndex
CREATE INDEX "Job_bucket_fitScore_idx" ON "Job"("bucket", "fitScore");

-- CreateIndex
CREATE INDEX "Job_track_status_idx" ON "Job"("track", "status");

-- CreateIndex
CREATE INDEX "Job_experienceLevel_idx" ON "Job"("experienceLevel");

-- CreateIndex
CREATE INDEX "Job_status_idx" ON "Job"("status");

-- CreateIndex
CREATE INDEX "Job_postedAt_idx" ON "Job"("postedAt");

-- CreateIndex
CREATE INDEX "Job_discoveredAt_idx" ON "Job"("discoveredAt");

-- CreateIndex
CREATE INDEX "Job_company_idx" ON "Job"("company");

-- CreateIndex
CREATE INDEX "Job_linkCheck_idx" ON "Job"("linkCheck");

-- CreateIndex
CREATE INDEX "Job_hasAssignment_idx" ON "Job"("hasAssignment");

-- CreateIndex
CREATE INDEX "Attachment_jobId_idx" ON "Attachment"("jobId");

-- CreateIndex
CREATE INDEX "Document_jobId_kind_idx" ON "Document"("jobId", "kind");

-- CreateIndex
CREATE INDEX "Activity_jobId_createdAt_idx" ON "Activity"("jobId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AtsScore_attachmentId_key" ON "AtsScore"("attachmentId");

-- CreateIndex
CREATE INDEX "AtsScore_jobId_idx" ON "AtsScore"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "PracticeDeck_slug_key" ON "PracticeDeck"("slug");

-- CreateIndex
CREATE INDEX "PracticeDeck_track_order_idx" ON "PracticeDeck"("track", "order");

-- CreateIndex
CREATE INDEX "PracticeDeck_jobId_idx" ON "PracticeDeck"("jobId");

-- CreateIndex
CREATE INDEX "PracticeDeckJob_jobId_idx" ON "PracticeDeckJob"("jobId");

-- CreateIndex
CREATE INDEX "PracticeCard_deckId_order_idx" ON "PracticeCard"("deckId", "order");

-- CreateIndex
CREATE INDEX "PracticeCard_jobId_idx" ON "PracticeCard"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "PracticeCard_deckId_sourceKey_key" ON "PracticeCard"("deckId", "sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "PracticeProgress_cardId_key" ON "PracticeProgress"("cardId");

-- CreateIndex
CREATE INDEX "PracticeProgress_dueAt_idx" ON "PracticeProgress"("dueAt");

-- CreateIndex
CREATE INDEX "PracticeAttempt_cardId_createdAt_idx" ON "PracticeAttempt"("cardId", "createdAt");

-- CreateIndex
CREATE INDEX "PracticeAttempt_createdAt_idx" ON "PracticeAttempt"("createdAt");

-- CreateIndex
CREATE INDEX "Contact_stage_idx" ON "Contact"("stage");

-- CreateIndex
CREATE INDEX "Contact_nextFollowUpAt_idx" ON "Contact"("nextFollowUpAt");

-- CreateIndex
CREATE INDEX "Contact_company_idx" ON "Contact"("company");

-- CreateIndex
CREATE INDEX "Contact_archived_idx" ON "Contact"("archived");

-- CreateIndex
CREATE INDEX "ContactJob_jobId_idx" ON "ContactJob"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "Certification_slug_key" ON "Certification"("slug");

-- CreateIndex
CREATE INDEX "Certification_track_phase_order_idx" ON "Certification"("track", "phase", "order");

-- CreateIndex
CREATE INDEX "Certification_status_idx" ON "Certification"("status");

-- CreateIndex
CREATE INDEX "Certification_demandAdverts_idx" ON "Certification"("demandAdverts");

-- CreateIndex
CREATE INDEX "Certification_archived_idx" ON "Certification"("archived");

-- CreateIndex
CREATE INDEX "CertMention_jobId_idx" ON "CertMention"("jobId");

-- CreateIndex
CREATE INDEX "Research_status_idx" ON "Research"("status");

-- CreateIndex
CREATE INDEX "Research_company_idx" ON "Research"("company");

-- CreateIndex
CREATE INDEX "Research_archived_idx" ON "Research"("archived");

-- CreateIndex
CREATE INDEX "Research_readyBy_idx" ON "Research"("readyBy");

-- CreateIndex
CREATE INDEX "ResearchJob_jobId_idx" ON "ResearchJob"("jobId");

-- CreateIndex
CREATE INDEX "ResearchContact_contactId_idx" ON "ResearchContact"("contactId");

-- CreateIndex
CREATE INDEX "ResearchCert_certificationId_idx" ON "ResearchCert"("certificationId");

-- CreateIndex
CREATE UNIQUE INDEX "Doc_path_key" ON "Doc"("path");

-- CreateIndex
CREATE INDEX "Doc_deletedAt_idx" ON "Doc"("deletedAt");

-- CreateIndex
CREATE UNIQUE INDEX "DocRevision_docId_rev_key" ON "DocRevision"("docId", "rev");

-- CreateIndex
CREATE INDEX "HarvestAdvert_company_idx" ON "HarvestAdvert"("company");

-- CreateIndex
CREATE INDEX "HarvestAdvert_postedAt_idx" ON "HarvestAdvert"("postedAt");

-- CreateIndex
CREATE INDEX "HarvestAdvert_lastSeenAt_idx" ON "HarvestAdvert"("lastSeenAt");

-- CreateIndex
CREATE INDEX "HarvestAdvert_source_idx" ON "HarvestAdvert"("source");

-- CreateIndex
CREATE INDEX "ChatThread_jobId_idx" ON "ChatThread"("jobId");

-- CreateIndex
CREATE INDEX "ChatThread_archived_updatedAt_idx" ON "ChatThread"("archived", "updatedAt");

-- CreateIndex
CREATE INDEX "ChatMessage_threadId_createdAt_idx" ON "ChatMessage"("threadId", "createdAt");

-- AddForeignKey
ALTER TABLE "Job" ADD CONSTRAINT "Job_searchRunId_fkey" FOREIGN KEY ("searchRunId") REFERENCES "SearchRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Document" ADD CONSTRAINT "Document_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Activity" ADD CONSTRAINT "Activity_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtsScore" ADD CONSTRAINT "AtsScore_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AtsScore" ADD CONSTRAINT "AtsScore_attachmentId_fkey" FOREIGN KEY ("attachmentId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeDeck" ADD CONSTRAINT "PracticeDeck_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeDeckJob" ADD CONSTRAINT "PracticeDeckJob_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "PracticeDeck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeDeckJob" ADD CONSTRAINT "PracticeDeckJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeCard" ADD CONSTRAINT "PracticeCard_deckId_fkey" FOREIGN KEY ("deckId") REFERENCES "PracticeDeck"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeCard" ADD CONSTRAINT "PracticeCard_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeProgress" ADD CONSTRAINT "PracticeProgress_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "PracticeCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PracticeAttempt" ADD CONSTRAINT "PracticeAttempt_cardId_fkey" FOREIGN KEY ("cardId") REFERENCES "PracticeCard"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactJob" ADD CONSTRAINT "ContactJob_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactJob" ADD CONSTRAINT "ContactJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertMention" ADD CONSTRAINT "CertMention_certificationId_fkey" FOREIGN KEY ("certificationId") REFERENCES "Certification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CertMention" ADD CONSTRAINT "CertMention_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchJob" ADD CONSTRAINT "ResearchJob_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "Research"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchJob" ADD CONSTRAINT "ResearchJob_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchContact" ADD CONSTRAINT "ResearchContact_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "Research"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchContact" ADD CONSTRAINT "ResearchContact_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchCert" ADD CONSTRAINT "ResearchCert_researchId_fkey" FOREIGN KEY ("researchId") REFERENCES "Research"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ResearchCert" ADD CONSTRAINT "ResearchCert_certificationId_fkey" FOREIGN KEY ("certificationId") REFERENCES "Certification"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Doc" ADD CONSTRAINT "Doc_blobSha_fkey" FOREIGN KEY ("blobSha") REFERENCES "Blob"("sha256") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRevision" ADD CONSTRAINT "DocRevision_docId_fkey" FOREIGN KEY ("docId") REFERENCES "Doc"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DocRevision" ADD CONSTRAINT "DocRevision_blobSha_fkey" FOREIGN KEY ("blobSha") REFERENCES "Blob"("sha256") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatThread" ADD CONSTRAINT "ChatThread_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "Job"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatThread" ADD CONSTRAINT "ChatThread_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "LlmProvider"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChatMessage" ADD CONSTRAINT "ChatMessage_threadId_fkey" FOREIGN KEY ("threadId") REFERENCES "ChatThread"("id") ON DELETE CASCADE ON UPDATE CASCADE;

