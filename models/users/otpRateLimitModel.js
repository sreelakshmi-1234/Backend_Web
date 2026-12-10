const db = require("../../db");

    async function createOtpRateLimitTable() {
      await db.query(
        "CREATE TABLE IF NOT EXISTS otp_rate_limits (" +
          "scope_key CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, " +
          "window_started_at DATETIME NOT NULL, " +
          "attempt_count INT UNSIGNED NOT NULL DEFAULT 0, " +
          "updated_at DATETIME NOT NULL, " +
          "PRIMARY KEY (scope_key), " +
          "KEY idx_otp_rate_limits_updated_at (updated_at)" +
        ") ENGINE=InnoDB"
      );
    }

    module.exports = { createOtpRateLimitTable };
    