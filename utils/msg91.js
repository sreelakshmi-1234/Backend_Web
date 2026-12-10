const axios = require('axios');
require('dotenv').config();
 
const sendMsg91Otp = async (phone_number, otp, phone_country_code) => {
  try {
    let cleanPhone = String(phone_number || "").trim();
    let cleanCode = String(phone_country_code || "91").trim().replace(/^\+/, "");
    // Strip leading '+' or country code from phone if already included in phone_number
    if (cleanPhone.startsWith("+91")) {
      cleanPhone = cleanPhone.slice(3);
    } else if (cleanPhone.startsWith("+")) {
      cleanPhone = cleanPhone.replace(/^\+\d{1,3}/, "");
    } else if (cleanPhone.startsWith("91") && cleanPhone.length > 10) {
      cleanPhone = cleanPhone.slice(2);
    }
    const mobile = `${cleanCode}${cleanPhone}`;

    const response = await axios.post('https://control.msg91.com/api/v5/otp', {
      mobile: mobile,
      otp: String(otp),
      sender: "ATDNRI",
      template_id: process.env.MSG91_TEMPLATE_ID,
      authkey: process.env.MSG91_AUTH_KEY
    }, {
      headers: {
        'authkey': process.env.MSG91_AUTH_KEY,
        'Content-Type': 'application/json'
      }
    });
    console.log("MSG91 OTP response for", mobile, ":", response.data);
    return response.data;
  } catch (error) {
    console.error('MSG91 OTP Send Error:', error.response?.data || error.message);
    throw new Error('Failed to send OTP');
  }
};
const sendMsg91SMS = async ({ phone, template_id, variables }) => {
  if (process.env.ENABLE_SMS === 'false' || (process.env.ENABLE_NOTIFICATIONS === 'false' && process.env.ENABLE_SMS !== 'true')) {
    console.log(`[DEV] MSG91 SMS skipped via .env to: ${phone}`);
    return { success: true, message: "SMS skipped via .env" };
  }
  try {
    let cleanPhone = String(phone || "").trim().replace(/[^\d]/g, "");
    if (cleanPhone.length === 10) {
      cleanPhone = `91${cleanPhone}`;
    }
    console.log("[MSG91 SMS Dispatch]", { template_id, phone: cleanPhone, variables });
    const response = await axios.post(
      "https://control.msg91.com/api/v5/flow/",
      {
        template_id,
        recipients: [
          {
            mobiles: cleanPhone, // format: 919XXXXXXXXX
            ...variables,   // dynamic template variables
          },
        ],
      },
      {
        headers: {
          authkey: process.env.MSG91_AUTH_KEY,
          "Content-Type": "application/json",
        },
      }
    );
    console.log("[MSG91 SMS Response]", response.data);
    return response.data;
  } catch (error) {
    console.error("MSG91 SMS Error:", error.response?.data || error.message);
  }
};

const sendCentralAlertSMS = async ({ title, body, type, type_id }) => {
  const alertPhone = process.env.CENTRAL_ALERT_PHONE_NUMBER || "919030991859";
  const templateId = process.env.MSG91_TEMPLATE_ID_CENTRAL_ALERT || process.env.MSG91_TEMPLATE_ID_ADMIN;

  if (!alertPhone) {
    return { success: false, message: "No CENTRAL_ALERT_PHONE_NUMBER configured in .env" };
  }

  if (process.env.ENABLE_SMS !== 'true') {
    console.log(`[DEV] Central alert SMS skipped via .env (ENABLE_SMS != true). Target: ${alertPhone}`);
    return { success: true, message: "Central SMS disabled via .env" };
  }

  if (!templateId) {
    console.warn("[MSG91] No template ID configured in .env. Skipping central SMS.");
    return { success: false, message: "No template ID configured" };
  }

  return await sendMsg91SMS({
    phone: alertPhone,
    template_id: templateId,
    variables: {
      title: String(title || "Alert"),
      body: String(body || "").slice(0, 150),
      type: String(type || "notification"),
      type_id: String(type_id || ""),
      var1: String(title || "Alert"),
      var2: String(body || "").slice(0, 150),
      name: "Admin",
      name1: String(title || "Alert"),
      name2: String(body || "").slice(0, 150),
      number: String(type_id || "1"),
      url: process.env.ADMIN_DASHBOARD_LINK || "app.atidinricare.com",
    },
  });
};

module.exports = { sendMsg91Otp, sendMsg91SMS, sendCentralAlertSMS };