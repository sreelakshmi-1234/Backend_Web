const db = require('../../db');

const createClinicBreakTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS clinic_breaks (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clinic_id INT,
      leave_date DATE,
      type VARCHAR(20) NULL,
      start_time TIME,
      end_time TIME,
      status TINYINT(1) DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;
  try {
    await db.query(query);
    console.log("  Clinic Breaks table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Clinic Breaks table:", err);
  }
};

module.exports = { createClinicBreakTable };
