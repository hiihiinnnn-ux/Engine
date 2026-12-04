-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('ADMIN', 'DEVELOPER');

-- CreateEnum
CREATE TYPE "AccountStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'DELETED');

-- CreateEnum
CREATE TYPE "AppStatus" AS ENUM ('ACTIVE', 'STOPPED', 'MISSING');

-- CreateEnum
CREATE TYPE "KeyStatus" AS ENUM ('ACTIVE', 'SUSPENDED', 'REVOKED');

-- CreateEnum
CREATE TYPE "JobState" AS ENUM ('RESERVED', 'DISPATCHED', 'READY', 'PENDING', 'SETTLED');

-- CreateTable
CREATE TABLE "Account" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "status" "AccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "mustChangePassword" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "accountId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RefreshToken" (
    "fingerprint" TEXT NOT NULL,
    "sessionId" UUID NOT NULL,
    "usedAt" TIMESTAMPTZ(3),

    CONSTRAINT "RefreshToken_pkey" PRIMARY KEY ("fingerprint")
);

-- CreateTable
CREATE TABLE "MiniApp" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "logoUrl" TEXT,
    "sourceStatus" "AppStatus" NOT NULL,
    "sourceUpdatedAt" TIMESTAMPTZ(3) NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "MiniApp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AppSettings" (
    "appId" TEXT NOT NULL,
    "dailyLimit" INTEGER NOT NULL DEFAULT 200,
    "userDailyLimit" INTEGER NOT NULL DEFAULT 20,
    "maxOutput" INTEGER NOT NULL DEFAULT 512,
    "instructions" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "AppSettings_pkey" PRIMARY KEY ("appId")
);

-- CreateTable
CREATE TABLE "AppKey" (
    "id" UUID NOT NULL,
    "appId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "wrapped" TEXT,
    "masked" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" "KeyStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AppKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetPeriod" (
    "start" DATE NOT NULL,
    "limit" BIGINT NOT NULL,
    "reserved" BIGINT NOT NULL DEFAULT 0,
    "spent" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "BudgetPeriod_pkey" PRIMARY KEY ("start")
);

-- CreateTable
CREATE TABLE "UsageJob" (
    "id" UUID NOT NULL,
    "appId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "periodStart" DATE NOT NULL,
    "estimate" BIGINT NOT NULL,
    "state" "JobState" NOT NULL DEFAULT 'RESERVED',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "nextAttempt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "generation" TEXT,
    "outcome" TEXT,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cost" BIGINT,
    "gatewayMs" INTEGER,
    "latencyMs" INTEGER,
    "firstTokenMs" INTEGER,

    CONSTRAINT "UsageJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UsageRecord" (
    "requestId" UUID NOT NULL,
    "appId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "outcome" TEXT NOT NULL,
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "cost" BIGINT,
    "gatewayMs" INTEGER,
    "latencyMs" INTEGER,
    "firstTokenMs" INTEGER,
    "createdAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "UsageRecord_pkey" PRIMARY KEY ("requestId")
);

-- CreateTable
CREATE TABLE "DailyAppCounter" (
    "day" DATE NOT NULL,
    "appId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyAppCounter_pkey" PRIMARY KEY ("day","appId")
);

-- CreateTable
CREATE TABLE "DailyUserCounter" (
    "day" DATE NOT NULL,
    "appId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "DailyUserCounter_pkey" PRIMARY KEY ("day","appId","userId")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "actorId" UUID,
    "action" TEXT NOT NULL,
    "target" TEXT,
    "result" TEXT NOT NULL,
    "requestId" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SyncRun" (
    "id" UUID NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "success" BOOLEAN NOT NULL,
    "added" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "disabled" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "SyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EngineSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "instructions" TEXT NOT NULL DEFAULT '',
    "paused" BOOLEAN NOT NULL DEFAULT false,
    "workerHeartbeat" TIMESTAMPTZ(3),

    CONSTRAINT "EngineSettings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Account_email_key" ON "Account"("email");

-- CreateIndex
CREATE INDEX "Session_accountId_revokedAt_idx" ON "Session"("accountId", "revokedAt");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE INDEX "RefreshToken_sessionId_idx" ON "RefreshToken"("sessionId");

-- CreateIndex
CREATE UNIQUE INDEX "AppKey_fingerprint_key" ON "AppKey"("fingerprint");

-- CreateIndex
CREATE UNIQUE INDEX "AppKey_appId_version_key" ON "AppKey"("appId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "UsageJob_generation_key" ON "UsageJob"("generation");

-- CreateIndex
CREATE INDEX "UsageJob_state_nextAttempt_idx" ON "UsageJob"("state", "nextAttempt");

-- CreateIndex
CREATE INDEX "UsageRecord_createdAt_idx" ON "UsageRecord"("createdAt");

-- CreateIndex
CREATE INDEX "UsageRecord_appId_createdAt_idx" ON "UsageRecord"("appId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_id_idx" ON "AuditLog"("createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditLog_action_createdAt_idx" ON "AuditLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "SyncRun_success_createdAt_idx" ON "SyncRun"("success", "createdAt");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RefreshToken" ADD CONSTRAINT "RefreshToken_sessionId_fkey" FOREIGN KEY ("sessionId") REFERENCES "Session"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppSettings" ADD CONSTRAINT "AppSettings_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AppKey" ADD CONSTRAINT "AppKey_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageJob" ADD CONSTRAINT "UsageJob_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageJob" ADD CONSTRAINT "UsageJob_periodStart_fkey" FOREIGN KEY ("periodStart") REFERENCES "BudgetPeriod"("start") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "UsageJob"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyAppCounter" ADD CONSTRAINT "DailyAppCounter_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DailyUserCounter" ADD CONSTRAINT "DailyUserCounter_appId_fkey" FOREIGN KEY ("appId") REFERENCES "MiniApp"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "Account"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE UNIQUE INDEX "AppKey_one_active_per_app" ON "AppKey" ("appId") WHERE "status" = 'ACTIVE';
ALTER TABLE "AppKey" ADD CONSTRAINT "AppKey_wrapping_state" CHECK (("status" = 'REVOKED' AND "wrapped" IS NULL) OR ("status" <> 'REVOKED' AND "wrapped" IS NOT NULL));
ALTER TABLE "BudgetPeriod" ADD CONSTRAINT "BudgetPeriod_nonnegative" CHECK ("reserved" >= 0 AND "spent" >= 0 AND "limit" > 0);
ALTER TABLE "UsageJob" ADD CONSTRAINT "UsageJob_nonnegative" CHECK ("estimate" >= 0 AND ("cost" IS NULL OR "cost" >= 0));
ALTER TABLE "UsageRecord" ADD CONSTRAINT "UsageRecord_nonnegative" CHECK ("cost" IS NULL OR "cost" >= 0);
ALTER TABLE "DailyAppCounter" ADD CONSTRAINT "DailyAppCounter_nonnegative" CHECK ("count" >= 0);
ALTER TABLE "DailyUserCounter" ADD CONSTRAINT "DailyUserCounter_nonnegative" CHECK ("count" >= 0);
CREATE FUNCTION reject_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit entries are append-only';
END
$$;
CREATE TRIGGER audit_append_only BEFORE UPDATE OR DELETE ON "AuditLog"
FOR EACH ROW EXECUTE FUNCTION reject_audit_change();
