-- CreateEnum
CREATE TYPE "ServiceModality" AS ENUM ('TEXT', 'IMAGE', 'DOCUMENT');

-- CreateEnum
CREATE TYPE "PolicyDecision" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'SUPERSEDED');

-- AlterTable
ALTER TABLE "UsageJob" ADD COLUMN     "modality" "ServiceModality" NOT NULL DEFAULT 'TEXT';

-- AlterTable
ALTER TABLE "UsageRecord" ADD COLUMN     "modality" "ServiceModality" NOT NULL DEFAULT 'TEXT';

-- AlterTable
ALTER TABLE "AuditLog" ADD COLUMN     "metadata" JSONB;

-- CreateTable
CREATE TABLE "AppDeveloper" (
    "appId" TEXT NOT NULL,
    "accountId" UUID NOT NULL,

    CONSTRAINT "AppDeveloper_pkey" PRIMARY KEY ("appId","accountId")
);

-- CreateTable
CREATE TABLE "AppServicePolicy" (
    "appId" TEXT NOT NULL,
    "profile" TEXT NOT NULL,
    "ceiling" JSONB NOT NULL,
    "defaults" JSONB NOT NULL,
    "selected" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,

    CONSTRAINT "AppServicePolicy_pkey" PRIMARY KEY ("appId")
);

-- CreateTable
CREATE TABLE "ServicePolicyRequest" (
    "id" UUID NOT NULL,
    "appId" TEXT NOT NULL,
    "requesterId" UUID NOT NULL,
    "reviewerId" UUID,
    "requested" JSONB NOT NULL,
    "revision" INTEGER NOT NULL,
    "status" "PolicyDecision" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ServicePolicyRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AppDeveloper_accountId_appId_idx" ON "AppDeveloper"("accountId", "appId");

-- CreateIndex
CREATE INDEX "ServicePolicyRequest_appId_status_createdAt_idx" ON "ServicePolicyRequest"("appId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "UsageJob_appId_periodStart_idx" ON "UsageJob"("appId", "periodStart");

-- CreateIndex
CREATE INDEX "UsageJob_appId_modality_createdAt_idx" ON "UsageJob"("appId", "modality", "createdAt");

-- AddForeignKey
ALTER TABLE "AppDeveloper" ADD CONSTRAINT "AppDeveloper_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppDeveloper" ADD CONSTRAINT "AppDeveloper_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppServicePolicy" ADD CONSTRAINT "AppServicePolicy_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ServicePolicyRequest" ADD CONSTRAINT "ServicePolicyRequest_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE CASCADE ON UPDATE CASCADE;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alsaf_runtime') THEN
    GRANT SELECT, INSERT, UPDATE ON "AppServicePolicy", "ServicePolicyRequest" TO alsaf_runtime;
    GRANT SELECT, INSERT, DELETE ON "AppDeveloper" TO alsaf_runtime;
  END IF;
END
$$;
