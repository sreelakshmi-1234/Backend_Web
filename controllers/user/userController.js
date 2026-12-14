const jwt = require("jsonwebtoken");
require("dotenv").config();
const db = require("../../db");
const { checkOtpRateLimit, clearOtpRateLimit } = require("../../utils/otpRateLimit");
const path = require("path");
const fs = require("fs");
const multer = require("multer");
const bcrypt = require("bcrypt");
const generateOTP = require("../../utils/otpGenerator");
const sendOtpToUser = require("../../utils/sendOtpToUser");
const { sendMsg91Otp } = require("../../utils/msg91");
const { configureUpload } = require("../../utils/imageUpload");
const generateAndStoreAuthToken = require("../../utils/authToken");
const { formatLocalDate } = require("../../utils/timeChange");
const sendOtp = require("../../utils/twiliomobileOTP");
const admin = require("../../firebase");
const { sendNotification } = require('../../utils/sendNotification');
const { addPermissions } = require("../../utils/roleModules");
const {
  singleImageUpload,
  multipleImagesUpload,
  deleteFileFromS3,
  moveFileOnS3,
} = require("../../utils/s3Bucket");
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
} = require("../../utils/brevoService");
const sendSmtpEmail = require("../../services/emailservice");
function withTimeout(promise, ms = 6000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Email request timed out")), ms)
    ),
  ]);
}

function getPhoneVariants(rawPhone) {
  if (!rawPhone) return [];
  const str = String(rawPhone).trim();
  const digitsOnly = str.replace(/\D/g, "");
  const variants = new Set();
  if (str) variants.add(str);
  if (digitsOnly) {
    variants.add(digitsOnly);
    if (digitsOnly.length === 10) {
      variants.add("+91" + digitsOnly);
      variants.add("91" + digitsOnly);
    } else if (digitsOnly.length === 12 && digitsOnly.startsWith("91")) {
      variants.add(digitsOnly.slice(2));
      variants.add("+" + digitsOnly);
    }
  }
  return Array.from(variants);
}

const OTP_SEND_RATE_POLICIES = [
  { windowSeconds: 15 * 60, maxAttempts: 3 },
  { windowSeconds: 24 * 60 * 60, maxAttempts: 10 },
];
const OTP_VERIFY_RATE_POLICIES = [
  { windowSeconds: 10 * 60, maxAttempts: 5 },
  { windowSeconds: 24 * 60 * 60, maxAttempts: 10 },
];

async function enforceOtpRatePolicies(res, scopes, policies, message) {
  for (const scope of scopes) {
    for (const policy of policies) {
      const result = await checkOtpRateLimit(scope, policy.windowSeconds, policy.maxAttempts);
      if (!result.allowed) {
        res.setHeader("Retry-After", String(result.retryAfterSeconds));
        res.status(429).json({ success: false, message });
        return false;
      }
    }
  }
  return true;
}

async function clearOtpRatePolicies(scopes, policies) {
  for (const scope of scopes) {
    for (const policy of policies) {
      await clearOtpRateLimit(scope, policy.windowSeconds);
    }
  }
}

//Roles
// 1 = super_admin
// 2 = clinic_admin
// 3 = branch_admin
// 4 = doctor
// 5 = receptionist
// 6 = executive
// 7 = patient
// 8 = customer care
function getIndiaDate() {
  const now = new Date();

  // Convert to IST by using toLocaleString with Asia/Kolkata timezone
  const indiaTimeString = now.toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
  });

  // Create a new Date object in IST
  const indiaDate = new Date(indiaTimeString);

  // Format as YYYY-MM-DD
  return (
    indiaDate.getFullYear() +
    "-" +
    String(indiaDate.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(indiaDate.getDate()).padStart(2, "0")
  );
}
function getIndiaDateTime() {
  const now = new Date();

  // Convert to IST
  const indiaTimeString = now.toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
  });
  const indiaDate = new Date(indiaTimeString);

  // Format date as YYYY-MM-DD
  const date =
    indiaDate.getFullYear() +
    "-" +
    String(indiaDate.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(indiaDate.getDate()).padStart(2, "0");

  // Format time as HH:mm:ss
  const time =
    String(indiaDate.getHours()).padStart(2, "0") +
    ":" +
    String(indiaDate.getMinutes()).padStart(2, "0") +
    ":" +
    String(indiaDate.getSeconds()).padStart(2, "0");

  return { date, time };
}
const deleteFileIfExists = (relativePath) => {
  if (!relativePath) return;
  const cleanPath = relativePath.replace(/^\/?uploads\/?/, "");
  const fullPath = path.join(__dirname, "..", "..", "uploads", cleanPath);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, (err) => {
      if (err && err.code !== "ENOENT") {
        console.error("Error deleting file:", err);
      }
    });
  }
};

const registerSendOTP = async (req, res, next) => {
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile || "";
  const rawCountryCode = req.body.phone_country_code || req.body.country_code || "+91";
  const phone_country_code = String(rawCountryCode).startsWith("+") ? String(rawCountryCode).trim() : `+${String(rawCountryCode).trim()}`;
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawType = (req.body.type || (email && !rawPhone ? "email" : "phone_number")).toString().toLowerCase();

  const isEmail = rawType === "email";
  const isPhone = rawType === "phone_number" || rawType === "phone" || rawType === "mobile" || rawType === "sms";
  if (!isEmail && !isPhone) return res.status(400).json({ success: false, message: "Invalid verification method" });
  if (isEmail && (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))) return res.status(400).json({ success: false, message: "Enter a valid email address" });

  let cleanPhone = String(rawPhone || "").replace(/\D/g, "");
  if (phone_country_code === "+91") {
    if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
  } else if (phone_country_code === "+1") {
    if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
  } else if (phone_country_code === "+62") {
    if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
  }

  if ((isEmail && !email) || (isPhone && !cleanPhone) || (!email && !cleanPhone)) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields: email or phone number" });
  }

  if (cleanPhone) {
    if (phone_country_code === "+91") {
      if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid 10-digit Indian phone number" });
      }
    } else if (phone_country_code === "+1") {
      if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid 10-digit US phone number (area code cannot start with 0 or 1)" });
      }
    } else if (phone_country_code === "+62") {
      if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid Indonesian mobile number (9-12 digits starting with 8, excluding leading 0)" });
      }
    } else {
      if (cleanPhone.length < 7 || cleanPhone.length > 15) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid phone number (7-15 digits)" });
      }
    }
  }

  const signupIdentities = [];
  if (isEmail && email) signupIdentities.push("email:" + email);
  if (isPhone && cleanPhone) signupIdentities.push("phone:" + phone_country_code + ":" + cleanPhone);
  const signupSendScopes = signupIdentities.map((identity) => "signup-send:" + identity);
  const signupVerifyScopes = signupIdentities.map((identity) => "signup-verify:" + identity);
  try {
    if (!await enforceOtpRatePolicies(res, signupSendScopes, OTP_SEND_RATE_POLICIES, "Too many verification code requests. Please try again later.")) return;
  } catch (rateLimitError) {
    return next(rateLimitError);
  }

  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  const connection = await db.getConnection();
  try {
    if (!connection)
      throw new Error("Failed to get DB connection registerSendOTP");
    await connection.beginTransaction();

    const checks = [];
    const values = [];

    if (email) {
      checks.push(`email = ?`);
      values.push(email);
    }

    if (cleanPhone && phoneVariants.length > 0) {
      checks.push(`phone_number IN (?)`);
      values.push(phoneVariants);
    }

    if (checks.length > 0) {
      const [check] = await connection.query(
        `SELECT 
           CASE 
             WHEN email = ? THEN 'email' 
             ELSE 'phone' 
           END as conflict 
         FROM users 
         WHERE (${checks.join(" OR ")})
           AND role_id = 7
           AND (relation != "others" OR relation IS NULL) AND delete_status = 0
         LIMIT 1`,
        [email || "", ...values]
      );

      if (check.length > 0) {
        if (connection) await connection.rollback();
        const field = check[0].conflict === "email" ? "Email" : "Phone Number";
        return res
          .status(400)
          .json({ success: false, message: `${field} already exists` });
      }
    }

    const otp = generateOTP();
    const now = new Date();
    console.log(`\n========================================`);
    console.log(`[LOCAL DEV OTP] Signup OTP for ${cleanPhone || email}: >>> ${otp} <<<`);
    console.log(`========================================\n`);

    if (email) {
      await connection.query(
        `UPDATE otp SET status = 1 WHERE email = ? AND status = 0`,
        [email]
      );
    }
    if (cleanPhone && phoneVariants.length > 0) {
      await connection.query(
        `UPDATE otp SET status = 1 WHERE phone_number IN (?) AND status = 0`,
        [phoneVariants]
      );
    }

    // Insert OTP with all available contact info so either can be verified
    const [otpInsertResult] = await connection.query(
      `INSERT INTO otp (email, phone_number, otp, created_at) VALUES (?, ?, ?, ?)`,
      [email || null, cleanPhone || null, otp, now]
    );

    await connection.commit();
    try {
      await clearOtpRatePolicies(signupVerifyScopes, OTP_VERIFY_RATE_POLICIES);
    } catch (rateClearError) {
      console.error("Could not clear signup OTP attempt counters:", rateClearError.code || rateClearError.name || "database error");
    }

    if (isEmail && email) {
      const otpId = otpInsertResult.insertId;
      const supportPhone = process.env.BREVO_SUPPORT_CONTACT_NUMBER || "+91-XXXXXXXXXX";
      const supportEmail = process.env.BREVO_SUPPORT_EMAIL || "support@atidinricare.com";
      const templateName = process.env.BREVO_TEMPLATE_NAME || "ATIDI NRI CARE";
      const htmlContent = [
        "<div style='font-family: Arial, sans-serif; line-height: 1.6; color: #333;'>",
        "<p>Hello,</p><p>Your One-Time Password (OTP) is:</p>",
        "<h2 style='color: #007BFF;'>" + otp + "</h2>",
        "<p>Do not share this OTP with anyone. ATIDI NRI CARE will never ask you for your OTP.</p>",
        "<p>If you did not request this code, please ignore this email.</p>",
        "<p><strong>Support:</strong> " + supportPhone + "<br><strong>Email:</strong> " + supportEmail + "</p>",
        "<p>Regards,<br>Team,<br><strong>" + templateName + "</strong></p></div>",
      ].join("");
      let emailResult = null;
      try {
        emailResult = await withTimeout(sendEmail({
          to: email,
          subject: "Your OTP Code – ATIDI NRI CARE",
          htmlContent,
        }), 10000);
      } catch (emailError) {
        console.error("Signup email delivery failed:", emailError.code || emailError.name || "provider error");
      }
      if (!emailResult || emailResult.success !== true || emailResult.messageId === "dev-mock-message-id") {
        try {
          await connection.query("UPDATE otp SET status = 1 WHERE id = ? AND status = 0", [otpId]);
        } catch (cleanupError) {
          console.error("Could not deactivate undelivered signup OTP:", cleanupError.code || cleanupError.name || "database error");
        }
        return res.status(503).json({ success: false, message: "Could not send the verification email. Please try again." });
      }
      return res.status(200).json({ success: true, message: "OTP sent to Email" });
    }

    res.status(200).json({ success: true, message: "OTP sent to Phone Number" });
    setImmediate(async () => {
      try {
        await withTimeout(sendMsg91Otp(cleanPhone, otp, phone_country_code), 6000);
      } catch (smsError) {
        console.error("SMS failed:", smsError.code || smsError.name || "provider error");
      }
    });

  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error sending register OTP:", error);
    error.module = "patient";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

// const registerSendOTP = async (req, res) => {
//   const { phone_number, phone_country_code, email } = req.body;

//   if (!phone_number || !phone_country_code || !email) {
//     return res.status(400).json({ message: 'Missing required fields' });
//   }
//   const connection = await db.getConnection();
//   try {
//     const checks = [];
//     const values = [];

//     if (email) {
//       checks.push(`email = ?`);
//       values.push(email);
//     }

//     if (phone_number) {
//       checks.push(`phone_number = ?`);
//       values.push(phone_number);
//     }

//     if (checks.length === 0) {
//       return res.status(400).json({ success: false, message: 'Email or phone number is required' });
//     }

//     const [check] = await connection.query(
//       `SELECT
//          CASE
//            WHEN email = ? THEN 'email'
//            WHEN phone_number = ? THEN 'phone'
//          END as conflict
//        FROM users
//        WHERE (${checks.join(' OR ')})
//          AND role_id = 7
//          AND relation = 'self'
//        LIMIT 1`,
//       [...values, ...values] // Used twice in CASE and WHERE
//     );

//     if (check.length > 0) {
//       const field = check[0].conflict === 'email' ? 'Email' : 'Phone number';
//       return res.status(400).json({ success: false, message: `${field} already exists` });
//     }

//     const otp = generateOTP();

//     await connection.query(
//       `INSERT INTO otp (email, phone_number, otp) VALUES (?, ?, ?)`,
//       [email, phone_number, otp]
//     );
//     const final_phone_number = phone_country_code + phone_number;
//    const message = "This otp isvalid for only 10 min,Please do not share it with anyone";
//     //await sendOtpToUser(email, otp); // 💡 clean and reusable
//     await sendOtp(otp, message, final_phone_number).then(success => {
//       if (success) {
//         console.log('OTP successfully sent.');
//       } else {
//         console.log('OTP sending failed.');
//       }
//     });

//     res.status(200).json({
//       success: true,
//       message: 'OTP sent to email',
//       otp
//     });
//   } catch (error) {
//     console.error('Error:', error);
//     res.status(500).json({ message: 'Error sending OTP' });
//   } finally {
//     connection.release();
//   }
// };
const verifyOtp = async (req, res, next) => {
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile;
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;
  const rawType = req.body.type ? String(req.body.type).toLowerCase() : null;

  if (!otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing OTP" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).trim() : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  try {
    let query = `SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)`;
    let params = [otp, parseInt(otp, 10) || 0];

    if (rawType === "email" || (email && !cleanPhone)) {
      if (!email) {
        return res.status(400).json({ success: false, message: "Missing email" });
      }
      query += ` AND email = ?`;
      params.push(email);
    } else if (rawType === "phone_number" || rawType === "phone" || rawType === "mobile" || rawType === "sms" || (cleanPhone && !email)) {
      if (!cleanPhone) {
        return res.status(400).json({ success: false, message: "Missing phone number" });
      }
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    } else if (email && cleanPhone) {
      query += ` AND (email = ? OR phone_number IN (?))`;
      params.push(email, phoneVariants);
    }

    query += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await db.query(query, params);

    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "The OTP is invalid or has already been used" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }

    res.status(200).json({
      success: true,
      message: "OTP verified successfully",
    });
  } catch (error) {
    console.error("Error verifying OTP:", error);
    error.module = "users";
    next(error);
  }
};

const verifyOtpAndRegisterUser = async (req, res, next) => {
  const { full_name, password = null, referral_source = null } = req.body;
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile;
  const rawCountryCode = req.body.phone_country_code || req.body.country_code || "+91";
  const phone_country_code = String(rawCountryCode).startsWith("+") ? String(rawCountryCode).trim() : `+${String(rawCountryCode).trim()}`;
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;
  const rawType = req.body.type ? String(req.body.type).toLowerCase() : null;

  if (!full_name || (!rawPhone && !email) || !otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  let cleanPhone = String(rawPhone || "").replace(/\D/g, "");
  if (phone_country_code === "+91") {
    if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
  } else if (phone_country_code === "+1") {
    if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
  } else if (phone_country_code === "+62") {
    if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
  }

  if (cleanPhone) {
    if (phone_country_code === "+91") {
      if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid 10-digit Indian phone number" });
      }
    } else if (phone_country_code === "+1") {
      if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid 10-digit US phone number (area code cannot start with 0 or 1)" });
      }
    } else if (phone_country_code === "+62") {
      if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid Indonesian mobile number (9-12 digits starting with 8, excluding leading 0)" });
      }
    } else {
      if (cleanPhone.length < 7 || cleanPhone.length > 15) {
        return res
          .status(400)
          .json({ success: false, message: "Please enter a valid phone number (7-15 digits)" });
      }
    }
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  const formattedFullName = full_name
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase()); // converts to "Ram Chow"
  let hashedPassword = password;
  if (password) {
    hashedPassword = await bcrypt.hash(password, 10);
  }
  let connection;

  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection verifyotpandregister");
    await connection.beginTransaction();

    let query = `SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)`;
    let params = [otp, parseInt(otp, 10) || 0];

    if (rawType === "email" || (email && !cleanPhone)) {
      query += ` AND email = ?`;
      params.push(email);
    } else if (rawType === "phone_number" || rawType === "phone" || rawType === "mobile" || rawType === "sms" || (cleanPhone && !email)) {
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    } else if (email && cleanPhone) {
      query += ` AND (email = ? OR phone_number IN (?))`;
      params.push(email, phoneVariants);
    }

    query += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await connection.query(query, params);

    if (otpResult.length === 0) {
      if (connection) await connection.rollback();
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      if (connection) await connection.rollback();
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }

    if (password && email) {
      const [otherAccounts] = await connection.query(
        `SELECT password FROM users 
         WHERE delete_status = 0 
         AND (relation != 'others' OR relation IS NULL) 
         AND email = ?`,
        [email]
      );
      for (const other of otherAccounts) {
        if (other.password && (await bcrypt.compare(password, other.password))) {
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "This email exists for another account. Please choose a different password to distinguish portals.",
          });
        }
      }
    }

    const [insertResult] = await connection.query(
      `INSERT INTO users (role_id, full_name, phone_number, email, phone_country_code, status, password, referral_source)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      [7, formattedFullName, cleanPhone || null, email || null, phone_country_code, hashedPassword, referral_source]
    );

    const newUserId = insertResult.insertId;
    const auth_token = await generateAndStoreAuthToken(newUserId, 7);

    await connection.query(
      `UPDATE otp SET user_id = ?, status = 1 WHERE id = ?`,
      [newUserId, otpEntry.id]
    );

    await connection.commit();

    res.status(200).json({
      success: true,
      message: "User registered and authenticated successfully",
      user_id: newUserId,
      full_name,
      email,
      phone_number: cleanPhone,
      auth_token
    });

    (async () => {
      const { date, time } = getIndiaDateTime();
      const now = formatLocalDate(date) + " " + time + "IST";
      const response = { "messageId": 1, success: true, error: "error" };
      if (response.success) {
        console.log("  Welcome email sent. Message ID:", response.messageId);
      } else {
        console.error("  Failed to send welcome email:", response.error);
      }
    })();
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error verifying OTP and registering user:", error);
    error.module = "users";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const RegisterUser = async (req, res, next) => {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const full_name = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  const referral_source = body.referral_source || null;
  const rawPhoneValue = body.phone_number || body.phone_no || body.phone || body.mobile || "";
  const rawPhone = String(rawPhoneValue || "").trim();
  const phone_country_code = body.phone_country_code || body.country_code || "+91";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : null;
  const otp = body.otp !== undefined && body.otp !== null ? String(body.otp).trim() : "";
  const rawType = typeof body.type === "string" ? body.type.trim().toLowerCase() : "";
  const phoneTypes = ["phone_number", "phone", "mobile", "sms"];
  const isEmailSignup = rawType === "email" || (!rawType && Boolean(email) && !rawPhone);
  const isPhoneSignup = phoneTypes.includes(rawType) || (!rawType && Boolean(rawPhone));

  if (rawType && rawType !== "email" && !phoneTypes.includes(rawType)) {
    return res.status(400).json({ success: false, message: "Invalid verification method" });
  }
  if (!full_name || !otp || !/^\d{4}$/.test(otp) || (!rawPhone && !email)) {
    return res.status(400).json({ success: false, message: "Enter your name, contact details, and valid four-digit verification code" });
  }
  if (isEmailSignup && (!email || email.length > 254 || !/^\S+@\S+\.\S+$/.test(email))) {
    return res.status(400).json({ success: false, message: "Enter a valid email address" });
  }
  if (password && (password.length < 12 || !/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password) || !/[^A-Za-z0-9]/.test(password))) {
    return res.status(400).json({ success: false, message: "Password must contain at least 12 characters, uppercase and lowercase letters, a number, and a symbol" });
  }
  if (isPhoneSignup && !rawPhone) {
    return res.status(400).json({ success: false, message: "Phone signup requires a phone number" });
  }

  let cleanPhone = rawPhone;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const verifyRateScopes = [];
  if (isEmailSignup && email) verifyRateScopes.push("signup-verify:email:" + email);
  if (isPhoneSignup && cleanPhone) verifyRateScopes.push("signup-verify:phone:" + phone_country_code + ":" + cleanPhone);
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];
  const formattedFullName = full_name.toLowerCase().replace(/\b\w/g, (character) => character.toUpperCase());
  let connection = null;

  try {
    if (!await enforceOtpRatePolicies(res, verifyRateScopes, OTP_VERIFY_RATE_POLICIES, "Too many verification attempts. Request a new code later.")) return;
    const hashedPassword = password ? await bcrypt.hash(password, 10) : null;
    connection = await db.getConnection();
    if (!connection) throw new Error("Failed to get DB connection RegisterUser");
    await connection.beginTransaction();

    let query = "SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)";
    const params = [otp, parseInt(otp, 10) || 0];
    if (isEmailSignup) {
      query += " AND email = ?";
      params.push(email);
    } else if (isPhoneSignup) {
      query += " AND phone_number IN (?)";
      params.push(phoneVariants);
    } else if (email && cleanPhone) {
      query += " AND (email = ? OR phone_number IN (?))";
      params.push(email, phoneVariants);
    }
    query += " ORDER BY id DESC LIMIT 1 FOR UPDATE";

    const [otpResult] = await connection.query(query, params);
    if (otpResult.length === 0) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "The OTP is invalid or has already been used" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at).getTime();
    const ageMs = Date.now() - otpCreatedAt;
    if (!Number.isFinite(otpCreatedAt) || ageMs < 0 || ageMs > 10 * 60 * 1000) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "OTP has expired. Please request a new one." });
    }

    if (email) {
      const [existingPatients] = await connection.query(
        "SELECT id FROM users WHERE email = ? AND role_id = 7 AND delete_status = 0 AND (relation != 'others' OR relation IS NULL) LIMIT 1 FOR UPDATE",
        [email]
      );
      if (existingPatients.length > 0) {
        await connection.rollback();
        return res.status(409).json({ success: false, message: "Email already exists" });
      }
    }

    if (password && email) {
      const [otherAccounts] = await connection.query(
        "SELECT password FROM users WHERE delete_status = 0 AND (relation != 'others' OR relation IS NULL) AND email = ?",
        [email]
      );
      for (const other of otherAccounts) {
        if (other.password && await bcrypt.compare(password, other.password)) {
          await connection.rollback();
          return res.status(400).json({ success: false, message: "This email exists for another account. Please choose a different password to distinguish portals." });
        }
      }
    }

    const [insertResult] = await connection.query(
      "INSERT INTO users (role_id, full_name, phone_number, email, phone_country_code, status, password, referral_source) VALUES (?, ?, ?, ?, ?, 0, ?, ?)",
      [7, formattedFullName, cleanPhone || null, email || null, phone_country_code, hashedPassword, referral_source]
    );
    const newUserId = insertResult.insertId;
    const [consumeResult] = await connection.query(
      "UPDATE otp SET user_id = ?, status = 1 WHERE id = ? AND status = 0",
      [newUserId, otpEntry.id]
    );
    if (!consumeResult || consumeResult.affectedRows !== 1) {
      await connection.rollback();
      return res.status(400).json({ success: false, message: "The OTP is invalid or has already been used" });
    }

    const auth_token = await generateAndStoreAuthToken(newUserId, 7);
    await connection.commit();
    try {
      await clearOtpRatePolicies(verifyRateScopes, OTP_VERIFY_RATE_POLICIES);
    } catch (rateClearError) {
      console.error("Could not clear signup OTP attempt counters:", rateClearError.code || rateClearError.name || "database error");
    }
    return res.status(200).json({
      success: true,
      message: "User registered and authenticated successfully",
      user_id: newUserId,
      full_name,
      email,
      phone_number: cleanPhone,
      auth_token,
    });
  } catch (error) {
    if (connection) {
      try { await connection.rollback(); } catch (_) { }
    }
    console.error("Error registering user:", error.code || error.name || "database error");
    error.module = "users";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const updatePassword = async (req, res, next) => {
  const { user_id, email, password } = req.body;

  if ((!user_id && !email) || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    let query = `UPDATE users SET password = ? 
                 WHERE delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL)`;
    let params = [hashedPassword];

    if (user_id) {
      query += ` AND id = ?`;
      params.push(user_id);
    } else if (email) {
      query += ` AND email = ?`;
      params.push(email);
    }

    const [result] = await db.query(query, params);
    let full_name_query = `SELECT id,email,full_name FROM users WHERE  delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL) `;
    let paramss = [];

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }
    if (user_id) {
      full_name_query += ` AND id = ? `;
      paramss.push(user_id);
    } else if (email) {
      full_name_query += ` AND email = ? `;
      paramss.push(email);
    }
    const [[fname]] = await db.query(full_name_query, paramss);

    let sendemailid = "";
    if (email) sendemailid = email;
    if (user_id) sendemailid = fname.email;
    const { date, time } = getIndiaDateTime();
    const now = formatLocalDate(date) + " " + time + "IST";

    const auth_token = await generateAndStoreAuthToken(fname.id, 7);
    res
      .status(200)
      .json({ success: true, message: "Password successfully updated", auth_token });
    (async () => {
      /**    const response = await sendEmail({
        to: sendemailid, // recipient email
        subject: "Your Password Has Been Successfully Updated – ATIDI NRI CARE",
        htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <p>Hello <strong>${fname.full_name}</strong>,</p>
  
        <p>This is to confirm that your account password has been successfully updated on <strong>${now}</strong>.</p>
  
        <p>If you made this change, no further action is required.</p>
  
        <p>If you did not request this password change, please contact our support team immediately so we can secure your account.</p>
  
        <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
        <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
  
        <p>Stay secure,<br></p>
  
        <p>Regards,</p>
        <p>Team,</p>
        <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
      </div>
    `,
      });*/
      const response = { "messageId": 1, success: true, error: "error" };
      if (response.success) {
        console.log(
          "  Email sent successfully. Message ID:",
          response.messageId
        );
      } else {
        console.error("  Failed to send email:", response.error);
      }
    })();
  } catch (error) {
    console.error("Error updating password", error);
    next(error);
    // return res.status(500).json({ message: "Internal server error" });
  }
};
const addRelatedUser1 = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || ![7].includes(currentUser.role_id)) {
    return res.status(403).json({ success: false, message: "Access denied." });
  }

  const parentId = currentUser.id;

  const upload = configureUpload([
    { name: "profile_photo", folder: "patient", maxFileSizeMB: 2, maxCount: 1 },
  ]);
  upload(req, res, async function (err) {
    if (err instanceof multer.MulterError) {
      return res
        .status(400)
        .json({ success: false, message: "Multer error: " + err.message });
    } else if (err) {
      return res
        .status(400)
        .json({ message: "File upload error: " + err.message });
    }

    const connection = await db.getConnection();

    const {
      full_name,
      dob,
      gender,
      phone_country_code = "+91",
      alternate_phone_number,
      alternate_phone_number_country_code,
      blood_group,
      relation,
      occupation,
      origin_country,
      country,
      state,
      address,
      permenant_address,
      is_nri = 0,
      referral_source,
    } = req.body;
    let { phone_number, email } = req.body;
    if (!full_name || !relation) {
      if (req.file) {
        const uploadedPath = path.join(
          __dirname,
          "..",
          "uploads",
          "patient",
          req.file.filename
        );
        fs.unlink(uploadedPath, () => { });
      }
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields." });
    }

    const file = req.file;
    let profilePath = file ? `/uploads/patient/${file.filename}` : null;

    try {
      await connection.beginTransaction();

      const [getUser] = await connection.query(
        `SELECT phone_number, email, phone_country_code, relation FROM users WHERE id = ?`,
        [parentId]
      );

      if (getUser.length === 0) {
        if (file)
          fs.unlink(
            path.join(__dirname, "..", "uploads", "patient", file.filename),
            () => { }
          );
        if (connection) await connection.rollback();
        return res
          .status(200)
          .json({ success: false, message: "User not found." });
      }


      if (getUser[0].relation !== "self") {
        if (file)
          fs.unlink(
            path.join(__dirname, "..", "uploads", "patient", file.filename),
            () => { }
          );
        if (connection) await connection.rollback();
        return res.status(403).json({
          message:
            "Access denied. You are not authorized to add related users.",
        });
      }
      if (phone_number === null || phone_number === undefined) {
        phone_number = getUser[0].phone_number;
      }
      if (email === null || email === undefined) {
        email = getUser[0].email;
      }

      const [userInsert] = await connection.query(
        `INSERT INTO users 
          (role_id, full_name, phone_number, phone_country_code, email, gender, blood_group,dob, 
           alternate_phone_number, alternate_phone_number_country_code, relation, 
           occupation, origin_country, country, state, address, permenant_address,profile,is_nri, status, ?)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          7,
          full_name,
          phone_number || null,
          phone_country_code,
          email,
          gender || null,
          blood_group || null,
          dob || null,
          alternate_phone_number || null,
          alternate_phone_number_country_code || null,
          "others",
          occupation || null,
          origin_country || null,
          country || null,
          state || null,
          address || null,
          permenant_address || null,
          profilePath,
          is_nri,
          referral_source,
        ]
      );

      const childId = userInsert.insertId;

      await connection.query(
        `INSERT INTO relations (parent_id, child_id, relation, status) VALUES (?, ?, ?, 0)`,
        [parentId, childId, relation]
      );

      // const auth_token = await generateAndStoreAuthToken( childId, 7);

      await connection.commit();

      res.status(201).json({
        success: true,
        message: "Related user added successfully.",
        parent_id: parentId,
        child_id: childId,
        relation,
      });
    } catch (error) {
      if (file)
        fs.unlink(
          path.join(__dirname, "..", "uploads", "patient", file.filename),
          () => { }
        );
      if (connection) await connection.rollback();
      console.error("Error adding related user:", error);
      // res.status(500).json({ message: "Internal server error." });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  });
};

const addRelatedUser = [
  ...singleImageUpload("atidi-files/patients/profile", "profile_photo", 10, {
    required: false,
  }),

  async (req, res, next) => {
    const currentUser = req.user; // Auth middleware sets req.user
    if (!currentUser || ![7].includes(currentUser.role_id)) {
      return res
        .status(403)
        .json({ success: false, message: "Access denied." });
    }

    const parentId = currentUser.id;
    let connection;

    const {
      full_name,
      dob,
      gender,
      phone_country_code = "+91",
      alternate_phone_number,
      alternate_phone_number_country_code,
      blood_group,
      relation,
      occupation,
      origin_country,
      country,
      state,
      address,
      permenant_address,
      is_nri = 0,
      referral_source,
    } = req.body;
    let { phone_number, email } = req.body;


    if (!full_name || !relation) {
      if (req.fileData?.file_name)
        await deleteFileFromS3(req.fileData.file_name);
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields." });
    }



    const uploadedKey = req.fileData?.file_path || null;
    const profilePath = req.fileData ? req.fileData.file_name : null;
    // return res.status(404).json({ success: false, message: 'User not found.' });
    try {
      connection = await db.getConnection();
      if (!connection)
        throw new Error("Failed to get DB connection addrelateduser");
      await connection.beginTransaction();

      const [getUser] = await connection.query(
        `SELECT phone_number, email, phone_country_code, relation FROM users WHERE id = ?`,
        [parentId]
      );

      if (!getUser.length) {
        if (uploadedKey) await deleteFileFromS3(profilePath);
        if (connection) await connection.rollback();
        return res
          .status(404)
          .json({ success: false, message: "User not found." });
      }

      if (getUser[0].relation === "others") {
        if (uploadedKey) await deleteFileFromS3(profilePath);
        if (connection) await connection.rollback();
        return res.status(403).json({
          success: false,
          message:
            "Access denied. You are not authorized to add related users.",
        });
      }

      if (!phone_number) phone_number = getUser[0].phone_number;
      if (!email) email = getUser[0].email;

      const [userInsert] = await connection.query(
        `INSERT INTO users 
          (role_id, full_name, phone_number, phone_country_code, email, gender, blood_group, dob, 
           alternate_phone_number, alternate_phone_number_country_code, relation, 
           occupation, origin_country, country, state, address, permenant_address, is_nri, status, referral_source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
        [
          7,
          full_name,
          phone_number || null,
          phone_country_code,
          email,
          gender || null,
          blood_group || null,
          dob || null,
          alternate_phone_number || null,
          alternate_phone_number_country_code || null,
          "others",
          occupation || null,
          origin_country || null,
          country || null,
          state || null,
          address || null,
          permenant_address || null,
          is_nri,
          referral_source,
        ]
      );

      const childId = userInsert.insertId;
      let newKey;
      if (profilePath) {
        newKey = `atidi-files/patients/${childId}/profile/${path.basename(
          profilePath
        )}`;
      }
      if (profilePath) {
        let newUrl = await moveFileOnS3(profilePath, newKey);
        newUrl = "/" + newUrl.split(".com/")[1];
        await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
          newUrl,
          childId,
        ]);
      }
      await connection.query(
        `INSERT INTO relations (parent_id, child_id, relation, status) VALUES (?, ?, ?, 0)`,
        [parentId, childId, relation]
      );

      await connection.commit();

      res.status(201).json({
        success: true,
        message: "Related user added successfully.",
        parent_id: parentId,
        child_id: childId,
        relation,
        profile: newKey,
      });
    } catch (error) {
      if (uploadedKey) await deleteFileFromS3(profilePath); // rollback file
      if (connection) await connection.rollback();
      console.error("Error adding related user:", error);
      //  res
      //   .status(500)
      //   .json({ success: false, message: "Internal server error." });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  },
];

const activateRelatedUser = async (req, res, next) => {
  const { child_id } = req.body;
  let connection;

  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection activaterelateduser");
    await connection.beginTransaction();


    const [userResult] = await connection.query(
      `SELECT email, phone_number FROM users WHERE id = ?`,
      [child_id]
    );

    if (userResult.length === 0) {
      if (connection) await connection.rollback();
      return res
        .status(200)
        .json({ success: false, message: "User not found." });
    }

    const { email, phone_number } = userResult[0];

    const auth_token = await generateAndStoreAuthToken(child_id, 7);

    await connection.commit();

    res.status(200).json({
      message: "Related user activated successfully.",
      child_id,
      auth_token,
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error activating related user:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
const getPatientById = async (req, res, next) => {
  const { user_id, appointment_id } = req.body;
  let branch_id = req.user?.branch_id || req.body.branch_id || req.body.clinic_id;

  try {
    const user = await getUsersByIds([user_id]);
    let medicalHistory = [];
    if (appointment_id) {
      [medicalHistory] = await db.query(
        `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM appointment_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.appointment_id = ?
            ORDER BY mho.name ASC;
            `,
        [appointment_id]
      );
    } else {
      [medicalHistory] = await db.query(
        `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM user_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.user_id = ? AND umh.delete_status=0
            ORDER BY mho.name ASC
            `,
        [user_id]
      );
    }
    // let query = `SELECT SUM(amount) AS total_amount FROM user_treatments  WHERE type=1 AND delete_status=0  `;
    // let params = [];
    // if (branch_id) {
    //   query += ` AND branch_id = ? `;
    //   params.push(branch_id);
    // }
    // if (appointment_id) {
    //   query += ` AND appointment_id = ? `;
    //   params.push(appointment_id);
    // }
    // if (user_id) {
    //   query += ` AND user_id = ? `;
    //   params.push(user_id);
    // }
    /* =========================================================================
     * PATIENT FINANCIAL BALANCE CALCULATION
     * Computes gross total cost, discount amount, paid amount, and net due balance
     * across all bills for this patient.
     * ========================================================================= */
    let balancequery = `SELECT 
                          SUM(COALESCE(total_amount, amount, 0)) AS total_amount,
                          SUM(
                            CASE 
                              WHEN discount_type='percentage' AND discount > 0 THEN (COALESCE(total_amount, amount, 0) * discount) / 100
                              WHEN discount > 0 THEN discount
                              ELSE 0
                            END
                          ) AS discount_amount,
                          SUM(COALESCE(paid_amount, 0)) AS paid_amount,
                          SUM(COALESCE(amount, total_amount, 0) - COALESCE(paid_amount, 0)) AS due_amount
                        FROM bills 
                        WHERE user_id=? AND status != 'discontinued'`;
    const [[balanceamount]] = await db.query(balancequery, [user_id]);

    let clinicBranchId = branch_id;
    try {
      if (!clinicBranchId && appointment_id) {
        const [[aptRow]] = await db.query(`SELECT branch_id FROM appointments WHERE id=?`, [appointment_id]);
        if (aptRow && aptRow.branch_id) clinicBranchId = aptRow.branch_id;
      }
      if (!clinicBranchId && req.user && req.user.id) {
        const [[userBranch]] = await db.query(`SELECT branch_id FROM clinic_admins WHERE user_id=?`, [req.user.id]);
        if (userBranch && userBranch.branch_id) clinicBranchId = userBranch.branch_id;
      }
      if (!clinicBranchId && user_id) {
        const [[latestApt]] = await db.query(`SELECT branch_id FROM appointments WHERE user_id=? AND branch_id IS NOT NULL ORDER BY id DESC LIMIT 1`, [user_id]);
        if (latestApt && latestApt.branch_id) clinicBranchId = latestApt.branch_id;
      }
      if (!clinicBranchId && user_id) {
        const [[pda]] = await db.query(`SELECT branch_id FROM patient_data_access WHERE user_id=? AND branch_id IS NOT NULL ORDER BY id DESC LIMIT 1`, [user_id]);
        if (pda && pda.branch_id) clinicBranchId = pda.branch_id;
      }
      if (!clinicBranchId && user_id) {
        const [[bRow]] = await db.query(`SELECT clinic_id FROM bills WHERE user_id=? AND clinic_id IS NOT NULL ORDER BY id DESC LIMIT 1`, [user_id]);
        if (bRow && bRow.clinic_id) clinicBranchId = bRow.clinic_id;
      }
    } catch (lookupErr) {
      console.warn("Could not determine fallback clinicBranchId:", lookupErr.message);
    }

    let medication_billing_status = 0;
    let treatment_billing_status = 1;
    let currency = 'INR';
    if (clinicBranchId) {
      const [[clinicData]] = await db.query(
        `SELECT medication_billing_status, treatment_billing_status, currency FROM clinics WHERE id=?`,
        [clinicBranchId]
      );
      if (clinicData) {
        medication_billing_status = Number(clinicData.medication_billing_status || 0);
        treatment_billing_status = clinicData.treatment_billing_status !== undefined && clinicData.treatment_billing_status !== null ? Number(clinicData.treatment_billing_status) : 1;
        currency = clinicData.currency || 'INR';
      }
    }

    let appointment_custom_id = null;
    let appointment_status = null;
    let checked_in_status = null;
    let appointment_doctor_id = null;
    let appointment_doctor_name = null;
    let resolved_appointment_id = appointment_id ? Number(appointment_id) : null;

    let patientAppointments = [];
    try {
      let aptQuery = `SELECT a.id, a.appointment_id, a.status, a.checked_in_status, a.doctor_id, a.branch_id,
                             a.appointment_date, a.appointment_time_slot, a.appointment_type,
                             COALESCE(du.full_name, direct_u.full_name, 'unassigned') AS doctor_name,
                             p.full_name AS patient_name, p.phone_number
                      FROM appointments a 
                      LEFT JOIN doctors ad ON a.doctor_id = ad.id
                      LEFT JOIN users du ON ad.user_id = du.id
                      LEFT JOIN users direct_u ON a.doctor_id = direct_u.id
                      LEFT JOIN users p ON a.user_id = p.id
                      WHERE a.user_id = ? AND a.delete_status = 0
                      ORDER BY a.id DESC`;
      const [allApts] = await db.query(aptQuery, [user_id]);

      // Fetch all bills for this patient to calculate appointment-level and patient-level balance
      let patientBills = [];
      try {
        const [billsRows] = await db.query(
          `SELECT id, bill_id, appointment_id, linked_appointment_ids, amount, total_amount, paid_amount, due_amount, status
           FROM bills 
           WHERE user_id = ? AND status != 'discontinued'`,
          [user_id]
        );
        patientBills = billsRows || [];
      } catch (bErr) {
        console.warn("Could not fetch patient bills for appointment balance calculation:", bErr.message);
      }

      const totalPatientDue = patientBills
        .filter((b) => b.status !== "paid")
        .reduce((sum, b) => {
          const due = Number(b.due_amount !== null && b.due_amount !== undefined ? b.due_amount : (b.total_amount || b.amount || 0) - (b.paid_amount || 0));
          return sum + Math.max(0, due);
        }, 0);

      patientAppointments = (allApts || []).map((apt) => {
        const aptIdStr = String(apt.id);
        const aptCustomId = apt.appointment_id ? String(apt.appointment_id).trim() : null;

        const matchingBills = patientBills.filter((b) => {
          const bAptId = b.appointment_id ? String(b.appointment_id).trim() : null;
          if (bAptId && (bAptId === aptIdStr || (aptCustomId && bAptId === aptCustomId))) return true;
          if (b.linked_appointment_ids) {
            const linked = String(b.linked_appointment_ids).split(",").map((s) => s.trim());
            if (linked.includes(aptIdStr) || (aptCustomId && linked.includes(aptCustomId))) return true;
          }
          return false;
        });

        let aptBalance = 0;
        if (matchingBills.length > 0) {
          aptBalance = matchingBills
            .filter((b) => b.status !== "paid")
            .reduce((sum, b) => {
              const due = Number(b.due_amount !== null && b.due_amount !== undefined ? b.due_amount : (b.total_amount || b.amount || 0) - (b.paid_amount || 0));
              return sum + Math.max(0, due);
            }, 0);
        } else {
          // If no specific bills are tagged to this individual appointment ID,
          // display the patient's overall pending balance (matching standard Appointments module table)
          aptBalance = totalPatientDue;
        }

        return {
          ...apt,
          balance_amount: aptBalance,
        };
      });
    } catch (e) {
      console.warn("Could not fetch patient appointments in getPatientById:", e.message);
    }

    if (appointment_id) {
      const matchedApt = patientAppointments.find(
        (a) => Number(a.id) === Number(appointment_id) || String(a.appointment_id) === String(appointment_id)
      );
      if (matchedApt) {
        resolved_appointment_id = matchedApt.id;
        appointment_custom_id = matchedApt.appointment_id;
        appointment_status = matchedApt.status;
        checked_in_status = matchedApt.checked_in_status;
        appointment_doctor_id = matchedApt.doctor_id;
        appointment_doctor_name = matchedApt.doctor_name;
      } else {
        const [[aptRow]] = await db.query(
          `SELECT a.id, a.appointment_id, a.status, a.checked_in_status, a.doctor_id,
                  COALESCE(du.full_name, direct_u.full_name, 'unassigned') AS doctor_name 
           FROM appointments a 
           LEFT JOIN doctors ad ON a.doctor_id = ad.id
           LEFT JOIN users du ON ad.user_id = du.id
           LEFT JOIN users direct_u ON a.doctor_id = direct_u.id
           WHERE a.id=? OR a.appointment_id=?`,
          [appointment_id, appointment_id]
        );
        if (aptRow) {
          resolved_appointment_id = aptRow.id;
          appointment_custom_id = aptRow.appointment_id;
          appointment_status = aptRow.status;
          checked_in_status = aptRow.checked_in_status;
          appointment_doctor_id = aptRow.doctor_id;
          appointment_doctor_name = aptRow.doctor_name;
        }
      }
    } else if (patientAppointments.length > 0) {
      const latestApt = patientAppointments[0];
      resolved_appointment_id = latestApt.id;
      appointment_custom_id = latestApt.appointment_id;
      appointment_status = latestApt.status;
      checked_in_status = latestApt.checked_in_status;
      appointment_doctor_id = latestApt.doctor_id;
      appointment_doctor_name = latestApt.doctor_name;
    }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      user,
      medical_history: medicalHistory,
      total_amount: balanceamount ? Number(balanceamount.total_amount || 0) : 0,
      discount: balanceamount ? Number(balanceamount.discount_amount || 0) : 0,
      paid: balanceamount ? Number(balanceamount.paid_amount || 0) : 0,
      balance_amount: balanceamount ? Math.max(0, Number(balanceamount.due_amount || 0)) : 0,
      medication_billing_status,
      treatment_billing_status,
      currency,
      clinic_id: clinicBranchId ? Number(clinicBranchId) : null,
      branch_id: clinicBranchId ? Number(clinicBranchId) : null,
      apt_id: appointment_custom_id,
      appointment_custom_id,
      appointment_id: resolved_appointment_id,
      appointment_status,
      checked_in_status,
      doctor_id: appointment_doctor_id,
      doctor_name: appointment_doctor_name,
      appointments: patientAppointments,
    });
  } catch (error) {
    console.error("Error fetching patient:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const addOrUpdateDoctor = [
  ...singleImageUpload(
    `/atidi-files/clinics/temp/doctors/profile`,
    "profile_photo",
    10,
    { required: false }
  ),
  async (req, res, next) => {
    const currentUser = req.user;
    if (!currentUser || ![1, 2, 3, 4, 5, 6, 8].includes(currentUser.role_id)) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    const branchId = req.body.clinic_id || currentUser.branch_id;

    if (req.fileData) {
      const oldKey = req.fileData.file_name;
      const newKey = `atidi-files/clinics/${branchId}/doctors/profile/${path.basename(
        oldKey
      )}`;
      let newUrl = await moveFileOnS3(oldKey, newKey);

      req.fileData.old_key = oldKey;
      req.fileData.new_key = newKey;
      req.fileData.file_path = newUrl;
      req.fileData.file_name = newKey;
    }

    let connection;
    let doctor_id;
    const {
      full_name,
      phone_number,
      phone_country_code,
      email,
      password = "Test@123",
      reg_no,
      designation,
      bio,
      dob,
      gender,
    } = req.body;
    const profilePath = req.fileData ? req.fileData.file_name : null;

    if (currentUser.role_id === 4) doctor_id = currentUser.id;
    else {
      doctor_id = req.body.doctor_id;
    }
    try {
      connection = await db.getConnection();
      if (!connection)
        throw new Error("Failed to get DB connection patientloginwithotp");
      await connection.beginTransaction();

      if (doctor_id) {
        const [[existingDoctor]] = await connection.query(
          "SELECT profile FROM users WHERE id = ? AND (role_id = 4 OR (role_id = 2 AND is_a_doctor = 1))",
          [doctor_id]
        );

        if (!existingDoctor) {
          if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
          if (connection) await connection.rollback();
          return res
            .status(200)
            .json({ success: false, message: "Doctor not found" });
        }

        if (req.fileData && existingDoctor.profile) {
          const oldKey = existingDoctor.profile.replace(
            /^https?:\/\/[^/]+\//,
            ""
          );
          await deleteFileFromS3(oldKey);
        }

        const updates = [];
        const params = [];
        let formattedFullName = '';
        if (full_name) {
          formattedFullName = full_name
            .trim()
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase());

          updates.push("full_name = ?");
          params.push(formattedFullName);
        }
        if (phone_number) {
          updates.push("phone_number = ?");
          params.push(phone_number);
        }
        if (phone_country_code) {
          updates.push("phone_country_code = ?");
          params.push(phone_country_code);
        }
        if (email) {
          updates.push("email = ?");
          params.push(email);
        }
        if (profilePath) {
          updates.push("profile = ?");
          params.push("/" + profilePath);
        }
        if (password) {
          const hashedPassword = await bcrypt.hash(password, 10);
          updates.push("password = ?");
          params.push(hashedPassword);
        }
        if (dob) {
          updates.push("dob = ?");
          params.push(dob);
        }
        if (gender) {
          updates.push("gender = ?");
          params.push(gender);
        }
        if (updates.length > 0) {
          await connection.query(
            `UPDATE users SET ${updates.join(", ")} WHERE id = ?`,
            [...params, doctor_id]
          );
        }

        const updatedoctor = [];
        const docotorparams = [];
        if (designation) {
          updatedoctor.push("designation = ?");
          docotorparams.push(designation);
        }
        if (reg_no) {
          updatedoctor.push("reg_no = ?");
          docotorparams.push(reg_no);
        }
        if (bio) {
          updatedoctor.push("bio = ?");
          docotorparams.push(bio);
        }

        if (updatedoctor.length > 0) {
          const [docRow] = await connection.query("SELECT id FROM doctors WHERE user_id = ?", [doctor_id]);
          if (docRow.length > 0) {
            await connection.query(
              `UPDATE doctors SET ${updatedoctor.join(", ")} WHERE user_id = ?`,
              [...docotorparams, doctor_id]
            );
          } else {
            await connection.query(
              `INSERT INTO doctors (user_id, clinic_id, branch_id, designation, reg_no, bio) VALUES (?, ?, ?, ?, ?, ?)`,
              [doctor_id, currentUser.branch_id, currentUser.branch_id, designation || null, reg_no || null, bio || null]
            );
          }
        }

        await connection.commit();
        return res
          .status(200)
          .json({ success: true, message: "Doctor updated successfully" });
      } else {
        if (
          !full_name ||
          !phone_number ||
          !email ||
          !designation
        ) {
          if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
          if (connection) await connection.rollback();
          return res
            .status(400)
            .json({ success: false, message: "Missing required fields." });
        }
        const formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());

        const derivedBranchId = req.body.clinic_id || currentUser.branch_id;
        if (!derivedBranchId) {
          if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
          if (connection) await connection.rollback();
          return res
            .status(400)
            .json({ success: false, message: "Branch_id is required" });
        }

        const [derivedClinic_Id] = await connection.query(
          `SELECT clinic_id FROM clinics WHERE id = ?`,
          [derivedBranchId]
        );
        const [clinc_id] = await connection.query(
          `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
          [derivedClinic_Id[0].clinic_id, derivedClinic_Id[0].clinic_id]
        );
        const derivedClinicId = clinc_id[0].id;

        const allow_existing = req.body.allow_existing === true || req.body.allow_existing === "true";

        const [existing] = await connection.query(
          `SELECT u.id, u.email, u.phone_number, d.branch_id FROM users u
           LEFT JOIN doctors d ON d.user_id = u.id
           WHERE (u.relation != "others" OR u.relation IS NULL) 
           AND (u.email = ? OR u.phone_number = ?)`,
          [email, phone_number]
        );
        if (existing.length > 0) {
          const inSameBranch = existing.some(e => e.branch_id == derivedBranchId);
          if (inSameBranch) {
            if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
            if (connection) await connection.rollback();
            return res
              .status(200)
              .json({ success: false, message: "Doctor with this email or phone is already registered in this clinic" });
          }

          if (!allow_existing) {
            if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
            if (connection) await connection.rollback();
            return res
              .status(200)
              .json({ success: false, message: "Phone number or email already exists" });
          }
        }

        let doctorId;
        while (true) {
          doctorId = Math.floor(1000000 + Math.random() * 9000000);
          const [check] = await connection.query(
            `SELECT 1 FROM doctors WHERE doctor_id = ?`,
            [doctorId]
          );
          if (check.length === 0) break;
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const [userInsert] = await connection.query(
          `INSERT INTO users (role_id, full_name, phone_number, phone_country_code, email, password, profile,dob,gender, status)
           VALUES (?, ?, ?, ?, ?, ?, ?,?,?, ?)`,
          [
            4,
            formattedFullName,
            phone_number,
            phone_country_code,
            email,
            hashedPassword,
            profilePath ? "/" + profilePath : null,
            dob,
            gender,
            0,
          ]
        );

        const [addeddoctor] = await connection.query(
          `INSERT INTO doctors (user_id, doctor_id, clinic_id, branch_id, reg_no, designation, bio)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            userInsert.insertId,
            doctorId,
            derivedClinicId,
            derivedBranchId,
            reg_no || null,
            designation,
            bio,
          ]
        );

        await connection.query(
          `INSERT INTO doctor_slot_durations(clinic_id, branch_id, doctor_id, duration_time)
           VALUES (?,?,?,15)`,
          [derivedClinicId, derivedBranchId, addeddoctor.insertId]
        );

        const [[clinic]] = await connection.query(
          `SELECT clinic_name,branch_name FROM clinics WHERE id=?`,
          [derivedBranchId]
        );
        let clinicname =
          derivedClinicId == derivedBranchId
            ? clinic.clinic_name
            : clinic.branch_name;
        await connection.commit();
        res.status(201).json({
          success: true,
          message: "Doctor added successfully.",
          user_id: userInsert.insertId,
          doctor_id: addeddoctor.insertId,
        });
        (async () => {
          try {
            /**const response = await sendEmail({
                    to: email, // recipient email
                    subject: "New Clinic User , – Login Details",
                    htmlContent: `
              <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
                <p>Hello <strong>${formattedFullName}</strong>,</p>
          
                <p>Your user account has been successfully created for <strong>${clinicname}</strong> under <strong>${process.env.BREVO_ATIDI_NAME}</strong>. You can now log in and start using our platform.</p>
          
                <h3>User Details:</h3>
                <ul>
                  <li><strong>Name:</strong> ${formattedFullName}</li>
                  <li><strong>Role:</strong> Doctor</li>
                  <li><strong>Clinic:</strong> ${clinic.clinic_name}</li>
                  <li><strong>Contact Number:</strong> ${phone_number}</li>
                </ul>
          
                <h3>Login Credentials:</h3>
                <ul>
                      <li><strong>Portal URL:</strong> <a href="${process.env.BREVO_ATIDI_LINK}" target="_blank">${process.env.BREVO_ATIDI_LINK_TEXT}</a></li>
                  <li><strong>Username:</strong> ${email}</li>
                  <li><strong>Temporary Password:</strong> ${password}</li>
                </ul>
          
                <p>🔹 For security purposes, please change your password immediately after your first login.<br>
                🔹 Your account gives you access to features and permissions assigned by your clinic administrator.</p>
          
                <p><strong>If you face any issues logging in, our support team is here to help:</strong><br>
                  <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
                <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
          
          
                <p>Welcome to the team,<br></p>
          
                <p>Regards,</p>
                <p>Team,</p>
                <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
              </div>
            `,
                  });*/
            const response = { "messageId": 1, success: true, error: "error" };
            if (response.success) {
              console.log(
                "  Email sent successfully. Message ID:",
                response.messageId
              );
            } else {
              console.error("  Failed to send email:", response.error);
            }
            const [getusers] = await db.query(
              `SELECT u.id,u.email,u.full_name,c.created_at,
                  cu.full_name AS cu_full_name,mc.id AS clinic_id
                                   FROM clinics c
                                  JOIN clinics mc ON c.clinic_id = mc.branch_id
                                  LEFT JOIN clinic_admins ca ON mc.id=ca.branch_id
                                  LEFT JOIN users  u ON  u.id=ca.user_id
                                   AND u.status=0 AND u.delete_status=0
                                   LEFT JOIN users cu ON c.created_by= cu.id
                                    WHERE c.id=?`,
              [derivedBranchId]
            );
            if (getusers.length > 0) {
              for (const user of getusers) {
                await sendNotification(
                  user.id,
                  `New Doctor Registered`,
                  "New Doctor is Registered in your Clinic",
                  userInsert.insertId,
                  "doctor",
                  user.clinic_id
                );
              }
            }
            // if(currentUser.role_id===1 || currentUser.role_id===6){   
            //   const permissions= [
            //     { "module_name": "all_doctors_appointments", "can_view": 0 },
            //     { "module_name": "view_my_appointments", "can_view": 0 },
            //     { "module_name": "appointments_edit", "can_edit": 1 },
            //     { "module_name": "appointments_add", "can_add": 1 },
            //     { "module_name": "patients", "can_view": 1 },
            //     { "module_name": "payments", "can_view": 1 },
            //     { "module_name": "appointment_analytics", "can_view": 1 },
            //     { "module_name": "treatment_analytics", "can_view": 1 },
            //     { "module_name": "payment_analytics", "can_view": 1 },
            //     { "module_name": "clinic_details", "can_view": 1 },
            //     { "module_name": "clinic_staff", "can_view": 1 },
            //     { "module_name": "time_slots", "can_view": 1, "can_add": 1, "can_edit": 1 },
            //     { "module_name": "chief_complaints", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
            //     { "module_name": "diagnosis_types", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
            //     { "module_name": "medication", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
            //     { "module_name": "treatments", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
            //     { "module_name": "billing", "can_view": 1 },
            //     { "module_name": "id_generator", "can_view": 1, "can_edit": 1 }
            //   ];
            //   const result = await addPermissions(userInsert.insertId, null,permissions);
            //   console.log(result);
            // }
          } catch (err) {
            console.error("  Background task failed:", err);
          }
        })();
      }
    } catch (error) {
      console.error("Error saving doctor:", error);
      if (req.fileData) await deleteFileFromS3(req.fileData.new_key);
      if (profilePath) await deleteFileFromS3(profilePath);
      if (connection) await connection.rollback();
      // return res.status(500).json({ message: "Internal server error" });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  },
];

const getDoctors = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const {
      name,
      email,
      phone_number,
      clinic_name,
      branch_id: bodyBranchId,
    } = req.body || {};

    if (!currentUser || ![1, 2, 3, 4, 5, 6, 8].includes(currentUser.role_id)) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }
    let getrolepermisssion = {};
    if (currentUser.role_id === 4) {
      [[getrolepermisssion]] = await db.query(
        `SELECT * FROM role_module_permissions WHERE user_id=? AND module_name='view_my_appointments'`,
        [currentUser.id]
      );
    }
    let branchIds = [];
    if (currentUser.role_id === 2 || currentUser.role_id === 3 || currentUser.role_id === 4 || currentUser.role_id === 5) {
      branchIds = currentUser.branch_id;
    }
    if (currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) {
      branchIds = req.body?.branch_id || req.body?.clinic_id || currentUser.branch_id;
    }
    branchIds = branchIds ? [branchIds] : [];
    // if (branchIds.length===0) {
    //   return res
    //     .status(200)
    //     .json({ success: true, message: "No branches found" });
    // }

    // Build dynamic filters
    let filterClause = "";
    const filterParams = [];
    if (branchIds.length > 0) {
      filterClause += ` AND d.branch_id IN (?)`;
      filterParams.push(branchIds);
    }
    if (name?.trim()) {
      filterClause += ` AND u.full_name LIKE ?`;
      filterParams.push(`%${name.trim()}%`);
    }
    if (email?.trim()) {
      filterClause += ` AND u.email LIKE ?`;
      filterParams.push(`%${email.trim()}%`);
    }
    if (phone_number?.trim()) {
      filterClause += ` AND u.phone_number LIKE ?`;
      filterParams.push(`%${phone_number.trim()}%`);
    }

    const includeClinicName = clinic_name?.trim() ? true : false;

    if (includeClinicName) {
      filterClause += ` AND c.clinic_name LIKE ?`;
      filterParams.push(`%${clinic_name.trim()}%`);
    }
    if (getrolepermisssion) {
      if (getrolepermisssion.can_view === 1) {
        filterClause += ` AND u.id =?`;
        filterParams.push(currentUser.id);
      }
    }
    const [doctors] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.branch_id,
        d.designation,
        d.branch_id,
        u.id AS user_id,
        u.full_name,
        u.email,
        u.phone_number,
        u.status
        ${includeClinicName ? ", c.clinic_name" : ""}
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      ${includeClinicName ? "JOIN clinics c ON d.branch_id = c.id" : ""}
      WHERE   u.delete_status = 0 AND u.status=0
      ${filterClause}
      ORDER BY u.full_name ASC
      `,
      [...filterParams]
    );
    const result = await Promise.all(
      doctors.map(async (doc) => {
        const [existing] = await db.query(
          `SELECT id FROM schedule_slots WHERE doctor_id = ?`,
          [doc.doctor_id]
        );
        const [clinicslots] = await db.query(`SELECT week_name,start_time,end_time FROM clinic_schedule_slots WHERE clinic_id=?`, [doc.branch_id])
        const doctor = {
          doctor_id: doc.doctor_id,
          user_id: doc.user_id,
          full_name: doc.full_name,
          email: doc.email,
          phone_number: doc.phone_number,
          designation: doc.designation,
          status: doc.status,
          clinicslots,
        };

        if (includeClinicName) {
          doctor.clinic_name = doc.clinic_name || "";
        }
        if (existing.length > 0) {
          doctor.slots = "yes";
        }
        return doctor;
      })
    );

    let doctors_visible_statu = null;
    if (branchIds.length > 0) {
      const [[doctors_visible_status]] = await db.query(`SELECT id,doctors_apt_show FROM clinics WHERE id=?`, [branchIds[0]]);
      doctors_visible_statu = doctors_visible_status.doctors_apt_show

    }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      doctors_visible_status: doctors_visible_statu,
      getrolepermisssion,
      doctors: result,
    });
  } catch (error) {
    console.error("Error in getDoctors:", error);
    //return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const getDoctorById = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || ![1, 2, 3, 4, 5].includes(currentUser.role_id)) {
    return res.status(403).json({ success: false, message: "Access denied" });
  }
  let doctor_id = "";
  if (currentUser.role === 4) {
    //doctor_id = currentUser.id;
    const [[getdoctor_id]] = await db.query(
      `SELECT id FROM doctors WHERE user_id =?`,
      [currentUser.id]
    );
    doctor_id = getdoctor_id.id;
  } else {
    doctor_id = req.body.doctor_id;
  }
  if (!doctor_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing doctor_id" });
  }
  try {
    let doctor = await getDoctor({ doctor_id: doctor_id });
    if (doctor) {
      const [clinicslots] = await db.query(`SELECT week_name,start_time,end_time FROM clinic_schedule_slots WHERE clinic_id=?`, [doctor[0].branch_id])
      doctor[0].clinicslots = clinicslots;
    }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      doctor: doctor,
    });
  } catch (error) {
    console.error("Error fetching doctor:", error);
    //return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getReceptionistById = async (req, res, next) => {
  const { receptionist_id } = req.body;
  if (!receptionist_id) {
    return res.status(400).json({ message: "receptionist_id is required" });
  }
  try {
    const [getbranch_id] = await db.query(
      `SELECT branch_id ,clinic_id FROM receptionists WHERE user_id = ? `,
      [receptionist_id]
    );
    const user = await getUsersByIds([receptionist_id]);
    const branch = await getClinics({ id: getbranch_id[0].branch_id });
    if (user.length === 0) {
      return res
        .status(200)
        .json({ success: true, message: "No receptionist found" });
    }
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      user,
      branch: branch,
    });
  } catch (error) {
    console.error("Error fetching receptionist:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const getPatientsByAppointment = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || ![2, 3, 5].includes(currentUser.role_id)) {
    return res.status(403).json({ success: false, message: "Access denied" });
  }

  const { branch_id } = currentUser.branch_id;

  if (!clinic_id && !branch_id) {
    return res
      .status(400)
      .json({ message: "At least clinic_id or branch_id must be provided." });
  }

  try {
    let query = `
      SELECT DISTINCT users.id, users.full_name, users.phone_number, users.email
      FROM appointments
      JOIN users ON appointments.user_id = users.id
      WHERE users.role_id = 7 AND (appointments.status = 0 OR appointments.status = 2)
    `;

    const params = [];

    if (clinic_id && branch_id) {
      query += ` AND appointments.clinic_id = ? AND appointments.branch_id = ?`;
      params.push(clinic_id, branch_id);
    } else if (clinic_id) {
      query += ` AND appointments.clinic_id = ?`;
      params.push(clinic_id);
    } else if (branch_id) {
      query += ` AND appointments.branch_id = ?`;
      params.push(branch_id);
    }

    const [patients] = await db.query(query, params);

    return res.status(200).json({
      success: true,
      message: "Patients retrieved successfully.",
      count: patients.length,
      data: patients,
    });
  } catch (error) {
    console.error("Error fetching patients:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const patientLoginWithOtp = async (req, res, next) => {
  const rawEmail = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawPhone = req.body.phone_no || req.body.phone_number || req.body.phone || req.body.mobile || null;
  const phone_country_code = req.body.phone_country_code || req.body.country_code || "+91";

  if (!rawEmail && !rawPhone) {
    return res
      .status(400)
      .json({ success: false, message: "Email or phone number is required." });
  }

  let cleanPhone = rawPhone ? String(rawPhone).trim() : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  let userQuery = "";
  let params = [];

  if (rawEmail) {
    userQuery = `SELECT * FROM users WHERE email = ? AND role_id = 7 AND (relation != 'others' OR relation IS NULL) AND delete_status = 0 LIMIT 1`;
    params = [rawEmail];
  } else if (cleanPhone) {
    userQuery = `SELECT * FROM users WHERE phone_number IN (?) AND role_id = 7 AND (relation != 'others' OR relation IS NULL) AND delete_status = 0 LIMIT 1`;
    params = [phoneVariants];
  }

  try {
    const [users] = await db.query(userQuery, params);

    if (users.length === 0) {
      return res.status(200).json({
        success: false,
        message: "Patient not found with provided email or phone number.",
      });
    }

    const user = users[0];
    const otp = generateOTP();
    const now = new Date();
    console.log(`\n========================================`);
    console.log(`[LOCAL DEV OTP] Signup OTP for ${cleanPhone || email}: >>> ${otp} <<<`);
    console.log(`========================================\n`);

    if (rawEmail) {
      await db.query(`UPDATE otp SET status = 1 WHERE email = ? AND status = 0`, [rawEmail]);
    }
    if (cleanPhone) {
      await db.query(`UPDATE otp SET status = 1 WHERE phone_number IN (?) AND status = 0`, [phoneVariants]);
    }

    await db.query(
      `INSERT INTO otp (user_id, email, phone_number, otp, created_at) VALUES (?, ?, ?, ?, ?)`,
      [user.id, user.email || rawEmail || null, user.phone_number || cleanPhone || null, otp, now]
    );

    if (rawEmail) {
      sendOtpToUser(rawEmail, otp).catch(e => console.error("Email OTP send error:", e.message));
    } else if (cleanPhone) {
      const targetCountryCode = user.phone_country_code || phone_country_code || "+91";
      sendMsg91Otp(cleanPhone, otp, targetCountryCode).catch(e => console.error("SMS OTP send error:", e.message));
    }

    return res.status(200).json({
      success: true,
      message: `OTP sent ${rawEmail ? "to email" : "to mobile"} successfully.`,
      user_id: user.id,
    });
  } catch (error) {
    console.error("Error in patientLoginWithOtp:", error);
    next(error);
  }
};

const verifyPatientLogin = async (req, res, next) => {
  const { role } = req.body;
  const rawEmail = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile || null;
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;
  const rawType = req.body.type ? String(req.body.type).toLowerCase() : null;

  if (!otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing OTP" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).trim() : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  let connection;
  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection verifyPatientLogin");
    await connection.beginTransaction();

    let checkquery = `SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)`;
    let checkparams = [otp, parseInt(otp, 10) || 0];

    if (rawType === "email" || (rawEmail && !cleanPhone)) {
      if (rawEmail) {
        checkquery += ` AND email = ?`;
        checkparams.push(rawEmail);
      }
    } else if (rawType === "phone_number" || rawType === "phone" || rawType === "mobile" || rawType === "sms" || (cleanPhone && !rawEmail)) {
      if (cleanPhone) {
        checkquery += ` AND phone_number IN (?)`;
        checkparams.push(phoneVariants);
      }
    } else if (rawEmail && cleanPhone) {
      checkquery += ` AND (email = ? OR phone_number IN (?))`;
      checkparams.push(rawEmail, phoneVariants);
    }

    checkquery += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await connection.query(checkquery, checkparams);

    if (otpResult.length === 0) {
      if (connection) await connection.rollback();
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      if (connection) await connection.rollback();
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }

    let targetUserId = otpEntry.user_id;

    if (!targetUserId) {
      const searchPhones = phoneVariants.length ? phoneVariants : (otpEntry.phone_number ? getPhoneVariants(otpEntry.phone_number) : []);
      let [matchedUsers] = await connection.query(
        `SELECT id, role_id FROM users WHERE (email = ? OR phone_number IN (?)) AND role_id = 7 AND delete_status = 0 AND (relation != 'others' OR relation IS NULL) LIMIT 1`,
        [rawEmail || otpEntry.email || null, searchPhones.length ? searchPhones : [null]]
      );
      if (matchedUsers.length > 0) {
        targetUserId = matchedUsers[0].id;
      }
    }

    if (!targetUserId) {
      if (connection) await connection.rollback();
      return res.status(404).json({ success: false, message: "Patient account not found." });
    }

    const auth_token = await generateAndStoreAuthToken(targetUserId, 7);

    await connection.query(`UPDATE otp SET status = 1 WHERE id = ?`, [
      otpEntry.id,
    ]);

    await connection.commit();

    res.status(200).json({
      success: true,
      message: "User authenticated successfully",
      user_id: targetUserId,
      auth_token,
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error verifying Patient Login OTP:", error);
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const selectPatientRelation = async (req, res, next) => {
  const self_user_id = req.user.id;
  const { selected_user_id } = req.body;

  if (!selected_user_id || !self_user_id) {
    return res
      .status(400)
      .json({ message: "Missing selected_user_id or self_user_id." });
  }

  let connection = null;
  try {
    // Check selected user relation
    const [selectedUsers] = await db.query(
      `SELECT relation,email,phone_number FROM users WHERE id = ?`,
      [selected_user_id]
    );

    if (selectedUsers.length === 0) {
      return res
        .status(200)
        .json({ success: true, message: "Selected user not found." });
    }

    const relation = selectedUsers[0].relation;
    const email = selectedUsers[0].email;
    const phone_number = selectedUsers[0].phone_number;

    if (relation === "self") {
      return res.status(200).json({
        success: true,
        message: "Login successful.",
        data: {
          role: "patient",
          role_id: 7,
        },
      });
    } else {
      const auth_token = await generateAndStoreAuthToken(selected_user_id, 7);

      return res.status(200).json({
        success: true,
        message: "Login successful.",
        data: {
          auth_token,
          role: "patient",
          role_id: 7,
        },
      });
    }
  } catch (error) {
    console.error("Error selecting patient relation:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const logoutCurrentDevice = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1]; // assuming 'Bearer token'
  const fcm_token = req.body ? req.body?.fcm_token : null;
  if (!token) {
    return res
      .status(400)
      .json({ success: false, message: "No auth token provided." });
  }

  try {
    const [result] = await db.query(`DELETE FROM auth WHERE auth_token = ?`, [
      token,
    ]);

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: false,
        message: "Auth token not found or already logged out.",
      });
    }
    if (fcm_token) {
      await db.query(`DELETE FROM user_fcm_tokens WHERE fcm_token=?`, [
        fcm_token,
      ]);
    }
    return res.status(200).json({
      success: true,
      message: "Logged out successfully from this device.",
    });
  } catch (error) {
    console.error("Error logging out:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const getStatsSummary = async (req, res, next) => {
  try {
    const currentUser = req.user;

    if (!currentUser || ![1, 2, 3].includes(currentUser.role_id)) {
      return res.status(403).json({ success: false, message: "Access denied" });
    }

    let clinicWhere = "";
    let doctorWhere = "";
    let appointmentWhere = "";
    const clinicParams = [];
    const doctorParams = [];
    const appointmentParams = [];

    // Role-based filtering
    if (currentUser.role === 1) {
      // Superadmin - No filters
      clinicWhere = "1=1";
      doctorWhere = "1=1";
      appointmentWhere = "1=1";
    } else if (currentUser.role === 2) {
      // Clinic admin - Get their clinic_id
      const [[clinic]] = await connection.query(
        `SELECT clinic_id FROM clinics WHERE user_id = ? LIMIT 1`,
        [currentUser.user_id]
      );
      if (!clinic) {
        return res
          .status(200)
          .json({ success: true, message: "Clinic not found" });
      }
      clinicWhere = "clinic_id = ?";
      doctorWhere =
        "d.branch_id IN (SELECT id FROM clinics WHERE clinic_id = ?)";
      appointmentWhere =
        "a.branch_id IN (SELECT id FROM clinics WHERE clinic_id = ?)";
      clinicParams.push(clinic.clinic_id);
      doctorParams.push(clinic.clinic_id);
      appointmentParams.push(clinic.clinic_id);
    } else if (currentUser.role === 3) {
      // Branch admin
      clinicWhere = "id = ?";
      doctorWhere = "d.branch_id = ?";
      appointmentWhere = "a.branch_id = ?";
      clinicParams.push(currentUser.branch_id);
      doctorParams.push(currentUser.branch_id);
      appointmentParams.push(currentUser.branch_id);
    }

    // Query clinics stats
    const [[clinicStats]] = await db.query(
      `
      SELECT 
        COUNT(*) AS total_clinics,
        SUM(status = 0) AS active_clinics,
        SUM(status != 0) AS inactive_clinics
      FROM clinics
      WHERE ${clinicWhere}
      `,
      clinicParams
    );

    // Query doctors stats
    const [[doctorStats]] = await db.query(
      `
      SELECT 
        COUNT(*) AS total_doctors,
        SUM(u.status = 0) AS active_doctors,
        SUM(u.status != 0) AS inactive_doctors
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      WHERE ${doctorWhere} AND u.role_id = 4
      `,
      doctorParams
    );

    // Query appointments stats (only active status = 0)
    const [[appointmentStats]] = await db.query(
      `
      SELECT COUNT(*) AS active_appointments
      FROM appointments a
      WHERE ${appointmentWhere} AND a.status = 0
      `,
      appointmentParams
    );

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: {
        total_clinics: clinicStats.total_clinics,
        active_clinics: clinicStats.active_clinics,
        inactive_clinics: clinicStats.inactive_clinics,
        total_doctors: doctorStats.total_doctors,
        active_doctors: doctorStats.active_doctors,
        inactive_doctors: doctorStats.inactive_doctors,
        active_appointments: appointmentStats.active_appointments,
      },
    });
  } catch (error) {
    console.error("Error fetching stats:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const superadminorAgentLogin = async (req, res, next) => {
  const { role_id, credential, password } = req.body;
  // const hashedPassword = await bcrypt.hash(password, 10);
  // return console.log(hashedPassword);

  if (!credential) {
    return res
      .status(400)
      .json({ message: "Email or phone number is required." });
  }

  if (!password) {
    return res
      .status(400)
      .json({ success: false, message: "Password is required." });
  }


  try {


    let querySelf = `SELECT * FROM users 
  WHERE role_id = ? 
     AND password= ?
    AND (email = ? OR phone_number = ?)`;
    const paramsSelf = [role_id, password, credential, credential];

    const [selfUsers] = await db.query(querySelf, paramsSelf);

    if (selfUsers.length === 0) {
      return res
        .status(401)
        .json({ message: "Account not found or invalid credentials." });
    }

    const userSelf = selfUsers[0];

    //   Create auth token for relation=self user
    const auth_token = await generateAndStoreAuthToken(
      userSelf.id,
      userSelf.role_id
    );

    return res.status(200).json({
      success: true,
      message: "Login successful .",
      auth_token,
      self_user_id: userSelf.id,
    });
  } catch (error) {
    console.error("Error logging in patient:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const Login = async (req, res, next) => {
  const { credential, password } = req.body;
  // const hashedPassword = await bcrypt.hash(password, 10);
  // return console.log(hashedPassword);

  if (!credential) {
    return res
      .status(400)
      .json({ success: false, message: "Email or Phone Number is required." });
  }

  if (!password) {
    return res
      .status(400)
      .json({ success: false, message: "Password is required." });
  }

  try {
    const rawCredential = String(credential).trim();
    const phoneVariants = getPhoneVariants(rawCredential);

    let querySelf = `SELECT * FROM users 
 WHERE  status = 0  AND delete_status = 0 AND (relation != 'others' OR relation IS NULL) 
 AND (email = ?`;
    const paramsSelf = [rawCredential];

    if (phoneVariants.length > 0) {
      querySelf += ` OR phone_number IN (?)`;
      paramsSelf.push(phoneVariants);
    }
    querySelf += `);`;

    const [selfUsers] = await db.query(querySelf, paramsSelf);
    if (selfUsers.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "Account not found or invalid credentials." });
    }

    let userSelf = null;
    for (const u of selfUsers) {
      if (u.password) {
        const isMatch = await bcrypt.compare(password, u.password);
        if (isMatch) {
          userSelf = u;
          break;
        }
      }
    }

    if (!userSelf) {
      return res
        .status(200)
        .json({ success: false, message: "Invalid credentials." });
    }

    if (userSelf.first_time_login_status === 0) {
      await db.query(`UPDATE users SET first_time_login_status=1 WHERE id=? AND first_time_login_status = 0`, [userSelf.id]);
    }

    if (userSelf.role_id === 1) {
      let authToken = await generateAndStoreAuthToken(userSelf.id, 1);

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          relation_status: false,
          auth_token: authToken,
          user_id: userSelf.id,
          role: "SuperAdmin",
          role_id: 1,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    if (userSelf.role_id === 7) {
      const auth_token = await generateAndStoreAuthToken(userSelf.id, 7);


      if (userSelf.relation === "self" || userSelf.relation === null) {

        const [relatedUsers] = await db.query(
          `
      SELECT u.id, u.full_name, u.relation
      FROM relations r
      JOIN users u ON u.id = r.child_id
      WHERE r.parent_id = ? AND u.delete_status = 0
    `,
          [userSelf.id]
        );

        return res.status(200).json({
          success: true,
          message: "Login successful.",
          data: {
            relation_status: relatedUsers.length > 0,
            auth_token,
            role: "patient",
            role_id: 7,
            main_patient_id: userSelf.id,
            login_status: userSelf.first_time_login_status,
            // relations: relatedUsers,
          },
        });
      } else {

        const [parentInfo] = await db.query(
          `
      SELECT r.parent_id, u.full_name
      FROM relations r
      JOIN users u ON u.id = r.parent_id
      WHERE r.child_id = ?
    `,
          [userSelf.id]
        );

        const parent_id =
          parentInfo.length > 0 ? parentInfo[0].parent_id : null;

        return res.status(200).json({
          success: true,
          message: "Login successful.",
          data: {
            relation_status: false,
            auth_token,
            role: "patient",
            role_id: 7,
            main_patient_id: parent_id,
            relation_type: userSelf.relation,
            login_status: userSelf.first_time_login_status,
          },
        });
      }
    }

    if (userSelf.role_id === 3) {
      let branchClinicId = "";
      //   If branch_admin → find their clinic_id and return token
      const [branchClinicRows] = await db.query(
        `SELECT id FROM clinics WHERE user_id = ?`,
        [userSelf.id]
      );

      if (branchClinicRows.length === 0) {
        const [branch_admins] = await db.query(
          `SELECT branch_id FROM clinic_admins WHERE  user_id =? `,
          [userSelf.id]
        );
        if (branch_admins.length === 0) {
          return res
            .status(200)
            .json({ message: "No clinic associated with this branch admin" });
        }
        branchClinicId = branch_admins[0].branch_id;
      }
      if (branchClinicRows.length !== 0) {
        branchClinicId = branchClinicRows[0].id;
      }
      let auth_token = await generateAndStoreAuthToken(
        userSelf.id,
        3,
        branchClinicId
      );

      return res.status(200).json({
        success: true,
        message: "Branch admin logged in successfully",
        data: {
          relation_status: false,
          branch_id: branchClinicId,
          role: "branch_admin",
          auth_token,
          role_id: 3,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    if (userSelf.role_id === 2) {
      let mainClinic = "";
      //    If clinic_admin → fetch main clinic
      const [mainClinicRows] = await db.query(
        `SELECT * FROM clinics WHERE user_id = ? AND status=0`,
        [userSelf.id]
      );

      if (mainClinicRows.length === 0) {
        const [clinic_admins] = await db.query(
          `SELECT ca.clinic_id FROM clinic_admins ca 
             JOIN clinics c ON ca.branch_id=c.id AND c.status=0 WHERE ca.user_id =?`,
          [userSelf.id]
        );
        if (clinic_admins.length === 0) {
          return res.status(200).json({
            success: false,
            message: "Clinic Not Found Or Inactive",
          });
        }
        const [getClincDetails] = await db.query(
          `SELECT * FROM clinics where id=?`,
          [clinic_admins[0].clinic_id]
        );
        mainClinic = getClincDetails[0];
      }
      if (mainClinicRows.length !== 0) {
        mainClinic = mainClinicRows[0];
      }

      //   Fetch branches
      const [branchRows] = await db.query(
        `SELECT * FROM clinics WHERE clinic_id = ? AND id != ?`,
        [mainClinic.clinic_id, mainClinic.id]
      );

      // Check if this clinic admin is also a practicing doctor
      let doctorId = null;
      let doctorName = null;
      if (userSelf.is_a_doctor === 1) {
        const [docRows] = await db.query(
          `SELECT id, branch_id FROM doctors WHERE user_id = ?`,
          [userSelf.id]
        );
        if (docRows.length > 0) {
          doctorId = docRows[0].id;
          doctorName = userSelf.full_name;
        }
      }

      const userAgent = (req.headers['user-agent'] || '').toLowerCase();
      const isBrowser = userAgent.includes('mozilla') || userAgent.includes('chrome') || userAgent.includes('safari') || userAgent.includes('firefox');
      const isDoctorApp = (req.body?.role === 'doctor' || req.headers?.['role'] === 'doctor' || req.headers?.['app-type'] === 'doctor' || !isBrowser) && userSelf.is_a_doctor === 1;

      const effectiveRole = isDoctorApp ? "doctor" : "clinic_admin";
      const effectiveRoleId = isDoctorApp ? 4 : 2;

      //   If no branches → directly generate auth token for main clinic
      if (branchRows.length === 0) {
        let auth_token = await generateAndStoreAuthToken(
          userSelf.id,
          effectiveRoleId,
          mainClinic.id
        );

        return res.status(200).json({
          success: true,
          message: isDoctorApp ? "Login successful" : "Clinic admin logged in successfully (no branches)",
          data: {
            relation_status: false,
            role: effectiveRole,
            auth_token,
            role_id: effectiveRoleId,
            login_status: userSelf.first_time_login_status,
            is_a_doctor: userSelf.is_a_doctor,
            doctor_id: doctorId,
            doctor_name: doctorName,
            user_id: userSelf.id,
          },
        });
      }

      //   If has branches → generate token for main clinic (default) and return clinics list
      let auth_token = await generateAndStoreAuthToken(
        userSelf.id,
        effectiveRoleId,
        mainClinic.id
      );

      return res.status(200).json({
        success: true,
        message: isDoctorApp ? "Login successful" : "Clinic Has Branches please select",
        data: {
          relation_status: isDoctorApp ? false : true,
          auth_token,
          role: effectiveRole,
          role_id: effectiveRoleId,
          login_status: userSelf.first_time_login_status,
          is_a_doctor: userSelf.is_a_doctor,
          doctor_id: doctorId,
          doctor_name: doctorName,
          user_id: userSelf.id,
        },
      });
    }
    if (userSelf.role_id === 4) {
      // Get branch_id
      const [doctor] = await db.query(
        `SELECT d.branch_id,d.id,c.status,c.delete_status FROM doctors d
          JOIN clinics c ON d.branch_id=c.id  WHERE d.user_id = ?`,
        [userSelf.id]
      );
      console.log(userSelf)
      console.log(doctor)
      if (doctor.length === 0) {
        return res.status(200).json({
          success: false,
          message: "Clinic Not Found Or Inactive",
        });
      }
      if (doctor[0].status == 1 || doctor[0].delete_status == 1) {
        return res.status(200).json({
          success: false,
          message: "Clinic Not Found Or Inactive",
        });
      }
      let authToken = await generateAndStoreAuthToken(
        userSelf.id,
        4,
        doctor[0].branch_id
      );

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          auth_token: authToken,
          user_id: userSelf.id,
          role: "doctor",
          relation_status: false,
          role_id: 4,
          doctor_name: userSelf.full_name,
          doctor_id: doctor[0].id,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    if (userSelf.role_id === 5) {
      // Get branch_id
      const [receptionist] = await db.query(
        `SELECT r.branch_id,c.status,c.delete_status FROM receptionists r 
        JOIN clinics c ON r.branch_id=c.id   WHERE r.user_id = ?`,
        [userSelf.id]
      );
      if (receptionist.length === 0) {
        return res.status(200).json({
          success: false,
          message: "Clinic Not Found Or Inactive",
        });
      }
      if (receptionist[0].status == 1 || receptionist[0].delete_status == 1) {
        return res.status(200).json({
          success: false,
          message: "Clinic Not Found Or Inactive",
        });
      }
      let authToken = await generateAndStoreAuthToken(
        userSelf.id,
        5,
        receptionist[0].branch_id
      );

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          auth_token: authToken,
          user_id: userSelf.id,
          role: "receptionist",
          relation_status: false,
          role_id: 5,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    if (userSelf.role_id === 6) {
      // Get branch_id
      let authToken = await generateAndStoreAuthToken(userSelf.id, 6);

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          auth_token: authToken,
          user_id: userSelf.id,
          role: "executive",
          relation_status: false,
          role_id: 6,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    if (userSelf.role_id === 8) {
      // Get branch_id
      let authToken = await generateAndStoreAuthToken(userSelf.id, 6);

      return res.status(200).json({
        success: true,
        message: "Login successful",
        data: {
          auth_token: authToken,
          user_id: userSelf.id,
          role: "customercare",
          relation_status: false,
          role_id: 8,
          login_status: userSelf.first_time_login_status,
        },
      });
    }
    else {
      return res.status(200).json({
        success: false,
        message: "Login unsuccessful invalid role",

      });
    }
  } catch (error) {
    console.error("Error logging in patient:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const getBranchesforLogin = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const user_id = currentUser.id;
    if (!currentUser) {
      return res
        .status(200)
        .json({ success: false, message: "user not authenticated" });
    }
    if ([2, 3].includes(currentUser.role_id)) {
      const [mainClinicRows] = await db.query(
        `SELECT * FROM clinics WHERE user_id = ?`,
        [user_id]
      );
      let mainclinic_id;
      let main_clinic_id;
      if (mainClinicRows.length === 0) {
        [mainclinic_id] = await db.query(
          `SELECT clinic_id FROM clinic_admins WHERE user_id=?`,
          [user_id]
        );
        if (mainclinic_id.length === 0) {
          return res.status(200).json({
            message: "No main clinic associated with this clinic admin",
          });
        }
      }
      let mainClinic;
      if (mainClinicRows.length === 0) {
        [main_clinic_id] = await db.query(
          `SELECT clinic_id FROM clinics WHERE id=?`,
          [mainclinic_id[0].clinic_id]
        );
        mainClinic = main_clinic_id[0];
      } else {
        mainClinic = mainClinicRows[0];
      }

      //   Fetch branches
      const [branches] = await db.query(
        `SELECT * FROM clinics WHERE clinic_id = ? AND status=0 AND delete_status=0`,
        [mainClinic.clinic_id]
      );
      console.log("mainClinic.clinic_id", mainClinic.clinic_id, branches)
      let branchRows = branches.map((item) => ({
        ...item,
        is_main_clinic: item.clinic_id == item.branch_id ? "yes" : "no",
      }));
      return res.status(200).json({
        success: true,
        message: "data feteched successfully",
        branches: branchRows,
      });
    } else if (currentUser.role_id === 7) {
      const [userRows] = await db.query(
        `SELECT id, relation FROM users WHERE id = ? AND role_id = 7 AND delete_status = 0`,
        [currentUser.id]
      );

      if (userRows.length === 0) {
        connection.release();
        return res.status(404).json({ message: "User not found." });
      }

      const dbUser = userRows[0];
      let mainPatientId;

      if (dbUser.relation === "self" || dbUser.relation === null) {
        mainPatientId = dbUser.id;
      } else {
        const [parentRows] = await db.query(
          `SELECT parent_id FROM relations WHERE child_id = ?`,
          [dbUser.id]
        );

        if (parentRows.length === 0) {
          connection.release();
          return res
            .status(404)
            .json({ message: "Parent patient not found for this user." });
        }

        mainPatientId = parentRows[0].parent_id;
      }

      // Get all child users (related)
      const [relations] = await db.query(
        `SELECT u.id, u.full_name, u.gender, u.dob,u.status, r.relation,u.profile
       FROM relations r
       JOIN users u ON u.id = r.child_id
       WHERE r.parent_id = ? AND u.delete_status = 0`,
        [mainPatientId]
      );

      // Get the main patient info as well
      const [mainPatientRows] = await db.query(
        `SELECT id, full_name, gender, dob,status, relation,profile
       FROM users
       WHERE id = ? AND delete_status = 0`,
        [mainPatientId]
      );

      const allRelations = [...mainPatientRows, ...relations];

      return res.status(200).json({
        success: true,
        message: "data feteched successfully",
        relations: allRelations,
      });
    } else {
      return res.status(200).json({
        success: false,
        message: "Relations cannot be found for this role",
      });
    }
  } catch (error) {
    console.error("Error fetching branches for login:", error);
    // return res.status(500).json({
    //   success: false,
    //   message: "An error occurred while fetching branches",
    //   error: error.message,
    // });
    next(error);
  }
};
const getPatientRelations = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || currentUser.role_id !== 7) {
    return res
      .status(403)
      .json({ message: "Access denied. Only patients can access this data." });
  }

  try {

    const [userRows] = await db.query(
      `SELECT id, relation FROM users WHERE id = ? AND role_id = 7 AND delete_status = 0`,
      [currentUser.id]
    );

    if (userRows.length === 0) {
      connection.release();
      return res.status(404).json({ message: "User not found." });
    }

    const dbUser = userRows[0];
    let mainPatientId;

    if (dbUser.relation === "self" || dbUser.relation === null) {
      mainPatientId = dbUser.id;
    } else {
      const [parentRows] = await db.query(
        `SELECT parent_id FROM relations WHERE child_id = ?`,
        [dbUser.id]
      );

      if (parentRows.length === 0) {
        return res
          .status(404)
          .json({ message: "Parent patient not found for this user." });
      }

      mainPatientId = parentRows[0].parent_id;
    }

    // Get all child users (related)
    const [relations] = await db.query(
      `SELECT u.id, u.full_name, u.gender, u.dob, u.relation,u.profile
       FROM relations r
       JOIN users u ON u.id = r.child_id
       WHERE r.parent_id = ? AND u.delete_status = 0`,
      [mainPatientId]
    );

    // Get the main patient info as well
    const [mainPatientRows] = await db.query(
      `SELECT id, full_name, gender, dob, relation
       FROM users
       WHERE id = ? AND delete_status = 0`,
      [mainPatientId]
    );

    const allRelations = [...mainPatientRows, ...relations];

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: allRelations,
    });
  } catch (error) {
    console.error("Error fetching patient relations:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const deletePatientRelation = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || currentUser.role_id !== 7) {
    return res
      .status(403)
      .json({ success: false, message: "Access denied. Only patients can perform this action." });
  }

  const relationUserId = req.body?.relation_user_id ?? req.body?.user_id;
  if (!relationUserId) {
    return res
      .status(400)
      .json({ success: false, message: "relation_user_id is required." });
  }

  try {
    const [userRows] = await db.query(
      `SELECT id, relation FROM users WHERE id = ? AND role_id = 7 AND delete_status = 0`,
      [currentUser.id]
    );

    if (userRows.length === 0) {
      return res.status(404).json({ success: false, message: "User not found." });
    }

    const dbUser = userRows[0];
    let mainPatientId;

    if (dbUser.relation === "self" || dbUser.relation === null) {
      mainPatientId = dbUser.id;
    } else {
      const [parentRows] = await db.query(
        `SELECT parent_id FROM relations WHERE child_id = ?`,
        [dbUser.id]
      );
      if (parentRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: "Parent patient not found for this user." });
      }
      mainPatientId = parentRows[0].parent_id;
    }

    if (Number(relationUserId) === Number(mainPatientId)) {
      return res
        .status(400)
        .json({ success: false, message: "Cannot delete primary account." });
    }

    if (Number(relationUserId) === Number(currentUser.id)) {
      return res
        .status(400)
        .json({ success: false, message: "Cannot delete currently active profile." });
    }

    const [relationRows] = await db.query(
      `SELECT id FROM relations WHERE parent_id = ? AND child_id = ?`,
      [mainPatientId, relationUserId]
    );

    if (relationRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Family member not found." });
    }

    await db.query(`DELETE FROM relations WHERE parent_id = ? AND child_id = ?`, [
      mainPatientId,
      relationUserId,
    ]);

    await db.query(`UPDATE users SET delete_status = 1 WHERE id = ?`, [
      relationUserId,
    ]);

    return res.status(200).json({
      success: true,
      message: "Family member deleted successfully",
    });
  } catch (error) {
    console.error("Error deleting patient relation:", error);
    next(error);
  }
};

const getUserById = async (req, res, next) => {
  const currentUser = req.user;
  const user_id = currentUser.id;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;

  if (!currentUser) {
    /** return res
      .status(403)
      .json({ success: false, message: "Unauthorized access." });*/
  }

  try {
    if ([1, 2, 3, 5, 6, 7, 8].includes(currentUser.role_id)) {
      const [user] = await getUsersByIds([user_id]);
      if (!user) {
        return res
          .status(200)
          .json({ success: true, message: "User not found." });
      }
      if (currentUser.role_id === 7 || user.role_id === 7) {
        // if(clinic_id){
        //   const [medicalHistoryy] = await db.query(
        // `SELECT cmho.id,umh.id AS umh_id, cmho.name,cmho.severity_status
        //     FROM user_medicalhistory umh
        //     JOIN medical_history_options mho ON umh.medical_history = mho.id
        //     JOIN clinic_medical_history_options cmho ON cmho.main_catalog_id = umh.medical_history
        //     WHERE umh.user_id = ? AND umh.delete_status=0 AND cmho.clinic_id=?;
        //     `,
        // [user_id,clinic_id]);
        // if(medicalHistoryy.length>0){
        //    user.medical_history=medicalHistoryy;
        // }
        // }
        // else{
        const [medicalHistory] = await db.query(
          `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM user_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.user_id = ? AND umh.delete_status=0;
            `,
          [user_id]);
        if (medicalHistory.length > 0) {
          user.medical_history = medicalHistory;
        }
        const [[getrelation]] = await db.query(
          `SELECT relation from relations where child_id =?
            `,
          [user_id]);
        if (getrelation) {
          user.relation = getrelation?.relation;
        }
        // }

      }
      return res.status(200).json({
        success: true,
        message: "User retrieved successfully.",
        data: user,
      });
    }
    if (currentUser.role_id === 4) {
      const [[docid]] = await db.query(
        `SELECT id FROM doctors WHERE user_id =?`,
        [user_id]
      );
      const [doctor] = await getDoctor({ doctor_id: docid.id });
      if (doctor.length === 0) {
        return res
          .status(200)
          .json({ success: true, message: "User not found." });
      }

      return res.status(200).json({
        success: true,
        message: "User retrieved successfully.",
        data: doctor,
      });
    }
  } catch (error) {
    console.error("Error fetching user by id:", error);
    // return res.status(500).json({ message: "Internal server error." });
    next(error);
  }
};

const updateUserDetails1 = async (req, res, next) => {
  const currentUser = req.user;
  if (!currentUser) {
    return res.status(403).json({ success: false, message: "Access denied." });
  }

  const user_id = currentUser.id;
  if (!user_id) {
    return res.status(400).json({ success: false, message: "Invalid user" });
  }

  // Assign folder name based on role_id
  let foldername = "";
  switch (currentUser.role_id) {
    case 1:
      foldername = "super_admin";
      break;
    case 2:
      foldername = "clinic_admin";
      break;
    case 3:
      foldername = "clinic_admin";
      break;
    case 4:
      foldername = "doctor";
      break;
    case 5:
      foldername = "receptionist";
      break;
    case 6:
      foldername = "executive";
      break;
    case 7:
      foldername = "patient";
      break;
  }

  const upload = configureUpload([
    {
      name: "profile_photo",
      folder: foldername,
      maxFileSizeMB: 2,
      maxCount: 1,
    },
  ]);

  upload(req, res, async (err) => {
    if (err) {
      return res
        .status(400)
        .json({ message: "File upload error: " + err.message });
    }
    if (!req.body || (Object.keys(req.body).length === 0 && !req.files)) {
      return res
        .status(400)
        .json({ success: false, message: "Empty feilds form data" });
    }
    const {
      full_name,
      email,
      age,
      gender,
      phone_number,
      phone_country_code = "+91",
      alternate_phone_number,
      alternate_phone_number_country_code = "+91",
      blood_group,
      relation,
      occupation,
      origin_country,
      country,
      state,
      address,
      permenant_address,
      password,
      reg_no,
      designation,
      is_nri,
    } = req.body;

    const file = req.files?.profile_photo?.[0];
    const profile_photo = file
      ? `/uploads/${foldername}/${file.filename}`
      : null;

    const connection = await db.getConnection();
    try {
      const [[user]] = await connection.query(
        "SELECT profile FROM users WHERE id = ?",
        [user_id]
      );
      if (!user) {
        if (file) deleteFileIfExists(`${foldername}/${file.filename}`);
        return res
          .status(200)
          .json({ success: true, message: "User not found" });
      }

      // Conflict check
      const checks = [];
      const values = [];

      if (email) {
        checks.push("email = ?");
        values.push(email);
      }
      if (phone_number) {
        checks.push("phone_number = ?");
        values.push(phone_number);
      }

      if (checks.length > 0) {
        const [existing] = await connection.query(
          `SELECT 
             CASE 
               WHEN email = ? THEN 'email' 
               WHEN phone_number = ? THEN 'phone' 
             END as conflict 
           FROM users 
           WHERE 
              id != ? AND (relation != 'others' OR relation IS NULL) AND status = 0 
           LIMIT 1`,
          [...values, ...values, user_id]
        );

        if (existing.length > 0) {
          if (file) deleteFileIfExists(`${foldername}/${file.filename}`);

          return res.status(200).json({
            success: false,
            message: "Email or Phone number already exists",
          });
        }
      }

      if (file && user.profile) {
        deleteFileIfExists(user.profile);
      }

      // Build dynamic update query
      const updateFields = [];
      const updateValues = [];

      const pushUpdate = (field, value) => {
        updateFields.push(`${field} = ?`);
        updateValues.push(value);
      };

      if (full_name) pushUpdate("full_name", full_name);
      if (email) pushUpdate("email", email);
      if (age) pushUpdate("dob", age);
      if (gender) pushUpdate("gender", gender);
      if (phone_number) pushUpdate("phone_number", phone_number);
      if (phone_country_code)
        pushUpdate("phone_country_code", phone_country_code);
      //if (relation) pushUpdate('relation', relation);
      if (alternate_phone_number)
        pushUpdate("alternate_phone_number", alternate_phone_number);
      if (alternate_phone_number_country_code)
        pushUpdate(
          "alternate_phone_number_country_code",
          alternate_phone_number_country_code
        );
      if (blood_group) pushUpdate("blood_group", blood_group);
      if (occupation) pushUpdate("occupation", occupation);
      if (origin_country) pushUpdate("origin_country", origin_country);
      if (country) pushUpdate("country", country);
      if (state) pushUpdate("state", state);
      if (address) pushUpdate("address", address);
      if (permenant_address) pushUpdate("permenant_address", permenant_address);
      if (profile_photo) pushUpdate("profile", profile_photo);
      if (is_nri) pushUpdate("is_nri", is_nri);
      if (password) {
        const hashedPassword = await bcrypt.hash(password, 10);
        pushUpdate("password", hashedPassword);
      }
      if (updateFields.length > 0) {
        const updateQuery = `UPDATE users SET ${updateFields.join(
          ", "
        )} WHERE id = ?`;
        updateValues.push(user_id);
        await connection.query(updateQuery, updateValues);
      }

      // Doctor-specific update
      let doctorDetails = null;
      if (currentUser.role_id === 4 && (reg_no || designation)) {
        const doctorUpdates = [];
        const doctorValues = [];

        if (reg_no) {
          doctorUpdates.push("reg_no = ?");
          doctorValues.push(reg_no);
        }
        if (designation) {
          doctorUpdates.push("designation = ?");
          doctorValues.push(designation);
        }

        if (doctorUpdates.length > 0) {
          const doctorQuery = `UPDATE doctors SET ${doctorUpdates.join(
            ", "
          )} WHERE user_id = ?`;
          doctorValues.push(user_id);
          await connection.query(doctorQuery, doctorValues);

          const [[doctor]] = await connection.query(
            `SELECT reg_no, designation FROM doctors WHERE user_id = ?`,
            [user_id]
          );
          doctorDetails = doctor;
        }
      }
      if (currentUser.role_id === 7 && relation) {
        await db.query(`UPDATE relations set relation=? WHERE child_id = ?`, [
          relation,
          user_id,
        ]);
      }

      const [[updatedUser]] = await connection.query(
        `SELECT id, role_id, full_name, email, dob, gender, phone_number,
                alternate_phone_number, alternate_phone_number_country_code, occupation,
                origin_country, country, state, address AS current_Address,permenant_address, profile, status,is_nri,
                created_at, updated_at 
         FROM users WHERE id = ?`,
        [user_id]
      );

      if (doctorDetails) {
        updatedUser.reg_no = doctorDetails.reg_no;
        updatedUser.designation = doctorDetails.designation;
      }

      return res.status(200).json({
        success: true,
        message: "User details updated successfully",
        user: updatedUser,
      });
    } catch (error) {
      if (file) deleteFileIfExists(`${foldername}/${file.filename}`);

      console.error("Update user error:", error);
      // return res.status(500).json({ message: "Internal server error" });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  });
};
//S3Bucket
const updateUserDetails = [
  (req, res, next) => {
    const currentUser = req.user;
    if (!currentUser) {
      return res
        .status(403)
        .json({ success: false, message: "Access denied." });
    }
    if (!currentUser.id) {
      return res.status(400).json({ success: false, message: "Invalid user" });
    }
    next();
  },

  (req, res, next) => {
    const currentUser = req.user;
    const clinic_id = currentUser?.branch_id || null;
    let foldername = "";

    switch (currentUser.role_id) {
      case 1:
        foldername = "atidi-files/super_admin/profile";
        break;
      case 2:
        foldername = `atidi-files/clinics/${clinic_id}/clinic_admin/profile`;
        break;
      case 3:
        foldername = `atidi-files/clinics/${clinic_id}/clinic_admin/profile`;
        break;
      case 4:
        foldername = `atidi-files/clinics/${clinic_id}/doctors/profile`;
        break;
      case 5:
        foldername = `atidi-files/clinics/${clinic_id}/receptionists/profile`;
        break;
      case 6:
        foldername = "atidi-files/executive/profile";
        break;
      case 7:
        foldername = `atidi-files/patients/${currentUser.id}/profile`;
        break;
      case 8:
        foldername = `atidi-files/customercare/${currentUser.id}/profile`;
        break;
    }

    req.s3Folder = foldername;
    next();
  },

  ...singleImageUpload((req) => req.s3Folder, "profile_photo", 10, {
    required: false,
  }),

  async (req, res, next) => {
    const currentUser = req.user;
    const user_id = currentUser.id;
    if (!req.body || (Object.keys(req.body).length === 0 && !req.file)) {
      return res
        .status(400)
        .json({ success: false, message: "Empty feilds form data" });
    }
    const {
      full_name,
      email,
      age,
      gender,
      phone_number,
      phone_country_code = "+91",
      alternate_phone_number,
      alternate_phone_number_country_code = "+91",
      blood_group,
      relation,
      occupation,
      origin_country,
      country,
      state,
      address,
      permenant_address,
      password,
      reg_no,
      designation,
      is_nri,
      bio,
      medical_history,
    } = req.body;

    const uploadedKey = req.fileData?.file_path || null; // S3 URL
    const profilePath = req.fileData ? req.fileData.file_name : null; // S3 Key
    try {
      const [[user]] = await db.query(
        "SELECT id, profile, email, phone_number, phone_country_code, role_id FROM users WHERE id = ?",
        [user_id]
      );

      if (!user) {
        if (uploadedKey) await deleteFileFromS3(profilePath);
        return res
          .status(404)
          .json({ success: false, message: "User not found" });
      }

      const checks = [];
      const values = [];

      if (email && email.toLowerCase().trim() !== (user.email || "").toLowerCase().trim()) {
        checks.push("email = ?");
        values.push(email);
      }
      if (
        phone_number &&
        (phone_number.trim() !== (user.phone_number || "").trim() ||
          (phone_country_code && phone_country_code !== user.phone_country_code))
      ) {
        checks.push("( phone_number = ? AND phone_country_code=?)");
        values.push(phone_number, phone_country_code || user.phone_country_code || "+91");
      }

      if (checks.length > 0) {
        const whereCondition = checks.join(" OR "); // dynamic (email=? OR phone_number=?)
        const effectiveRoleId = currentUser?.role_id || user?.role_id;
        const roleCondition = effectiveRoleId ? "AND role_id = ?" : "";
        const roleParams = effectiveRoleId ? [effectiveRoleId] : [];

        const [parent_id] = await db.query(`SELECT parent_id FROM relations WHERE child_id =?`, [user_id]);
        if (parent_id.length > 0) {
          const [existingg] = await db.query(
            `SELECT id 
     FROM users 
     WHERE (${whereCondition}) 
       AND id NOT IN (?) 
       ${roleCondition}
       AND (relation != 'others' OR relation IS NULL) 
       AND delete_status = 0 
     LIMIT 1`,
            [...values, [parent_id[0].parent_id, user_id], ...roleParams]
          );
          if (existingg.length > 0) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            return res.status(200).json({
              success: false,
              message: "Email or Phone Number Already Exists",
            });
          }
        } else {
          const [existing] = await db.query(
            `SELECT id 
     FROM users 
     WHERE (${whereCondition}) 
       AND id != ? 
       ${roleCondition}
       AND (relation != 'others' OR relation IS NULL) 
       AND delete_status = 0 
     LIMIT 1`,
            [...values, user_id, ...roleParams]
          );
          if (existing.length > 0) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            return res.status(200).json({
              success: false,
              message: "Email or Phone Number Already Exists",
            });
          }
        }
      }

      if (req.fileData && user.profile) {
        await deleteFileFromS3(user.profile.slice(1));
      }

      const updateFields = [];
      const updateValues = [];
      const pushUpdate = (field, value) => {
        updateFields.push(`${field} = ?`);
        updateValues.push(value);
      };
      let formattedFullName = "";
      if (full_name) {
        formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());
        pushUpdate("full_name", formattedFullName);
      }
      if (email) pushUpdate("email", email);
      if (age) pushUpdate("dob", age);
      if (gender) pushUpdate("gender", gender);
      if (phone_number) pushUpdate("phone_number", phone_number);
      if (phone_country_code)
        pushUpdate("phone_country_code", phone_country_code);
      if (alternate_phone_number)
        pushUpdate("alternate_phone_number", alternate_phone_number);
      if (alternate_phone_number_country_code)
        pushUpdate(
          "alternate_phone_number_country_code",
          alternate_phone_number_country_code
        );
      // if (blood_group) 
      pushUpdate("blood_group", blood_group);
      // if (occupation) 
      pushUpdate("occupation", occupation);
      // if (origin_country) 
      pushUpdate("origin_country", origin_country);
      // if (country)
      pushUpdate("country", country);
      if (state) pushUpdate("state", state);
      // if (address)
      pushUpdate("address", address);
      // if (permenant_address) 
      pushUpdate("permenant_address", permenant_address);
      if (profilePath) pushUpdate("profile", "/" + profilePath);
      if (is_nri) pushUpdate("is_nri", is_nri);
      if (password) {
        const hashedPassword = await bcrypt.hash(password, 10);
        pushUpdate("password", hashedPassword);
      }
      if (bio && currentUser.role_id !== 4) pushUpdate("bio", bio);

      if (updateFields.length > 0) {
        const updateQuery = `UPDATE users SET ${updateFields.join(
          ", "
        )} WHERE id = ?`;
        updateValues.push(user_id);
        await db.query(updateQuery, updateValues);
      }
      if (medical_history) {
        let parsedHistory = medical_history;

        // Handle stringified JSON case
        if (typeof medical_history === "string") {
          try {
            parsedHistory = JSON.parse(medical_history);
          } catch (err) {
            parsedHistory = [medical_history]; // fallback single item
          }
        }

        // Ensure it's an array
        if (!Array.isArray(parsedHistory)) {
          parsedHistory = [parsedHistory];
        }

        await addUserMedicalHistory({
          user_id,
          medical_history: parsedHistory,
        });
      }
      let doctorDetails = null;
      if (currentUser.role_id === 4 && (reg_no || designation || bio)) {
        const doctorUpdates = [];
        const doctorValues = [];
        if (reg_no) {
          doctorUpdates.push("reg_no = ?");
          doctorValues.push(reg_no);
        }
        if (designation) {
          doctorUpdates.push("designation = ?");
          doctorValues.push(designation);
        }
        if (bio) {
          doctorUpdates.push("bio = ?");
          doctorValues.push(bio);
        }

        if (doctorUpdates.length > 0) {
          const doctorQuery = `UPDATE doctors SET ${doctorUpdates.join(
            ", "
          )} WHERE user_id = ?`;
          doctorValues.push(user_id);
          await db.query(doctorQuery, doctorValues);

          const [[doctor]] = await db.query(
            `SELECT reg_no, designation,bio FROM doctors WHERE user_id = ?`,
            [user_id]
          );
          doctorDetails = doctor;
        }
      }

      if (currentUser.role_id === 7 && relation) {
        await db.query(`UPDATE relations set relation=? WHERE child_id = ?`, [
          relation,
          user_id,
        ]);
      }

      const [[updatedUser]] = await db.query(
        `SELECT id, role_id, full_name, email, dob, gender, phone_number,phone_country_code,
                alternate_phone_number, alternate_phone_number_country_code, occupation,
                origin_country, country, state, address AS current_Address, permenant_address, profile, status, is_nri,
                created_at, updated_at 
         FROM users WHERE id = ?`,
        [user_id]
      );

      if (doctorDetails) {
        updatedUser.reg_no = doctorDetails.reg_no;
        updatedUser.designation = doctorDetails.designation;
      }

      return res.status(200).json({
        success: true,
        message: "User details updated successfully",
        user: updatedUser,
      });
    } catch (error) {
      if (uploadedKey) await deleteFileFromS3(profilePath);
      console.error("Update user error:", error);
      // return res.status(500).json({ message: "Internal server error" });
      next(error);
    }
  },
];
const addUserMedicalHistory = async ({ user_id, medical_history }) => {
  const now = new Date();

  if (!user_id || !Array.isArray(medical_history)) {
    return {
      success: false,
      message: "user_id and medical_history (as array) are required.",
    };
  }
  let aptids = [];
  const [getapt] = await db.query(`SELECT id FROM appointments WHERE user_id=? AND status IN(0,2) AND delete_status=0`, [user_id]);
  if (getapt.length > 0) {
    aptids = getapt.map(item => item.id);
  }
  if (aptids.length > 0) {
    for (const id of aptids) {
      await addUseraptMedicalHistory({
        appointment_id: id,
        medical_history,
      });
    };
  }
  // Get existing non-deleted records
  const [existingRows] = await db.query(
    `SELECT id, medical_history FROM user_medicalhistory WHERE user_id = ?`,
    [user_id]
  );

  const existingMap = new Map(
    existingRows.map((row) => [row.medical_history, row.id])
  );
  const incomingSet = new Set(medical_history);

  // Find items to soft delete (present in DB but not in incoming)
  const toDeleteIds = existingRows
    .filter((row) => !incomingSet.has(row.medical_history))
    .map((row) => row.id);

  // Find items to insert (present in incoming but not in DB)
  const toInsert = medical_history.filter((mh) => !existingMap.has(mh));

  // Soft delete records
  if (toDeleteIds.length > 0) {
    await db.query(
      `DELETE FROM user_medicalhistory WHERE id IN (?)`,
      [toDeleteIds]
    );
  }

  // Insert new records
  if (toInsert.length > 0) {
    const insertValues = toInsert.map((mh) => [
      user_id,
      mh,
      0,
      now,
      now,
    ]);
    await db.query(
      `INSERT INTO user_medicalhistory (user_id, medical_history, delete_status, created_at, updated_at) VALUES ?`,
      [insertValues]
    );
  }
  return {
    message: "Medical history synced successfully.",
  };
};
const addUseraptMedicalHistory = async ({ appointment_id, medical_history }) => {
  const now = new Date();

  if (!appointment_id || !Array.isArray(medical_history)) {
    // console.log("fff");
    return {
      success: false,
      message: "appointment_id and medical_history (as array) are required.",
    };
  }

  // Get existing non-deleted records
  const [existingRows] = await db.query(
    `SELECT id, medical_history FROM appointment_medicalhistory WHERE appointment_id = ? AND delete_status = 0`,
    [appointment_id]
  );

  const existingMap = new Map(
    existingRows.map((row) => [row.medical_history, row.id])
  );
  const incomingSet = new Set(medical_history);

  // Find items to soft delete (present in DB but not in incoming)
  const toDeleteIds = existingRows
    .filter((row) => !incomingSet.has(row.medical_history))
    .map((row) => row.id);

  // Find items to insert (present in incoming but not in DB)
  const toInsert = medical_history.filter((mh) => !existingMap.has(mh));

  // Soft delete records
  if (toDeleteIds.length > 0) {
    await db.query(
      `UPDATE appointment_medicalhistory SET delete_status = 1, updated_at = ? WHERE id IN (?)`,
      [now, toDeleteIds]
    );
  }

  // Insert new records
  if (toInsert.length > 0) {
    const insertValues = toInsert.map((mh) => [
      appointment_id,
      mh,
      0,
      now,
      now,
    ]);
    await db.query(
      `INSERT INTO appointment_medicalhistory (appointment_id, medical_history, delete_status, created_at, updated_at) VALUES ?`,
      [insertValues]
    );
  }

  return {
    message: "Medical history synced successfully.",
    inserted_count: toInsert.length,
    deleted_count: toDeleteIds.length,
    kept_count: medical_history.length - toInsert.length,
  };
};
const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
const { isBuffer } = require("util");

const s3Client = new S3Client({
  region: process.env.AWS_DEFAULT_REGION,
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY,
  },
});

const downloadFile = async (req, res, next) => {
  try {
    const { file } = req.body;

    if (!file) {
      return res
        .status(400)
        .json({ success: false, message: "File URL required" });
    }

    const url = new URL(file);
    const key = url.pathname.substring(1);

    const command = new GetObjectCommand({
      Bucket: process.env.AWS_BUCKET,
      Key: key,
    });

    const s3Response = await s3Client.send(command);

    // Set headers
    const fileName = path.basename(key);
    res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
    res.setHeader(
      "Content-Type",
      s3Response.ContentType || "application/octet-stream"
    );

    // Stream file
    s3Response.Body.pipe(res);
  } catch (error) {
    console.error("Download error:", error);
    // return res.status(500).json({ success: false, message: "Download failed" });
    next(error);
  }
};

// const downloadFile = async (req,res,next) => {
//   const { file } = req.body;

//   //const filePath = path.join(__dirname, "..", "..", file);
// const filePath = file;
//   // // Check if file exists before attempting to download
//   // if (!fs.existsSync(filePath)) {
//   //   return res.status(200).json({ success: false, message: "File not found" });
//   // }

//   res.download(filePath, (err) => {
//     if (err) {
//       console.error("Download error:", err);
//       // Don't throw an error — just respond with success: false
//       return res
//         .status(200)
//         .json({ success: false, message: "Download failed" });
//     }
//   });
// };

const statuschange = async (req, res, next) => {
  const { status, user_id } = req.body;
  if (status === null || !user_id) {
    return res
      .status(400)
      .json({ success: false, message: "missing status or user_id" });
  }
  try {
    await db.query(`UPDATE users SET status=? WHERE id=?`, [status, user_id]);
    return res.status(200).json({ success: true, message: "status updated" });
  } catch (error) {
    console.error("Update status error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const verifyemailandsendotp = async (req, res, next) => {
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawPhone = req.body.phone_number || req.body.phone || req.body.mobile || (!email && req.body.credential ? String(req.body.credential).trim() : null);
  const rawCountryCode = req.body.phone_country_code || req.body.country_code || "+91";
  const phone_country_code = String(rawCountryCode).startsWith("+") ? String(rawCountryCode).trim() : `+${String(rawCountryCode).trim()}`;

  if (!email && !rawPhone) {
    return res.status(400).json({ success: false, message: "Email or Phone Number is required" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).replace(/\D/g, "") : null;
  if (cleanPhone) {
    if (phone_country_code === "+91") {
      if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
      else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
    } else if (phone_country_code === "+1") {
      if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
    }
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  try {
    let targetUser = null;
    if (email) {
      const [emails] = await db.query(
        `SELECT id, email, phone_number, phone_country_code FROM users WHERE delete_status = 0 AND (relation != 'others' OR relation IS NULL) AND email = ?`,
        [email]
      );
      if (emails.length > 0) targetUser = emails[0];
    } else if (cleanPhone && phoneVariants.length > 0) {
      const [phones] = await db.query(
        `SELECT id, email, phone_number, phone_country_code FROM users WHERE delete_status = 0 AND (relation != 'others' OR relation IS NULL) AND phone_number IN (?)`,
        [phoneVariants]
      );
      if (phones.length > 0) targetUser = phones[0];
    }

    if (!targetUser) {
      return res.status(200).json({
        success: false,
        message: email ? "Email not found" : "Phone number not found",
      });
    }

    const otp = generateOTP();
    const now = new Date();
    console.log(`\n========================================`);
    console.log(`[LOCAL DEV OTP] Forgot Password OTP for ${cleanPhone || email}: >>> ${otp} <<<`);
    console.log(`========================================\n`);

    if (email) {
      await db.query(`UPDATE otp SET status = 1 WHERE email = ? AND status = 0`, [email]);
      await db.query(
        `INSERT INTO otp (user_id, email, otp, created_at) VALUES (?, ?, ?, ?)`,
        [targetUser.id, email, otp, now]
      );

      setImmediate(async () => {
        try {
          await withTimeout(sendEmail({
            to: email,
            subject: "Your Password Reset OTP – ATIDI NRI CARE",
            htmlContent: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
          <p>Hello,</p>
          <p>Your One-Time Password (OTP) for password reset is:</p>
          <h2 style="color: #007BFF;">${otp}</h2>
          <p>
            Do not share this OTP with anyone. <strong>ATIDI NRI CARE</strong> 
            will never ask you for your OTP via phone, email, or any other means.
          </p>
          <p>If you did not request this code, please ignore this email or contact our support team immediately.</p>
          <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER || '+91-XXXXXXXXXX'}<br>
          <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL || 'support@atidinricare.com'}">${process.env.BREVO_SUPPORT_EMAIL || 'support@atidinricare.com'}</a></p>
          <p>Stay Secure,<br></p>
          <p>Regards,</p>
          <p>Team,</p>
          <p><strong>${process.env.BREVO_TEMPLATE_NAME || 'ATIDI NRI CARE'}</strong></p>
        </div>
      `,
          }), 6000);
        } catch (e) {
          console.error("Email send error in verifyemailandsendotp:", e.message);
        }
      });

      return res.status(200).json({
        success: true,
        message: "OTP sent successfully to your email",
      });
    } else {
      await db.query(`UPDATE otp SET status = 1 WHERE phone_number IN (?) AND status = 0`, [phoneVariants]);
      await db.query(
        `INSERT INTO otp (user_id, phone_number, otp, created_at) VALUES (?, ?, ?, ?)`,
        [targetUser.id, cleanPhone, otp, now]
      );

      setImmediate(async () => {
        try {
          await withTimeout(sendMsg91Otp(cleanPhone, otp, targetUser.phone_country_code || phone_country_code), 6000);
        } catch (smsError) {
          console.error("SMS failed:", smsError.code || smsError.name || "provider error");
        }
      });

      return res.status(200).json({
        success: true,
        message: "OTP sent successfully to your phone number",
      });
    }
  } catch (error) {
    console.error("Error sending OTP in verifyemailandsendotp:", error);
    next(error);
  }
};

const verifyemailandotp = async (req, res, next) => {
  const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawPhone = req.body.phone_number || req.body.phone || req.body.mobile || (!email && req.body.credential ? String(req.body.credential).trim() : null);
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;

  if ((!email && !rawPhone) || !otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).replace(/\D/g, "") : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  try {
    let query = `SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)`;
    let params = [otp, parseInt(otp, 10) || 0];

    if (email) {
      query += ` AND email = ?`;
      params.push(email);
    } else if (cleanPhone && phoneVariants.length > 0) {
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    }

    query += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await db.query(query, params);
    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }
    console.log(`[VERIFY OTP SUCCESS] OTP ${otp} verified successfully for ${cleanPhone || email} (user_id: ${otpEntry.user_id})`);
    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [otpEntry.id]);

    return res.status(200).json({
      success: true,
      message: "OTP successfully Verified",
      email: email,
      phone_number: cleanPhone,
      user_id: otpEntry.user_id ? parseInt(otpEntry.user_id, 10) : null,
    });
  } catch (error) {
    console.error("Error verifying OTP in verifyemailandotp:", error);
    next(error);
  }
};

const changePassword = async (req, res, next) => {
  const { user_id, email, password, phone_number, credential } = req.body;
  const rawPhone = phone_number || (!email && credential ? credential : null);

  if ((!user_id && !email && !rawPhone) || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).replace(/\D/g, "") : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    let query = `UPDATE users SET password = ? 
                 WHERE delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL)`;
    let params = [hashedPassword];

    if (user_id) {
      query += ` AND id = ?`;
      params.push(user_id);
    } else if (email) {
      query += ` AND email = ?`;
      params.push(email);
    } else if (cleanPhone && phoneVariants.length > 0) {
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    }

    const [result] = await db.query(query, params);
    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    return res.status(200).json({
      success: true,
      message: "Password changed successfully",
    });
  } catch (error) {
    console.error("Error changing password:", error);
    next(error);
  }
};

const getPasswordStatus = async (req, res, next) => {
  try {
    const [[user]] = await db.query(
      `SELECT password IS NOT NULL AND password <> '' AS has_password
       FROM users
       WHERE id = ? AND delete_status = 0 AND status = 0`,
      [req.user?.id]
    );

    if (!user) {
      return res.status(404).json({
        success: false,
        code: "USER_NOT_FOUND",
        message: "User not found.",
      });
    }

    return res.status(200).json({
      success: true,
      hasPassword: Boolean(Number(user.has_password)),
    });
  } catch (error) {
    console.error("Error checking password status:", error);
    next(error);
  }
};

const changePasswordWithCurrentPassword = async (req, res, next) => {
  const body = req.body || {};
  const rawCurrentPassword =
    typeof body.currentPassword === "string"
      ? body.currentPassword
      : body.current_password;
  const rawNewPassword =
    typeof body.newPassword === "string" ? body.newPassword : body.new_password;
  const currentPassword =
    typeof rawCurrentPassword === "string"
      ? rawCurrentPassword.trim()
      : rawCurrentPassword;
  const newPassword =
    typeof rawNewPassword === "string"
      ? rawNewPassword.trim()
      : rawNewPassword;
  const userId = req.user?.id;

  if (!userId) {
    return res.status(401).json({
      success: false,
      code: "UNAUTHENTICATED",
      message: "Please sign in again.",
    });
  }

  try {
    const limit = await checkOtpRateLimit(
      `password-change:${userId}`,
      15 * 60,
      5
    );
    if (!limit.allowed) {
      res.setHeader("Retry-After", String(limit.retryAfterSeconds));
      return res.status(429).json({
        success: false,
        code: "RATE_LIMITED",
        message: "Too many password change attempts. Please try again later.",
      });
    }
  } catch (error) {
    console.error("Password change rate limit failed:", error);
    return next(error);
  }

  if (
    typeof currentPassword !== "string" ||
    !currentPassword ||
    typeof newPassword !== "string" ||
    !newPassword.trim()
  ) {
    return res.status(400).json({
      success: false,
      code: "PASSWORDS_REQUIRED",
      message: "Current and new passwords are required.",
    });
  }
  if (
    newPassword.length < 8 ||
    !/[A-Z]/.test(newPassword) ||
    !/[a-z]/.test(newPassword) ||
    !/\d/.test(newPassword) ||
    !/[^A-Za-z0-9]/.test(newPassword)
  ) {
    return res.status(400).json({
      success: false,
      code: "WEAK_PASSWORD",
      message:
        "Password must be at least 8 characters and include uppercase, lowercase, a number, and a special character.",
    });
  }

  let connection;
  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    const [[user]] = await connection.query(
      `SELECT password, role_id, email FROM users
       WHERE id = ? AND delete_status = 0 AND status = 0
       FOR UPDATE`,
      [userId]
    );
    if (!user || !user.password) {
      await connection.rollback();
      return res.status(user ? 409 : 404).json({
        success: false,
        code: user ? "PASSWORD_NOT_SET" : "USER_NOT_FOUND",
        message: user
          ? "A password is not set for this account."
          : "User not found.",
      });
    }
    if (!(await bcrypt.compare(currentPassword, user.password))) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        code: "CURRENT_PASSWORD_INCORRECT",
        message: "Current password is incorrect.",
      });
    }
    if (await bcrypt.compare(newPassword, user.password)) {
      await connection.rollback();
      return res.status(400).json({
        success: false,
        code: "PASSWORD_UNCHANGED",
        message: "New password must be different from your current password.",
      });
    }

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await connection.query(
      `UPDATE users SET password = ?
       WHERE id = ? AND delete_status = 0 AND status = 0`,
      [hashedPassword, userId]
    );
    await connection.query(
      `UPDATE auth SET status = 1 WHERE user_id = ? AND status = 0`,
      [userId]
    );
    const authToken = await generateAndStoreAuthToken(
      userId,
      user.role_id,
      req.user.branch_id,
      connection
    );
    await connection.commit();

    const registeredEmail =
      typeof user.email === "string" ? user.email.trim() : "";
    if (registeredEmail) {
      try {
        const emailResult = await withTimeout(
          sendSmtpEmail(
            registeredEmail,
            "Your Atidi Password Has Been Changed Successfully",
            "Your Atidi account password has been updated successfully.\n\nIf you did not make this change, please contact our support team immediately.\n\nNeed Help? Contact Us\nEmail: contact@atidinricare.com\nPhone: +91 90309 91859",
            `<div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
              <p>Your Atidi account password has been updated successfully.</p>
              <p>If you did not make this change, please contact our support team immediately.</p>
              <p><strong>Need Help? Contact Us</strong><br>
              Email: <a href="mailto:contact@atidinricare.com">contact@atidinricare.com</a><br>
              Phone: <a href="tel:+919030991859">+91 90309 91859</a></p>
            </div>`
          ),
          6000
        );
        if (emailResult?.response === "dev-skipped") {
          console.warn(
            "Password-change email skipped by configuration for user ID:",
            userId
          );
        }
      } catch (emailError) {
        console.error(
          "Password-change email failed for user ID:",
          userId,
          emailError.message
        );
      }
    } else {
      console.warn(
        "Password-change email not sent; no registered email for user ID:",
        userId
      );
    }

    return res.status(200).json({
      success: true,
      message:
        "Password changed successfully!!. Your password has been updated successfully..",
      auth_token: authToken,
    });
  } catch (error) {
    if (connection) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Password change rollback failed:", rollbackError);
      }
    }
    console.error("Error changing password:", error);
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const changePasswordBySuperAdmin = async (req, res, next) => {
  const { user_id, email, password } = req.body;
  if (Number(req.user?.role_id) !== 1) {
    return res.status(409).json({
      success: false,
      message: `Unauthorized: Only Super Administrators can reset passwords. (Detected role ID: ${req.user?.role_id})`
    });
  }
  if ((!user_id && !email) || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);

    let query = `UPDATE users SET password = ? 
                 WHERE delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL)`;
    let params = [hashedPassword];

    if (user_id) {
      query += ` AND id = ?`;
      params.push(user_id);
    } else if (email) {
      query += ` AND email = ?`;
      params.push(email);
    }

    const [result] = await db.query(query, params);
    let full_name_query = `SELECT id,email,full_name FROM users WHERE  delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL) `;
    let paramss = [];

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }
    if (user_id) {
      full_name_query += ` AND id = ? `;
      paramss.push(user_id);
    } else if (email) {
      full_name_query += ` AND email = ? `;
      paramss.push(email);
    }
    const [[fname]] = await db.query(full_name_query, paramss);

    let sendemailid = "";
    if (email) sendemailid = email;
    if (user_id) sendemailid = fname.email;
    const { date, time } = getIndiaDateTime();
    const now = formatLocalDate(date) + " " + time + "IST";
    /**const response = await sendEmail({
      to: sendemailid, // recipient email
      subject: "Your Password Has Been Successfully Updated – ATIDI NRI CARE",
      htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${fname.full_name}</strong>,</p>

      <p>This is to confirm that your account password has been successfully updated on <strong>${now}</strong>.</p>

      <p>If you made this change, no further action is required.</p>

      <p>If you did not request this password change, please contact our support team immediately so we can secure your account.</p>

      <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

      <p>Stay secure,<br></p>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
    });*/
    const response = { "messageId": 1, success: true, error: "error" };
    if (response.success) {
      console.log(
        "  Email sent successfully. Message ID:",
        response.messageId
      );
    } else {
      console.error("  Failed to send email:", response.error);
    }
    // Invalidate active sessions for the updated user so their session closes and forces new password
    const targetUserId = user_id || fname?.id;
    if (targetUserId) {
      await db.query(`DELETE FROM auth WHERE user_id = ?`, [targetUserId]);
    }

    return res
      .status(200)
      .json({ success: true, message: "Password successfully updated" });
  } catch (error) {
    console.error("Error updating password", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const changePasswordByUser = async (req, res, next) => {
  const { user_id, email, password, otp } = req.body;

  if ((!user_id && !email) || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }
  if (!otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing OTP" });
  }
  try {
    const [otpResult] = await db.query(
      `SELECT * FROM otp WHERE email = ? AND otp = ?`,
      [email, otp]
    );
    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];

    const otpCreatedAt = new Date(otpEntry.created_at);
    const noww = new Date();
    const diffMinutes = Math.floor((noww - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "Session has expired. Please try again" });
    }
    await db.query(`UPDATE otp SET  status = 1 WHERE email = ? AND otp = ?`, [
      email,
      otp,
    ]);
    if (email) {
      const [otherAccounts] = await db.query(
        `SELECT password FROM users 
         WHERE delete_status = 0 
         AND (relation != 'others' OR relation IS NULL) 
         AND email = ? ${user_id ? "AND id != ?" : ""}`,
        user_id ? [email, user_id] : [email]
      );
      for (const other of otherAccounts) {
        if (other.password && (await bcrypt.compare(password, other.password))) {
          return res.status(400).json({
            success: false,
            message: "This email exists for another account. Please choose a different password to distinguish portals.",
          });
        }
      }
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    let query = `UPDATE users SET password = ? 
                 WHERE delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL)`;
    let params = [hashedPassword];

    if (user_id) {
      query += ` AND id = ?`;
      params.push(user_id);
    } else if (email) {
      query += ` AND email = ?`;
      params.push(email);
    }

    const [result] = await db.query(query, params);
    let full_name_query = `SELECT id,email,full_name FROM users WHERE  delete_status = 0 
                 AND (relation != 'others' OR relation IS NULL) `;
    let paramss = [];

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }
    if (user_id) {
      full_name_query += ` AND id = ? `;
      paramss.push(user_id);
    } else if (email) {
      full_name_query += ` AND email = ? `;
      paramss.push(email);
    }
    const [[fname]] = await db.query(full_name_query, paramss);

    let sendemailid = "";
    if (email) sendemailid = email;
    if (user_id) sendemailid = fname.email;
    const { date, time } = getIndiaDateTime();
    const now = formatLocalDate(date) + " " + time + "IST";
    /**const response = await sendEmail({
      to: sendemailid, // recipient email
      subject: "Your Password Has Been Successfully Updated – ATIDI NRI CARE",
      htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${fname.full_name}</strong>,</p>

      <p>This is to confirm that your account password has been successfully updated on <strong>${now}</strong>.</p>

      <p>If you made this change, no further action is required.</p>

      <p>If you did not request this password change, please contact our support team immediately so we can secure your account.</p>

      <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

      <p>Stay secure,<br></p>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
    });*/
    const response = { "messageId": 1, success: true, error: "error" };
    if (response.success) {
      console.log(
        "  Email sent successfully. Message ID:",
        response.messageId
      );
    } else {
      console.error("  Failed to send email:", response.error);
    }
    return res
      .status(200)
      .json({ success: true, message: "Password successfully updated" });
  } catch (error) {
    console.error("Error updating password", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const sendNotificationn = async (req, res, next) => {
  const user_id = req.user.id;
  console.log("user controller send notification user_id", userid);
  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "user_id is required" });
  }
  try {
    const user_id = req.user.id;
    console.log("user controller send notification user_id", userid);
    const [rows] = await db.query(
      "SELECT fcm_token FROM user_fcm_tokens WHERE user_id = ?",
      [user_id]
    );

    if (rows.length === 0 || !rows[0].fcm_token) {
      return res.status(404).json({ message: "User or FCM token not found" });
    }

    const response = await sendNotification(
      user_id,
      `King Of Seregenti`,
      "BoB The Lion",
      "",
      "user"
    );
    res.status(200).json({ success: true, messageId: response });
  } catch (error) {
    console.error("Error sending notification:", error);
    // res.status(500).json({ success: false, error: err.message });
    next(error);
  }
};

const insertFcmToken = async (req, res, next) => {
  const { fcm_token } = req.body;
  if (!fcm_token) {
    return res
      .status(400)
      .json({ success: false, message: "FCM token is required." });
  }
  const userId = req.user.id;
  console.log("insertfcmtoken ", userId);
  try {
    const [checkduplicate] = await db.query(`SELECT * FROM user_fcm_tokens WHERE fcm_token=? AND user_id=?`, [fcm_token, userId]);
    if (checkduplicate.length > 0) {
      return res
        .status(200)
        .json({ success: true, message: "FCM token successfully added" });
    }
    await db.query(
      `INSERT INTO user_fcm_tokens(user_id,fcm_token) VALUES(?,?)`,
      [userId, fcm_token]
    );
    return res
      .status(200)
      .json({ success: true, message: "FCM token successfully added" });
  } catch (error) {
    console.error("  Error saving FCM token:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error." });
    next(error);
  }
};
const sendMsg9Otp = async (req, res, next) => {
  const user_id = req.body.user_id;
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile;
  const phone_country_code = req.body.phone_country_code || req.body.country_code || "+91";

  if (!user_id && !rawPhone) {
    return res.status(400).json({
      success: false,
      message: "either user_id or phone_number is required",
    });
  }

  let cleanPhone = rawPhone ? String(rawPhone).trim() : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }

  try {
    const otp = generateOTP();
    const now = new Date();
    console.log(`\n========================================`);
    console.log(`[LOCAL DEV OTP] Signup OTP for ${cleanPhone || email}: >>> ${otp} <<<`);
    console.log(`========================================\n`);
    let targetPhone = cleanPhone;
    let targetCountryCode = phone_country_code;

    if (user_id) {
      const [[getuser]] = await db.query(
        `SELECT id, phone_number, phone_country_code FROM users WHERE id = ?`,
        [user_id]
      );
      if (!getuser || !getuser.phone_number) {
        return res
          .status(200)
          .json({ success: false, message: "No phone number found for this user" });
      }
      targetPhone = getuser.phone_number;
      targetCountryCode = getuser.phone_country_code || phone_country_code || "+91";
    }

    const response = await sendMsg91Otp(targetPhone, otp, targetCountryCode);

    if (response && (response.type === "success" || response.message === "OTP sent successfully" || response.type !== "error")) {
      const phoneVariants = getPhoneVariants(targetPhone);
      await db.query(`UPDATE otp SET status = 1 WHERE phone_number IN (?) AND status = 0`, [phoneVariants]);
      await db.query(
        `INSERT INTO otp (user_id, phone_number, otp, created_at) VALUES (?, ?, ?, ?)`,
        [user_id || null, targetPhone, otp, now]
      );
    }

    return res
      .status(200)
      .json({ success: true, message: "OTP sent successfully" });
  } catch (error) {
    console.error("Error Sending Msg91 Otp:", error);
    next(error);
  }
};

const verifyEmailorMobileOtp = async (req, res, next) => {
  const rawEmail = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
  const rawPhone = req.body.phone_number || req.body.phone_no || req.body.phone || req.body.mobile || null;
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;

  if ((!rawEmail && !rawPhone) || !otp) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }

  let cleanPhone = rawPhone ? String(rawPhone).trim() : null;
  if (cleanPhone) {
    if (cleanPhone.startsWith("+91")) cleanPhone = cleanPhone.slice(3);
    else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
    else if (cleanPhone.startsWith("+")) cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
  }
  const phoneVariants = cleanPhone ? getPhoneVariants(cleanPhone) : [];

  try {
    let query = `SELECT * FROM otp WHERE status = 0 AND (otp = ? OR otp = ?)`;
    let params = [otp, parseInt(otp, 10) || 0];

    if (rawEmail && cleanPhone) {
      query += ` AND (email = ? OR phone_number IN (?))`;
      params.push(rawEmail, phoneVariants);
    } else if (rawEmail) {
      query += ` AND email = ?`;
      params.push(rawEmail);
    } else if (cleanPhone) {
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    }

    query += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await db.query(query, params);
    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }

    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [otpEntry.id]);

    return res
      .status(200)
      .json({ success: true, message: "OTP successfully Verified" });
  } catch (error) {
    console.error("Error verifying otp:", error);
    next(error);
  }
};

const sendreportOtp = async (req, res, next) => {
  const { report_id } = req.body;
  if (!report_id) {
    return res.status(400).json({
      success: false,
      message: "report_id is required",
    });
  }
  try {
    const otp = generateOTP();
    const now = new Date();
    console.log(`\n========================================`);
    console.log(`[LOCAL DEV OTP] Signup OTP for ${cleanPhone || email}: >>> ${otp} <<<`);
    console.log(`========================================\n`);

    const [[getuser]] = await db.query(
      `SELECT u.id, u.phone_number, u.phone_country_code FROM users u 
       LEFT JOIN user_reports ur ON u.id = ur.user_id WHERE ur.id = ?`,
      [report_id]
    );
    if (!getuser || !getuser.phone_number) {
      return res
        .status(200)
        .json({ success: false, message: "No phone number found for this user" });
    }

    const response = await sendMsg91Otp(getuser.phone_number, otp, getuser.phone_country_code || "+91");

    if (response && (response.type === "success" || response.message === "OTP sent successfully" || response.type !== "error")) {
      await db.query(
        `INSERT INTO otp (report_id, phone_number, otp, created_at) VALUES (?, ?, ?, ?)`,
        [report_id, getuser.phone_number, otp, now]
      );
    } else {
      return res
        .status(200)
        .json({ success: false, message: "OTP sending failed" });
    }
    return res
      .status(200)
      .json({ success: true, message: "OTP sent successfully" });
  } catch (error) {
    console.error("Error Sending Report Otp:", error);
    next(error);
  }
};

const verifyreportotp = async (req, res, next) => {
  const { report_id } = req.body;
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;

  if (!otp || !report_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }
  try {
    const [[getuser]] = await db.query(
      `SELECT u.id, u.phone_number, u.phone_country_code FROM users u 
       LEFT JOIN user_reports ur ON u.id = ur.user_id WHERE ur.id = ?`,
      [report_id]
    );
    if (!getuser || !getuser.phone_number) {
      return res
        .status(200)
        .json({ success: false, message: "No phone number found for this user" });
    }
    const phoneVariants = getPhoneVariants(getuser.phone_number);

    let query = `SELECT * FROM otp WHERE (otp = ? OR otp = ?) AND report_id = ? AND status = 0`;
    let params = [otp, parseInt(otp, 10) || 0, report_id];

    if (phoneVariants.length > 0) {
      query += ` AND phone_number IN (?)`;
      params.push(phoneVariants);
    }
    query += ` ORDER BY id DESC LIMIT 1`;

    const [otpResult] = await db.query(query, params);
    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }
    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [otpEntry.id]);
    const branch_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    if (!branch_id) {
      return res.status(400).json({ message: "branch_id is required." });
    }
    const [[getmainclinic]] = await db.query(
      `SELECT id,clinic_id FROM clinics WHERE id=?`,
      [branch_id]
    );
    const [[main_clinic_id]] = await db.query(
      `SELECT id,clinic_id FROM clinics WHERE branch_id=?`,
      [getmainclinic.clinic_id]
    );
    const clinic_id = main_clinic_id.id;
    await db.query(
      `INSERT INTO reports_access(report_id,clinic_id,branch_id) VALUES(?,?,?)`,
      [report_id, clinic_id, branch_id]
    );
    return res
      .status(200)
      .json({ success: true, message: "OTP successfully Verified" });
  } catch (error) {
    console.error("Error verifying otp:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const sendOtpTousuperAdmins = async (req, res, next) => {
  try {
    const [users] = await db.query(
      `SELECT id, email, phone_number, alternate_phone_number ,phone_country_code
       FROM users 
       WHERE status = 0 AND delete_status = 0 AND role_id = 1 ${process.env.ENVIRONMENT == "dev" ? `AND phone_number='9392530619'` : ``}`
    );

    if (!users.length) {
      return res.status(404).json({ success: false, message: "No users found" });
    }

    const user_id = req.user.id;

    let totalresults = [];
    for (const user of users) {
      try {
        const otp = generateOTP();
        if (user.email && user.phone_number) {
          const result = await sendOtptomobileorphone({ user_id, email: user.email, phone: user.phone_number, otp, phone_country_code: user.phone_country_code });
          totalresults.push({ email: user.email, phone: user.phone_number, status: "sent", result });
        }
        else if (user.email) {
          const result = await sendOtptomobileorphone({ user_id, email: user.email, otp });
          totalresults.push({ email: user.email, status: "sent", result });
        } else if (user.phone_number) {
          const result = await sendOtptomobileorphone({ user_id, phone: user.phone_number, otp, phone_country_code: user.phone_country_code });
          totalresults.push({ phone: user.phone_number, status: "sent", result });
        }
        // if (!user.phone_number && user.alternate_phone_number) {
        //   const result = await sendOtptomobileorphone({ user_id, phone: user.alternate_phone_number, otp });
        //   smsResults.push({ phone: user.alternate_phone_number, status: "sent", result });
        // }
      } catch (err) {
        if (user.email) {
          emailResults.push({ email: user.email, status: "failed", error: err.message });
        } else {
          smsResults.push({ phone: user.phone_number || user.alternate_phone_number, status: "failed", error: err.message });
        }
      }
    }

    return res.status(200).json({
      success: true,
      totalresults,
    });
  } catch (error) {
    console.error("sendOtpToUsers Error:", error);
    // return res.status(500).json({ success: false, message: "Failed to send OTP" });
    next(error);
  }
};
const updateEmailOrPhoneSendOtp = async (req, res, next) => {
  const currentUser = req.user;
  if (!currentUser) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  try {
    const user_id = req.user.id;
    const [users] = await db.query(
      `SELECT id, email, phone_number, alternate_phone_number, phone_country_code
       FROM users 
       WHERE id=?`, [user_id]
    );

    if (!users.length) {
      return res.status(404).json({ success: false, message: "No users found" });
    }

    const dbUser = users[0];

    // Prioritize new email/phone provided in request body from profile update
    const emailToSend = req.body.email ? String(req.body.email).trim() : dbUser.email;
    const phoneToSend = req.body.phone_number ? String(req.body.phone_number).trim() : dbUser.phone_number;
    const countryCodeToSend = req.body.phone_country_code || dbUser.phone_country_code || "+91";

    const otp = generateOTP();
    let totalresults = [];

    if (emailToSend && phoneToSend) {
      const result = await sendOtptomobileorphone({
        user_id,
        email: emailToSend,
        phone: phoneToSend,
        otp,
        phone_country_code: countryCodeToSend
      });
      totalresults.push({ email: emailToSend, phone: phoneToSend, status: "sent", result });
    } else if (emailToSend) {
      const result = await sendOtptomobileorphone({
        user_id,
        email: emailToSend,
        otp
      });
      totalresults.push({ email: emailToSend, status: "sent", result });
    } else if (phoneToSend) {
      const result = await sendOtptomobileorphone({
        user_id,
        phone: phoneToSend,
        otp,
        phone_country_code: countryCodeToSend
      });
      totalresults.push({ phone: phoneToSend, status: "sent", result });
    }

    return res.status(200).json({
      success: true,
      totalresults,
    });
  } catch (error) {
    console.error("sendOtpToUsers Error:", error);
    next(error);
  }
};
const verifyupdateEmailOrPhoneOtp = async (req, res, next) => {
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;

  if (!otp) {
    return res.status(400).json({ success: false, message: "Missing OTP" });
  }

  try {
    const user_id = req.user.id;
    let query = `SELECT * FROM otp WHERE (otp = ? OR otp = ?) AND status = 0 AND user_id = ? ORDER BY id DESC LIMIT 1`;
    let params = [otp, parseInt(otp, 10) || 0, user_id];
    const [otpResult] = await db.query(query, params);
    if (otpResult.length === 0) {
      return res
        .status(400)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(200)
        .json({ success: false, message: "OTP has expired. Please request a new one." });
    }
    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [otpEntry.id]);
    return res
      .status(200)
      .json({
        success: true, message: "OTP successfully Verified",
      });
  } catch (error) {
    console.error("Error verifying update OTP:", error);
    next(error);
  }
};

const sendOtptomobileorphone = async ({ user_id, email, phone, otp, phone_country_code = "+91" }) => {
  try {
    const now = new Date();

    await db.query(
      `INSERT INTO otp (user_id, email, phone_number, otp, created_at) VALUES (?, ?, ?, ?, ?)`,
      [user_id, email || null, phone || null, otp, now]
    );

    if (email) {
      try {
        await sendEmail({
          to: email,
          subject: "Your OTP Code – ATIDI NRI CARE",
          htmlContent: `
            <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
              <p>Hello,</p>
              <p>Your One-Time Password (OTP) is:</p>
              <h2 style="color: #007BFF;">${otp}</h2>
              <p>
                 Do not share this OTP with anyone. <strong>ATIDI NRI CARE</strong> 
                will never ask you for your OTP via phone, email, or any other means.
              </p>
              <p>If you did not request this code, please ignore this email or contact support immediately.</p>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER || '+91-XXXXXXXXXX'}<br>
              <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL || 'support@atidinricare.com'}">${process.env.BREVO_SUPPORT_EMAIL || 'support@atidinricare.com'}</a></p>
              <p>Stay Secure,<br></p>
              <p>Regards,</p>
              <p>Team,</p>
              <p><strong>${process.env.BREVO_TEMPLATE_NAME || 'ATIDI NRI CARE'}</strong></p>
            </div>
          `,
        });
      } catch (e) {
        console.error("sendOtptomobileorphone Email Error:", e.message);
      }
    }

    if (phone) {
      try {
        await sendMsg91Otp(phone, otp, phone_country_code);
      } catch (e) {
        console.error("sendOtptomobileorphone SMS Error:", e.message);
      }
    }

    return {
      success: true,
    };
  } catch (error) {
    console.error("OTP Service Error:", error);
    throw error;
  }
};

const verifysuperadminsOtp = async (req, res, next) => {
  const otp = req.body.otp !== undefined && req.body.otp !== null ? String(req.body.otp).trim() : null;

  if (!otp) {
    return res.status(400).json({ success: false, message: "Missing OTP" });
  }

  try {
    const [users] = await db.query(
      `SELECT id, email, phone_number, alternate_phone_number 
       FROM users 
       WHERE status = 0 AND delete_status = 0 AND role_id = 1`,
      []
    );
    if (!users.length) {
      return res.status(404).json({ success: false, message: "No super admin users found" });
    }

    let phone_numbers = [];
    let emails = [];
    const user_id = req.user.id;
    for (const user of users) {
      if (user.email) emails.push(user.email);
      if (user.phone_number) phone_numbers.push(...getPhoneVariants(user.phone_number));
      if (user.alternate_phone_number)
        phone_numbers.push(...getPhoneVariants(user.alternate_phone_number));
    }
    let query = `SELECT * FROM otp WHERE (otp = ? OR otp = ?) AND status = 0 AND user_id = ? AND (phone_number IN (?) OR email IN (?)) ORDER BY id DESC LIMIT 1`;
    let params = [otp, parseInt(otp, 10) || 0, user_id, phone_numbers.length ? phone_numbers : [null], emails.length ? emails : [null]];
    const [otpResult] = await db.query(query, params);
    if (otpResult.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];
    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(200)
        .json({ success: false, message: "OTP has expired. Please request a new one." });
    }
    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [otpEntry.id]);

    let getuserquery = `SELECT id
       FROM users 
       WHERE status = 0 AND delete_status = 0 AND role_id = 1`;
    let qparams = [];
    if (otpResult[0].phone_number) {
      getuserquery += ` AND phone_number = ?`;
      qparams.push(otpResult[0].phone_number);
    }
    if (otpResult[0].email) {
      getuserquery += ` AND email = ?`;
      qparams.push(otpResult[0].email);
    }
    const [getuser] = await db.query(getuserquery, qparams);
    return res
      .status(200)
      .json({
        success: true,
        message: "OTP successfully Verified",
        approved_by: getuser && getuser.length > 0 ? getuser[0].id : null,
      });
  } catch (error) {
    console.error("Error verifying superadmin OTP:", error);
    next(error);
  }
};

const verifyuserdata = async (req, res, next) => {
  let user_id;
  if (req.user.role_id === 7) {
    user_id = req.user.id;
  }
  else {
    user_id = req.body?.user_id;
  }
  if (!user_id) {
    return res.status(400).json({ success: true, message: "user_id required" })
  }
  try {
    const [[getuser]] = await db.query(`SELECT * FROM users WHERE id = ?`, [user_id]);
    if (!getuser.email || !getuser.phone_number || !getuser.full_name || !getuser.dob || !getuser.gender
      || !getuser.origin_country || !getuser.country
    ) {
      return res.status(200).json({ success: false, message: "missing profile details please update" })
    }
    return res
      .status(200)
      .json({
        success: true, message: "user verified successfully",
      });
  } catch (error) {
    console.error("Error verifying user data:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const createPermission = async (req, res, next) => {
  const { user_id, role_id, permissions } = req.body;
  if (!user_id || !Array.isArray(permissions) || permissions.length === 0) {
    return res.status(400).json({
      success: false,
      message: "role_id and permissions array are required"
    });
  }

  try {
    const insertPromises = permissions.map(async (p) => {
      const fields = ['user_id', 'role_id', 'module_name'];
      const values = [user_id, role_id || null, p.module_name];

      if (p.can_view !== undefined) { fields.push('can_view'); values.push(p.can_view); }
      if (p.can_edit !== undefined) { fields.push('can_edit'); values.push(p.can_edit); }
      if (p.can_add !== undefined) { fields.push('can_add'); values.push(p.can_add); }
      if (p.can_delete !== undefined) { fields.push('can_delete'); values.push(p.can_delete); }
      if (p.can_download !== undefined) { fields.push('can_download'); values.push(p.can_download); }
      if (p.can_activate_deactivate !== undefined) { fields.push('can_activate_deactivate'); values.push(p.can_activate_deactivate); }

      const placeholders = fields.map(() => '?').join(',');
      const sql = `INSERT INTO role_module_permissions (${fields.join(',')}) VALUES (${placeholders})`;

      await db.query(sql, values);
    });

    await Promise.all(insertPromises);

    return res.status(201).json({ success: true, message: "Permissions added successfully" });
  } catch (error) {
    console.error("Error adding permissions:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};
const fetchSettings = async (req, res, next) => {

  try {
    const data = {
      "1": {
        "type": "googleApiKey",
        "description": process.env.GOOGLE_API_KEY
      },
      "2": {
        "type": "image_base_url",
        "description": process.env.IMAGE_BASE_URL
      },
      "3": {
        "type": "CASHFREE_APP_ID",
        "description": process.env.CASHFREE_APP_ID
      },
      "4": {
        "type": "CASHFREE_SECRET_KEY",
        "description": process.env.CASHFREE_SECRET_KEY
      }
    };

    return res.status(200).json({ ...data });
  } catch (error) {
    console.error("Error Fetching Settings:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};
const checkemailormobileexists = async (req, res) => {
  try {
    const currentUser = req.user;
    const { type, value, phone_country_code = "+91", email, phone_number } = req.body;
    const user_id = currentUser?.id;
    const role_id = currentUser?.role_id;

    if (!currentUser) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized"
      });
    }

    const roleCondition = role_id ? "AND role_id = ?" : "";
    const roleParam = role_id ? [role_id] : [];

    if (email && phone_number) {
      const [rows] = await db.query(
        `
        SELECT 
          CASE 
            WHEN email = ? THEN 'email'
            WHEN phone_number = ? AND phone_country_code = ? THEN 'phone'
          END AS conflict
        FROM users
        WHERE id != ? AND
          delete_status = 0
          ${roleCondition}
          AND (relation != 'others' OR relation IS NULL)
          AND (
            email = ?
            OR (phone_number = ? AND phone_country_code = ?)
          )
        LIMIT 1
        `,
        [
          email,
          phone_number,
          phone_country_code,
          user_id,
          ...roleParam,
          email,
          phone_number,
          phone_country_code
        ]
      );
      if (rows.length > 0) {
        return res.status(200).json({
          success: false,
          message: `${rows[0].conflict === 'email' ? 'Email' : 'Phone number'} already exists`,
        });
      }
      return res.status(200).json({
        success: true,
        message: `no email or phone number exists`,
      });
    } else if (phone_number) {
      const [rows] = await db.query(
        `
        SELECT id FROM users
        WHERE id != ? AND
          delete_status = 0
          ${roleCondition}
          AND (relation != 'others' OR relation IS NULL)
          AND phone_number = ? AND phone_country_code = ?
        LIMIT 1
        `,
        [user_id, ...roleParam, phone_number, phone_country_code]
      );
      if (rows.length > 0) {
        return res.status(200).json({
          success: false,
          message: `Phone number already exists`,
        });
      }
      return res.status(200).json({
        success: true,
        message: `Phone number available`,
      });
    } else if (email) {
      const [rows] = await db.query(
        `
        SELECT id FROM users
        WHERE id != ? AND
          delete_status = 0
          ${roleCondition}
          AND (relation != 'others' OR relation IS NULL)
          AND email = ?
        LIMIT 1
        `,
        [user_id, ...roleParam, email]
      );
      if (rows.length > 0) {
        return res.status(200).json({
          success: false,
          message: `Email already exists`,
        });
      }
      return res.status(200).json({
        success: true,
        message: `Email available`,
      });
    }
    if (!type || !value) {
      return res.status(400).json({
        success: false,
        message: "type and value required"
      });
    }

    const allowedTypes = ['email', 'phone_number'];
    if (!allowedTypes.includes(type)) {
      return res.status(400).json({
        success: false,
        message: "Invalid type"
      });
    }

    // Get parent if exists
    const [parentRows] = await db.query(
      `SELECT parent_id FROM relations WHERE child_id = ?`,
      [user_id]
    );

    let sql = `
      SELECT id
      FROM users
      WHERE 
         delete_status = 0
        ${roleCondition}
        AND (relation != 'others' OR relation IS NULL)
    `;

    const params = [...roleParam];

    if (type === 'email') {
      sql += ` AND email = ?`;
      params.push(value);
    } else {
      sql += ` AND phone_number = ? AND phone_country_code = ?`;
      params.push(value, phone_country_code);
    }

    if (parentRows.length > 0) {
      sql += ` AND id NOT IN (?)`;
      params.push(parentRows[0].parent_id);
    }
    // else {
    //   sql += ` AND id != ?`;
    //   params.push(user_id);
    // }

    sql += ` LIMIT 1`;

    const [existing] = await db.query(sql, params);
    if (existing.length > 0 && existing[0].id === user_id) {
      return res.status(200).json({
        success: false,
        message: `${type == "phone_number" ? "Phone Number" : "Email"} is same as before`
      });
    }
    if (existing.length > 0) {
      return res.status(200).json({
        success: false,
        message: `${type == "phone_number" ? "Phone Number" : "Email"} already exists`
      });
    }

    return res.status(200).json({
      success: true,
      message: `${type == "phone_number" ? "Phone Number" : "Email"} available`
    });

  } catch (error) {
    console.error("verify email or mobile number Error:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error"
    });
  }
};



const checkDoctorExists = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (!currentUser) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const email = req.body.email ? String(req.body.email).trim().toLowerCase() : null;
    const phone_number = req.body.phone_number ? String(req.body.phone_number).trim() : null;
    const branch_id = req.body.clinic_id || req.body.branch_id || currentUser.branch_id;

    if (!email && !phone_number) {
      return res.status(200).json({ success: true, exists: false });
    }

    const conditions = [];
    const params = [];

    if (email) {
      conditions.push("u.email = ?");
      params.push(email);
    }
    if (phone_number) {
      conditions.push("u.phone_number = ?");
      params.push(phone_number);
    }

    const [rows] = await db.query(
      `SELECT u.id, u.full_name, u.email, u.phone_number, u.phone_country_code, 
              u.gender, u.dob, u.profile, d.designation, d.bio, d.reg_no, d.branch_id, c.clinic_name
       FROM users u
       LEFT JOIN doctors d ON d.user_id = u.id
       LEFT JOIN clinics c ON c.id = d.branch_id
       WHERE (u.relation != 'others' OR u.relation IS NULL)
         AND u.delete_status = 0
         AND (${conditions.join(" OR ")})
       ORDER BY u.id DESC`,
      params
    );

    if (rows.length === 0) {
      return res.status(200).json({ success: true, exists: false });
    }

    const inCurrentClinic = rows.some(r => branch_id && r.branch_id == branch_id);
    const doctorData = rows.find(r => r.designation || r.branch_id) || rows[0];

    return res.status(200).json({
      success: true,
      exists: true,
      inCurrentClinic,
      message: inCurrentClinic
        ? "Doctor with this email or phone is already added to this clinic"
        : "Doctor exists in another clinic",
      data: {
        id: doctorData.id,
        full_name: doctorData.full_name,
        email: doctorData.email,
        phone_number: doctorData.phone_number,
        phone_country_code: doctorData.phone_country_code || "+91",
        designation: doctorData.designation || "",
        bio: doctorData.bio || "",
        reg_no: doctorData.reg_no || "",
        profile: doctorData.profile || null,
        gender: doctorData.gender || null
      }
    });
  } catch (error) {
    console.error("checkDoctorExists error:", error);
    next(error);
  }
};

const getSupervisorPhone = () => String(process.env.SUPERVISOR_PAGE_ACCESS_PHONE || "8801466582").trim();

const sendPageAccessOtp = async (req, res, next) => {
  try {
    const user = req.user;
    if (!user) {
      return res.status(401).json({ success: false, message: "Unauthorized" });
    }

    const supervisorPhone = getSupervisorPhone();
    const otp = generateOTP();
    console.log(`\n======================================================`);
    console.log(`>> [SUPERVISOR PAGE ACCESS OTP] Generated OTP: ${otp}`);
    console.log(`>> Dispatching real SMS via MSG91 to: +91 ${supervisorPhone}`);
    console.log(`======================================================\n`);

    // Inactivate any previous active OTPs for this phone
    await db.query(
      `UPDATE otp SET status = 1 WHERE (phone_number = ? OR phone_number = ? OR phone_number = ?) AND status = 0`,
      [supervisorPhone, `+91${supervisorPhone}`, `91${supervisorPhone}`]
    );

    // Save newly generated OTP in database using valid columns
    await db.query(
      `INSERT INTO otp (user_id, email, phone_number, otp, status, created_at)
       VALUES (?, ?, ?, ?, 0, NOW())`,
      [user.id, user.email || null, supervisorPhone, otp]
    );

    // Send real SMS via MSG91
    try {
      await sendMsg91Otp(supervisorPhone, otp, "+91");
      console.log(`>> [MSG91 SUCCESS] Real SMS successfully delivered to MSG91 for +91 ${supervisorPhone}`);
    } catch (smsErr) {
      console.error("MSG91 SMS dispatch error:", smsErr.message || smsErr);
    }

    return res.status(200).json({
      success: true,
      message: `Supervisor verification OTP sent to +91 ${supervisorPhone}`
    });
  } catch (error) {
    console.error("sendPageAccessOtp error:", error);
    return res.status(500).json({ success: false, message: "Failed to dispatch supervisor OTP: " + (error.message || error) });
  }
};

const verifyPageAccessOtp = async (req, res, next) => {
  try {
    const { otp } = req.body;
    if (!otp) {
      return res.status(400).json({ success: false, message: "OTP is required" });
    }

    const supervisorPhone = getSupervisorPhone();

    const [rows] = await db.query(
      `SELECT * FROM otp 
       WHERE (phone_number = ? OR phone_number = ? OR phone_number = ?) 
         AND otp = ? AND status = 0 
         AND created_at >= NOW() - INTERVAL 10 MINUTE 
       ORDER BY id DESC LIMIT 1`,
      [supervisorPhone, `+91${supervisorPhone}`, `91${supervisorPhone}`, String(otp).trim()]
    );

    if (!rows || rows.length === 0) {
      return res.status(400).json({ success: false, message: "Invalid or expired OTP" });
    }

    // Mark as used
    await db.query(`UPDATE otp SET status = 1 WHERE id = ?`, [rows[0].id]);

    const token = jwt.sign(
      {
        user_id: req.user?.id,
        role_id: req.user?.role_id,
        purpose: "supervisor_page_access",
        verified: true,
      },
      process.env.JWT_SECRET || "atidi_secret",
      { expiresIn: "24h" }
    );

    console.log(`>> [SUPERVISOR PAGE ACCESS] Verified successfully for user ID ${req.user?.id}`);

    return res.status(200).json({
      success: true,
      token,
      message: "Supervisor access verified successfully"
    });
  } catch (error) {
    console.error("verifyPageAccessOtp error:", error);
    return res.status(500).json({ success: false, message: "Failed to verify OTP: " + (error.message || error) });
  }
};

module.exports = {
  generateAndStoreAuthToken,
  registerSendOTP,
  verifyOtp,
  verifyOtpAndRegisterUser,
  RegisterUser,
  updatePassword,
  changePasswordByUser,
  updateUserDetails,
  addRelatedUser,
  getPatientById,
  activateRelatedUser,
  addOrUpdateDoctor,
  getDoctors,
  getDoctorById,
  getReceptionistById,
  getPatientsByAppointment,
  patientLoginWithOtp,
  selectPatientRelation,
  verifyPatientLogin,
  logoutCurrentDevice,
  getStatsSummary,
  superadminorAgentLogin,
  Login,
  getBranchesforLogin,
  getPatientRelations,
  deletePatientRelation,
  getUserById,
  downloadFile,
  statuschange,
  verifyemailandsendotp,
  verifyemailandotp,
  changePassword,
  changePasswordWithCurrentPassword,
  getPasswordStatus,
  changePasswordBySuperAdmin,
  sendNotificationn,
  insertFcmToken,
  sendMsg9Otp,
  verifyEmailorMobileOtp,
  sendreportOtp,
  verifyreportotp,
  sendOtpTousuperAdmins,
  verifysuperadminsOtp,
  verifyuserdata,
  updateEmailOrPhoneSendOtp,
  verifyupdateEmailOrPhoneOtp,
  fetchSettings,
  checkemailormobileexists,
  checkDoctorExists,
  sendPageAccessOtp,
  verifyPageAccessOtp
};
