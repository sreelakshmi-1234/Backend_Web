const db = require('../../db');

const createBillsTable = async () => {
    const query = `
     CREATE TABLE IF NOT EXISTS bills (
  id INT AUTO_INCREMENT PRIMARY KEY,
  bill_id VARCHAR(20),
  user_id INT  NULL,
  created_by INT NULL,
  clinic_id INT NULL,
  appointment_id INT NULL,
  patient_name VARCHAR(100) NULL,
  amount DECIMAL(10,2) DEFAULT 0,
  total_amount DECIMAL(10,2) DEFAULT 0,
  paid_amount DECIMAL(10,2) DEFAULT 0,
  discount DECIMAL(10,2) DEFAULT 0,
  discount_type ENUM('amount','percentage') DEFAULT 'amount',
  due_amount DECIMAL(10,2) GENERATED ALWAYS AS (total_amount - paid_amount) STORED,
  status ENUM('unpaid','partially_paid','paid') DEFAULT 'unpaid',
  item_type ENUM('treatment','medication') DEFAULT 'treatment',
  commission_percent DECIMAL(5,2) DEFAULT 0,
  super_admin_share DECIMAL(10,2)  NULL, 
  clinic_share DECIMAL(10,2)  NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
`;
  
    try {
        await db.query(query);
        const [cols] = await db.query(`SHOW COLUMNS FROM bills LIKE 'linked_appointment_ids'`);
        if (cols.length === 0) {
          await db.query(`ALTER TABLE bills ADD COLUMN linked_appointment_ids TEXT NULL`);
        }
        console.log("  bills table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Bills table:", err);
      }
  };
  
  module.exports = { createBillsTable };