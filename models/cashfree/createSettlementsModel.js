const db = require('../../db');

const createCashFreeSettlementsTable = async () => {
  const query = `CREATE TABLE IF NOT EXISTS cf_settlements (
    id INT AUTO_INCREMENT PRIMARY KEY,
    payment_id VARCHAR(255) NOT NULL,
    clinic_id INT NOT NULL,
    fund_source_id VARCHAR(40) NULL,
    amount DECIMAL(10,2) NOT NULL,        
    payout_status ENUM('RECEIVED','APPROVAL_PENDING','PENDING','SUCCESS','FAILED','REJECTED','REVERSED' ) DEFAULT 'RECEIVED',
    status_code VARCHAR(50) NULL,
    status_description TEXT NULL,
    payout_id VARCHAR(40),
    cf_payout_id VARCHAR(40),
    account_id VARCHAR(100),
    currency VARCHAR(10) DEFAULT 'INR',
    fees DECIMAL(7,2) DEFAULT 0.00,
    tax DECIMAL(7,2) DEFAULT 0.00,
    utr VARCHAR(255),
    mode VARCHAR(30),
    reference_id TEXT,
    account_number VARCHAR(50),
    ifsc_code VARCHAR(25),
    type ENUM('cashfree','razorpay') DEFAULT 'cashfree',
    initiated_on DATE NULL,
    updated_on DATE NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
  )`;

  try {
    await db.query(query);
    console.log('  settlements table created or already exists');
  } catch (err) {
    console.error('  Error creating settlements table:', err);
  }
};

module.exports = { createCashFreeSettlementsTable };
