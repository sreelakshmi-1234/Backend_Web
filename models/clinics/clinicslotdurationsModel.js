const db = require('../../db');

const createClinicSlotDurationsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS clinic_slot_durations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clinic_id INT NOT NULL,
       description TEXT,
      duration_time INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  Clinic_slot_durations table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Clinic_slot_durations table:", err);
  }
};

module.exports = { createClinicSlotDurationsTable };
