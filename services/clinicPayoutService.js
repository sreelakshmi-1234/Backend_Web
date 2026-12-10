const Razorpay = require("razorpay");

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID,
  key_secret: process.env.RAZORPAY_KEY_SECRET,
});

const createOrder = async (amount, currency = "INR", receipt) => {
  return await razorpay.orders.create({
    amount: amount * 100, // Razorpay takes paise
    currency,
    receipt,
  });
};

const fetchPayment = async (paymentId) => {
  return await razorpay.payments.fetch(paymentId);
};

module.exports = { createOrder, fetchPayment };
