const Razorpay = require("razorpay");
require('dotenv').config();
const axios = require("axios");
const razorpayX = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

// Create Fund Account for clinic
const createFundAccount = async (contact_id, bank_details) => {
  return await razorpayX.fundAccount.create({
    contact_id,
    account_type: "bank_account",
    bank_account: {
      name: bank_details.bank_account_name,
      ifsc: bank_details.bank_ifsc,
      account_number: bank_details.bank_account_number,
    },
  });
};

// Send payout
// const sendPayout = async (fund_account_id, amount) => {
//   return await razorpayX.payouts.create({
//     account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER, // Super Admin's RazorpayX account
//     fund_account_id,
//     amount: amount * 100,
//     currency: "INR",
//     mode: "IMPS",
//     purpose: "payout",
//   });
// };

//send payout

const sendPayout = async (fund_account_id, amount) => {
  try {
    const resp = await axios.post(
      "https://api.razorpay.com/v1/payouts",
      {
        account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
        fund_account_id: fund_account_id,
        amount: amount * 100,
        currency: "INR",
        mode: "IMPS",
        purpose: "payout",
        queue_if_low_balance: true,
        narration: "Clinic Settlement",
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
    return resp.data;
  } catch (err) {
    console.error("  Payout Error Details:", err.response?.data || err.message);
    throw err;
  }
};


module.exports = { createFundAccount, sendPayout };
