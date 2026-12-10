const db = require('../../db');

const createSettlementsTable = async () => {
  const query = `CREATE TABLE IF NOT EXISTS settlements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    payment_id VARCHAR(255) NOT NULL,
    clinic_id INT NOT NULL,
    amount DECIMAL(10,2) NOT NULL,        
    status ENUM('pending','processing','paid','failed','cancelled') DEFAULT 'pending',
    rp_payout_id VARCHAR(255),
    fund_account_id VARCHAR(100),
    currency VARCHAR(10) DEFAULT 'INR',
    fees DECIMAL(10,2) DEFAULT 0.00,
    tax DECIMAL(10,2) DEFAULT 0.00,
    rp_payout_status VARCHAR(100),
    rp_utr VARCHAR(255),
    rp_mode VARCHAR(20),
    reference_id TEXT,
    status_description VARCHAR(400),
    created_time BIGINT UNSIGNED NULL,
    account_number VARCHAR(50),
    ifsc_code VARCHAR(25),
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uniq_payment_clinic (payment_id)
  )`;

  try {
    await db.query(query);
    console.log('  settlements table created or already exists');
  } catch (err) {
    console.error('  Error creating settlements table:', err);
  }
};

module.exports = { createSettlementsTable };
