// brevoService.js
const SibApiV3Sdk = require('sib-api-v3-sdk');
require('dotenv').config()

// Configure Brevo client
const defaultClient = SibApiV3Sdk.ApiClient.instance;
const apiKey = defaultClient.authentications['api-key'];
apiKey.apiKey = process.env.BREVO_API_KEY || 'YOUR_BREVO_API_KEY';

const emailApi = new SibApiV3Sdk.TransactionalEmailsApi();
const smsApi = new SibApiV3Sdk.TransactionalSMSApi();

/**
 * Send a basic transactional email
 */
const sendEmail = async ({ to, subject, htmlContent, sender,attachments = []  }) => {
  if (process.env.ENABLE_NOTIFICATIONS === 'false' || process.env.ENABLE_EMAILS === 'false') {
    console.log(`[DEV] Email sending skipped via .env to: ${to} (Subject: "${subject}")`);
    return { success: true, messageId: "dev-mock-message-id" };
  }
  const emailPayload = {
    to: [{ email: to }],
    sender: sender || { email: 'atidinricare@gmail.com', name: 'atidinricare' },
    subject,
    htmlContent,
  };
//   Add attachments if provided
  if (attachments.length > 0) {
    emailPayload.attachment = attachments.map(att => ({
      name: att.name,
      content: att.content, // must be base64 string
    }));
  }
  try {
    const response = await emailApi.sendTransacEmail(emailPayload);
    return { success: true, messageId: response.messageId };
  } catch (err) {
    console.error('Brevo Email Error:', err.response?.body || err.message);
    return { success: false, error: err.response?.body || err.message };
  }
};

/**
 * Send an email using a Brevo dynamic template
 */
const sendTemplateEmail = async ({ to, templateId, params, sender }) => {
  if (process.env.ENABLE_NOTIFICATIONS === 'false' || process.env.ENABLE_EMAILS === 'false') {
    console.log(`[DEV] Template email sending skipped via .env to: ${to}`);
    return { success: true, messageId: "dev-mock-template-id" };
  }
  const emailPayload = {
    to: [{ email: to }],
    sender: sender || { email: 'atidinricare@gmail.com', name: 'atidinricare' },
    templateId,
    params,
  };

  try {
    const response = await emailApi.sendTransacEmail(emailPayload);
    return { success: true, messageId: response.messageId };
  } catch (err) {
    console.error('Brevo Template Email Error:', err.response?.body || err.message);
    return { success: false, error: err.response?.body || err.message };
  }
};

/**
 * Send SMS
 */
const sendSMS = async ({ to, content, sender }) => {
  const smsPayload = {
    sender: sender || 'YourBrand',
    recipient: to,
    content,
  };

  try {
    const response = await smsApi.sendTransacSms(smsPayload);
    return { success: true, response };
  } catch (err) {
    console.error('Brevo SMS Error:', err.response?.body || err.message);
    return { success: false, error: err.response?.body || err.message };
  }
};

module.exports = {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
};
