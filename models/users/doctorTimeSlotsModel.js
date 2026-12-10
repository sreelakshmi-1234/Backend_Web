const db = require('../../db');

const createDoctorSlotDurationsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS doctor_slot_durations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clinic_id INT NOT NULL,
      branch_id INT DEFAULT NULL,
      doctor_id INT NOT NULL,
       description TEXT,
      duration_time INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  doctor_slot_durations table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating doctor_slot_durations table:", err);
  }
};

module.exports = { createDoctorSlotDurationsTable };
