const db = require('../../db');

const createBillItemsPaymentsTable = async () => {
    const query = `
     CREATE TABLE IF NOT EXISTS bill_item_payments  (
id INT AUTO_INCREMENT PRIMARY KEY,
  bill_id INT NOT NULL,
  razorpay_payment_id VARCHAR(100) NOT NULL,
  payment_id VARCHAR(100),
  amount DECIMAL(10,2) NOT NULL,
  status ENUM('created','captured','failed','refunded') DEFAULT 'created',
  paid_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;
  
    try {
        await db.query(query);
        console.log("  bill_item_payments  table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating bill_item_payments table:", err);
      }
  };
  
  module.exports = { createBillItemsPaymentsTable };