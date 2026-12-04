import { ApiError } from "../../../packages/contracts/src/index";
import { db } from "../../../packages/database/src/index";

const windowSeconds = 15 * 60;

export async function limitLogin(ipHash: string, emailHash: string) {
  const [result] = await db.$queryRaw<{ retry_after: number }[]>`
    WITH login_time AS (SELECT statement_timestamp() AS now), updated AS (
      INSERT INTO "LoginThrottle" (scope, subject, attempts, expires_at)
      SELECT scope, subject, 1, login_time.now + make_interval(secs => ${windowSeconds}::int)
      FROM (VALUES ('email', ${emailHash}), ('ip', ${ipHash})) AS subjects (scope, subject)
      CROSS JOIN login_time
      ORDER BY scope, subject
      ON CONFLICT (scope, subject) DO UPDATE SET
        attempts = CASE WHEN "LoginThrottle".expires_at <= statement_timestamp()
          THEN 1 ELSE LEAST("LoginThrottle".attempts + 1, 46) END,
        expires_at = CASE WHEN "LoginThrottle".expires_at <= statement_timestamp()
          THEN EXCLUDED.expires_at ELSE "LoginThrottle".expires_at END
      RETURNING scope, attempts, expires_at
    )
    SELECT COALESCE(
      MAX(GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - login_time.now)))))::int, 0
    ) AS retry_after
    FROM updated CROSS JOIN login_time
    WHERE attempts > CASE scope WHEN 'email' THEN 10 ELSE 45 END
  `;
  if (result.retry_after > 0)
    throw new ApiError(429, "LOGIN_RATE_LIMITED", result.retry_after);
}

// Deletes only expired counters. The bounded sweep is driven by actual traffic.
export async function pruneLoginThrottle() {
  await db.$executeRaw`
    DELETE FROM "LoginThrottle" AS stale USING (
      SELECT scope, subject FROM "LoginThrottle"
      WHERE expires_at <= statement_timestamp()
      ORDER BY expires_at LIMIT 500 FOR UPDATE SKIP LOCKED
    ) AS expired
    WHERE stale.scope = expired.scope AND stale.subject = expired.subject
      AND stale.expires_at <= statement_timestamp()
  `;
}
