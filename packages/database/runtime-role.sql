-- Run as the migration owner. Grant this group to the dedicated runtime login.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'alsaf_runtime') THEN
    CREATE ROLE alsaf_runtime NOLOGIN;
  END IF;
END
$$;
GRANT CONNECT ON DATABASE alsaf_engine TO alsaf_runtime;
GRANT USAGE ON SCHEMA public TO alsaf_runtime;
GRANT SELECT, INSERT, UPDATE ON
  "Account", "Session", "RefreshToken", "MiniApp", "AppSettings", "AppKey",
  "BudgetPeriod", "UsageJob", "UsageRecord", "DailyAppCounter", "DailyUserCounter", "EngineSettings"
TO alsaf_runtime;
GRANT SELECT, INSERT ON "AuditLog", "SyncRun" TO alsaf_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON "LoginThrottle" TO alsaf_runtime;
GRANT SELECT, INSERT, UPDATE ON "AppServicePolicy", "ServicePolicyRequest" TO alsaf_runtime;
GRANT SELECT, INSERT, DELETE ON "AppDeveloper" TO alsaf_runtime;
REVOKE CREATE ON SCHEMA public FROM alsaf_runtime;
