const nodemailer = require('nodemailer');
require('dotenv').config();

// Create a transporter using your email service credentials
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER,
    pass: process.env.EMAIL_PASS?.replace(/\s+/g, ''),
  },
});

const sendEmail = async (to, subject, text, html = '') => {
  const emailsDisabled =
    process.env.ENABLE_EMAILS === 'false' ||
    (process.env.ENABLE_EMAILS !== 'true' &&
      process.env.ENABLE_NOTIFICATIONS === 'false');
  if (emailsDisabled) {
    console.log(`[DEV] Nodemailer email sending skipped via .env to: ${to} (Subject: "${subject}")`);
    return { response: 'dev-skipped' };
  }
  try {
    const mailOptions = {
      from: process.env.EMAIL_USER,
      to,
      subject,
      text,
      html,
    };

    const info = await transporter.sendMail(mailOptions);
    console.log('  Email sent:', info.response);
    return info;
  } catch (error) {
    console.error('  Error sending email:', error.message);
    throw new Error('Failed to send email');
  }
};

module.exports = sendEmail;
