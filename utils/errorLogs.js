// middlewares/errorLogger.js
const db = require("../db"); // your MySQL connection
const { sendTelegramAlert } = require("./telegramAlert");

const errorLogger = async (err, req, res, next) => {
  try {
    const logData = {
      method: req.method,
      url: req.originalUrl,
      user_id: req.user ? req.user.id : null,
      status: res.statusCode && res.statusCode >= 400 ? res.statusCode : 500,
      body: JSON.stringify(req.body || {}),
      query: JSON.stringify(req.query || {}),
      error_message: err.message,
      stack: err.stack,
    };

    await db.query(
      `INSERT INTO api_error_logs 
      (method, url, user_id, status, body, query, error_message, stack) 
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        logData.method,
        logData.url,
        logData.user_id,
        logData.status,
        logData.body,
        logData.query,
        logData.error_message,
        logData.stack,
      ]
    );

    // Send instant alert to Telegram group asynchronously
    sendTelegramAlert({
      method: req.method,
      url: req.originalUrl,
      status: logData.status,
      errorMessage: err.message,
      stack: err.stack,
      body: req.body,
      query: req.query,
      user_id: logData.user_id,
    });
  } catch (logErr) {
    console.error("Failed to log error:", logErr.message);
  }

  return res.status(500).json({
    success: false,
    message: "Something went wrong",
  });
};

module.exports = errorLogger;
