const db = require('../../db');

const createBillItemsTable = async () => {
    const query = `
     CREATE TABLE IF NOT EXISTS bill_items (
   id INT AUTO_INCREMENT PRIMARY KEY,
  bill_id INT NOT NULL,
  item_id INT NOT NULL,
  item_name VARCHAR(255),
  amount DECIMAL(10,2) NOT NULL,
  paid_amount DECIMAL(10,2) DEFAULT 0,
  due_amount DECIMAL(10,2) GENERATED ALWAYS AS (amount - paid_amount) STORED,
  status ENUM('unpaid','partially_paid','paid') DEFAULT 'unpaid',
  item_type ENUM('treatment','medication') DEFAULT 'treatment',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;
  
    try {
        await db.query(query);
        console.log("  bill_items table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating bill_items table:", err);
      }
  };
  
  module.exports = { createBillItemsTable };