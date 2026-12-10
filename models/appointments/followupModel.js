const db = require('../../db');

const createFollowupTable = async () => {
  const query = `
   CREATE TABLE IF NOT EXISTS followup(
   id INT AUTO_INCREMENT PRIMARY KEY,
  main_appointment_id INT NULL,
  appointment_id INT NULL,
  created_by_appointment_id INT NULL,
  doctor_id INT NOT NULL,
  treatment_id INT,
  follow_up_appointment_date DATE NOT NULL,
  slot VARCHAR(20),
  status INT DEFAULT 0,
  appointment_status TINYINT(1) DEFAULT 0 COMMENT '0: pending, 4: appointment_booked,1:completed, 3:noshow',
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);`;

  try {
    await db.query(query);
    console.log("  followup table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating followup table:", err);
  }
};

module.exports = { createFollowupTable };
