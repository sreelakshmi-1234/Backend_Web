const db = require('../../db');

const createOtpTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS otp (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id VARCHAR(10),
      email VARCHAR(50)   NULL,
      phone_number VARCHAR(20)  NULL,
      otp INT NOT NULL,
      status TINYINT(1) DEFAULT 0,
      report_id INT NULL,
      clinic_id INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  otp table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating otp table:", err);
  }
};

module.exports = { createOtpTable };
