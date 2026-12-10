const sendEmail = require('../services/emailservice'); // adjust path as needed

const sendOtpToUser = async (email, otp) => {
  const subject = 'Your OTP Code';
  const text = `Your OTP is ${otp}. It is valid for 5 minutes.`;
  const html = `<p>Your OTP is <b>${otp}</b>. It is valid for 5 minutes.</p>`;

  await sendEmail(email, subject, text, html);
};

module.exports = sendOtpToUser;