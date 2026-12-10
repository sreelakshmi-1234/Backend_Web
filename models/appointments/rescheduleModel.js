const db = require('../../db');

const createAppointmentRescheduleTable = async () => {
  const query = `
   CREATE TABLE IF NOT EXISTS appointments_reschedule (
   id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT NOT NULL,
  branch_id INT NOT NULL,
  user_id INT NOT NULL,
  doctor_id INT NULL,
  status TINYINT DEFAULT 0 COMMENT '0: pending, 1: completed, 2: rescheduled',
  rescheduled_date DATE,
  rescheduled_time_slot VARCHAR(50),
  res_unix BIGINT UNSIGNED NULL,
  delete_status TINYINT(1) DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

  `;

  try {
    await db.query(query);
    console.log("  appointment table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating appointment table:", err);
  }
};

module.exports = { createAppointmentRescheduleTable };
