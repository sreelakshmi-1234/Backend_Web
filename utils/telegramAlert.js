const axios = require('axios');

// In-memory cache to prevent flooding the Telegram group with duplicate alerts
// Cooldown: 5 minutes (300,000 ms)
const alertCache = new Map();
const COOLDOWN_MS = 5 * 60 * 1000;

// Sensitive keys to mask before sending in alerts
const SENSITIVE_KEYS = [
  'password',
  'confirmpassword',
  'token',
  'refreshtoken',
  'otp',
  'code',
  'authorization',
  'secret',
  'card',
  'cvv',
  'account_number',
  'apikey',
];

/**
 * Recursively mask sensitive fields in objects (e.g. passwords, OTPs)
 */
const sanitizePayload = (data) => {
  if (!data || typeof data !== 'object') return data;
  if (Array.isArray(data)) return data.map(sanitizePayload);

  const sanitized = {};
  for (const [key, value] of Object.entries(data)) {
    const isSensitive = SENSITIVE_KEYS.some((sensitive) =>
      key.toLowerCase().includes(sensitive)
    );
    if (isSensitive) {
      sanitized[key] = '[HIDDEN]';
    } else if (value && typeof value === 'object') {
      sanitized[key] = sanitizePayload(value);
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
};

/**
 * Truncate long strings for Telegram message length limits (max 4096 chars)
 */
const truncate = (str, maxLength = 800) => {
  if (!str) return '';
  return str.length > maxLength ? str.slice(0, maxLength) + '... (truncated)' : str;
};

/**
 * Dispatch an error alert to the configured Telegram group
 */
const sendTelegramAlert = async ({
  method = 'UNKNOWN',
  url = 'UNKNOWN',
  status = 500,
  errorMessage = 'No error message provided',
  stack = '',
  body = null,
  query = null,
  user_id = null,
  extra = null,
} = {}) => {
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;

  if (!botToken || !chatId) {
    // If not configured, silently skip
    return;
  }

  // Deduplication check: prevent spamming the same error repeatedly
  const cacheKey = `${method}:${url}:${errorMessage}`;
  const now = Date.now();
  const lastSent = alertCache.get(cacheKey);

  if (lastSent && now - lastSent < COOLDOWN_MS) {
    // Suppress duplicate alert within cooldown period
    return;
  }
  alertCache.set(cacheKey, now);

  // Clean old cache entries occasionally
  if (alertCache.size > 200) {
    for (const [k, timestamp] of alertCache.entries()) {
      if (now - timestamp > COOLDOWN_MS) {
        alertCache.delete(k);
      }
    }
  }

  try {
    const env = process.env.NODE_ENV || 'production';
    const timestampStr = new Date().toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      dateStyle: 'medium',
      timeStyle: 'medium',
    });

    // Sanitize body and query parameters
    const safeBody = body ? sanitizePayload(body) : null;
    const safeQuery = query ? sanitizePayload(query) : null;

    // Get the first few lines of the stack trace
    const stackSnippet = stack
      ? stack
          .split('\n')
          .slice(0, 4)
          .map((line) => line.trim())
          .join('\n')
      : '';

    let message = `🚨 *Atidi API Error Alert*\n`;
    message += `━━━━━━━━━━━━━━━━━━━━━\n`;
    message += `• *Status:* \`${status}\`\n`;
    message += `• *Route:* \`${method} ${url}\`\n`;
    message += `• *Environment:* \`${env}\`\n`;
    message += `• *User ID:* ${user_id ? `\`${user_id}\`` : '_Anonymous_'}\n`;
    message += `• *Time:* ${timestampStr} IST\n\n`;
    message += `⚠️ *Error:* \`${truncate(errorMessage, 200)}\`\n`;

    if (safeBody && Object.keys(safeBody).length > 0) {
      message += `\n📦 *Payload:*\n\`\`\`json\n${truncate(JSON.stringify(safeBody, null, 2), 400)}\n\`\`\`\n`;
    }

    if (safeQuery && Object.keys(safeQuery).length > 0) {
      message += `\n🔍 *Query:*\n\`\`\`json\n${truncate(JSON.stringify(safeQuery, null, 2), 200)}\n\`\`\`\n`;
    }

    if (stackSnippet) {
      message += `\n📍 *Stack:*\n\`\`\`\n${truncate(stackSnippet, 500)}\n\`\`\`\n`;
    }

    if (extra) {
      message += `\nℹ️ *Info:* ${truncate(JSON.stringify(extra), 200)}\n`;
    }

    // Send to Telegram API asynchronously without blocking
    await axios.post(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        chat_id: chatId,
        text: message,
        parse_mode: 'Markdown',
      },
      { timeout: 5000 }
    );
  } catch (err) {
    // Fail-safe: Never let alert failure crash or affect the main server
    console.error('Telegram alert notification failed:', err.message);
  }
};

module.exports = {
  sendTelegramAlert,
};
