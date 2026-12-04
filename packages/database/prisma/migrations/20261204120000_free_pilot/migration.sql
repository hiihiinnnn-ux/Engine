CREATE TABLE "LoginThrottle" (
  "scope" TEXT NOT NULL CHECK ("scope" IN ('email', 'ip')),
  "subject" TEXT NOT NULL,
  "attempts" INTEGER NOT NULL CHECK ("attempts" BETWEEN 1 AND 46),
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "LoginThrottle_pkey" PRIMARY KEY ("scope", "subject")
);

CREATE INDEX "LoginThrottle_expires_at_idx" ON "LoginThrottle"("expires_at");

-- The runtime group is created separately from migrations in managed environments.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alsaf_runtime') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "LoginThrottle" TO alsaf_runtime;
  END IF;
END
$$;
