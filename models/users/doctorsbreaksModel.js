const db = require('../../db');

const createDoctorBreakTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS doctor_breaks (
      id INT AUTO_INCREMENT PRIMARY KEY,
      doctor_id INT NULL,
      branch_id INT,
      clinic_id INT,
      schedule_id INT NULL,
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
    console.log("  Doctor Breaks table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Doctor Breaks table:", err);
  }
};

module.exports = { createDoctorBreakTable };
