const crypto = require("crypto");
    const db = require("../db");

    let lastCleanupAt = 0;

    function getScopeKey(scope, windowSeconds) {
      return crypto.createHash("sha256").update(scope + ":" + windowSeconds).digest("hex");
    }

    async function cleanupOldRows() {
      const now = Date.now();
      if (now - lastCleanupAt < 60 * 60 * 1000) return;
      lastCleanupAt = now;
      try {
        await db.query(
          "DELETE FROM otp_rate_limits WHERE updated_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 2 DAY) LIMIT 500"
        );
      } catch (error) {
        console.error("OTP limit cleanup failed:", error.code || error.name || "database error");
      }
    }

    async function checkOtpRateLimit(scope, windowSeconds, maxAttempts) {
      if (typeof scope !== "string" || !scope || !Number.isInteger(windowSeconds) || windowSeconds < 1 || !Number.isInteger(maxAttempts) || maxAttempts < 1) {
        throw new Error("Invalid OTP rate limit configuration");
      }
      await cleanupOldRows();
      const scopeKey = getScopeKey(scope, windowSeconds);
      await db.query(
        "INSERT INTO otp_rate_limits (scope_key, window_started_at, attempt_count, updated_at) VALUES (?, UTC_TIMESTAMP(), 1, UTC_TIMESTAMP()) " +
          "ON DUPLICATE KEY UPDATE " +
          "attempt_count = IF(window_started_at <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? SECOND), 1, attempt_count + 1), " +
          "window_started_at = IF(window_started_at <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL ? SECOND), UTC_TIMESTAMP(), window_started_at), " +
          "updated_at = UTC_TIMESTAMP()",
        [scopeKey, windowSeconds, windowSeconds]
      );
      const [rows] = await db.query(
        "SELECT attempt_count, GREATEST(1, ? - TIMESTAMPDIFF(SECOND, window_started_at, UTC_TIMESTAMP())) AS retry_after_seconds " +
          "FROM otp_rate_limits WHERE scope_key = ? LIMIT 1",
        [windowSeconds, scopeKey]
      );
      const row = rows[0];
      if (!row) throw new Error("OTP rate limit row missing after update");
      const allowed = Number(row.attempt_count) <= maxAttempts;
      return {
        allowed,
        retryAfterSeconds: allowed ? 0 : Math.max(1, Number(row.retry_after_seconds) || windowSeconds),
      };
    }

    async function clearOtpRateLimit(scope, windowSeconds) {
      if (typeof scope !== "string" || !scope || !Number.isInteger(windowSeconds) || windowSeconds < 1) {
        throw new Error("Invalid OTP rate limit configuration");
      }
      await db.query("DELETE FROM otp_rate_limits WHERE scope_key = ?", [getScopeKey(scope, windowSeconds)]);
    }

    module.exports = { checkOtpRateLimit, clearOtpRateLimit };
    