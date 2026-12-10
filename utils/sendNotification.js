const db = require("../db");
const admin = require("../firebase");
const { sendCentralAlertSMS } = require("./msg91");

// Debounce cache to prevent sending duplicate SMS for multi-user notifications of the same event
const recentCentralAlerts = new Map();

function shouldSendCentralAlert(type, type_id, title) {
  const now = Date.now();
  for (const [k, timestamp] of recentCentralAlerts.entries()) {
    if (now - timestamp > 45000) {
      recentCentralAlerts.delete(k);
    }
  }
  const key = `${type || "general"}_${type_id || "none"}_${title || ""}`;
  if (recentCentralAlerts.has(key)) {
    return false;
  }
  recentCentralAlerts.set(key, now);
  return true;
}

const sendNotification = async (user_id, title, body, type_id=null, type,clinic_id=null) => {
  if (!user_id) {
    throw new Error("user_id is required");
  }

  try {
    // Fetch FCM tokens from DB
    const [rows] = await db.query(
      "SELECT fcm_token FROM user_fcm_tokens WHERE user_id = ?",
      [user_id]
    );

    // Prepare DB insert query
    let query = `INSERT INTO notifications(user_id,title,body`;
    let values = ` VALUES(?,?,?`;
    let params = [user_id, title, body];

    if (type_id) {
      query += `,type_id`;
      values += `,?`;
      params.push(type_id);
    }
    if (type) {
      query += `,type`;
      values += `,?`;
      params.push(type);
    }
    if (clinic_id) {
      query += `,clinic_id`;
      values += `,?`;
      params.push(clinic_id);
    }
    query += `)`;
    values += `)`;
    query += values;

    // Always insert notification (even if no tokens)
    await db.query(query, params);

    // Dispatch central SMS alert asynchronously if enabled
    if (process.env.CENTRAL_ALERT_PHONE_NUMBER && shouldSendCentralAlert(type, type_id, title)) {
      (async () => {
        try {
          await sendCentralAlertSMS({ title, body, type, type_id });
        } catch (smsErr) {
          console.error("  Central SMS dispatch error:", smsErr.message);
        }
      })();
    }

    // Skip sending push notifications to real devices if disabled in .env
    if (process.env.ENABLE_NOTIFICATIONS === 'false') {
      console.log(`[DEV] Push notification skipped via .env (ENABLE_NOTIFICATIONS=false): "${title}"`);
      return { success: true, message: "Push notification skipped via .env" };
    }

    if (rows.length === 0) {
      console.log(` Stored notification for user ${user_id} (no FCM token)`);
      return { success: true, message: "Notification stored only (no token)" };
    }

    let lastResponse;
    for (const token of rows) {
      if (!token.fcm_token) continue;

      const message = {
        token: token.fcm_token,
        // notification: { title, body },
        data: { customData: String(user_id),
                 title:title? String(title):"",
                  body: body?String(body):"",
                  type:type? String(type) :"",
                  type_id: type_id ? String(type_id) : "",
         },
        webpush: { notification: { title, body } },
      };

      try {
        lastResponse = await admin.messaging().send(message);
      } catch (err) {
        console.error(
          `  Error sending to token ${token.fcm_token}:`,
          err.errorInfo?.code || err.message
        );

        // Delete invalid/expired token
        if (
          err.errorInfo?.code === "messaging/invalid-argument" ||
          err.errorInfo?.code === "messaging/registration-token-not-registered"
        ) {
          await db.query(
            "DELETE FROM user_fcm_tokens WHERE fcm_token = ?",
            [token.fcm_token]
          );
          console.log(`️ Deleted invalid FCM token: ${token.fcm_token}`);
        }
      }
    }

    return { success: true, messageId: lastResponse };
  } catch (err) {
    console.error("Error sending notification:", err);
    return { success: false, error: err.message };
  }
};


const notifyUser = async (req, res) => {
  const { title, body } = req.body;
  const user_id = req.user.id;

  const result = await sendNotification(user_id, title, body);
  if (result.success) {
    res.status(200).json(result);
  } else {
    res.status(500).json(result);
  }
};
module.exports={ sendNotification };
