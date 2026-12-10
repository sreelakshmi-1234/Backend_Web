const db = require('../../db');

const createFollowupTreatmentsTable = async () => {
  const query = `
   CREATE TABLE IF NOT EXISTS followup_treatments(
   id INT AUTO_INCREMENT PRIMARY KEY,
   treatment_id INT,
  follow_up_appointment_date DATE NOT NULL,
  appointment_id INT NULL,
  created_by_appointment_id INT NULL,
  doctor_id INT NOT NULL,
  status TINYINT(1) DEFAULT 0 COMMENT '0: pending, 1: appointment_booked, 2:noshow',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);`;
// follow_up_status ===0 no followups
//                     1 has followups
  try {
    await db.query(query);
    console.log("  followup_Treatments table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating followup table:", err);
  }
};

module.exports = { createFollowupTreatmentsTable };
