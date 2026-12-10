const db = require('../../db');

const createScheduleTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS schedule_slots (
      id INT AUTO_INCREMENT PRIMARY KEY,
      doctor_id VARCHAR(20) NOT NULL,
      clinic_id INT,
      branch_id INT,
      week_name VARCHAR(25),
      start_time TIME,
      end_time TIME,
      break_start_time TIME,
      break_end_time TIME ,
      status TINYINT(1) DEFAULT 1,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;
  try {
    await db.query(query);
    console.log("  Doctor Schedule table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Doctor Schedule table:", err);
  }
};

module.exports = { createScheduleTable };
