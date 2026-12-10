const { randomInt } = require("crypto");

// Keep the four-digit contract while using cryptographically secure randomness.
function generateOTP() {
  return randomInt(1000, 10000).toString();
}

module.exports = generateOTP;
