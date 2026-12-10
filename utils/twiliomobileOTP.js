require('dotenv').config();
const twilio = require('twilio');

const client = twilio(
  process.env.TWILIO_ACCOUNT_SID,
  process.env.TWILIO_AUTH_TOKEN
);


async function sendOtp(otp, message, mobileNumber) {
  const finalMessage = `${message} Your OTP is: ${otp}`;

  try {
    await client.messages.create({
      body: finalMessage,
      from: process.env.TWILIO_PHONE_NUMBER,
      to: mobileNumber,
    });

    console.log(`  OTP sent to ${mobileNumber}`);
    return true;
  } catch (error) {
    console.error(`  Failed to send OTP to ${mobileNumber}: ${error.message}`);
    return false;
  }
}

module.exports = sendOtp;
