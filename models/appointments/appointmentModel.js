const db = require('../../db');

const createAppointmentTable = async () => {
  const query = `
   CREATE TABLE IF NOT EXISTS appointments (
   id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id VARCHAR(20) NOT NULL UNIQUE ,
  clinic_id INT NOT NULL,
  branch_id INT NOT NULL,
  user_id INT  NULL,
  doctor_id INT NULL,
  appointment_date DATE  NULL,
  appointment_time_slot VARCHAR(50) NULL,
  apt_unix BIGINT UNSIGNED NULL,
  appointment_type VARCHAR(50),
  chief_complaints JSON,
  email VARCHAR(50),
  phone_number VARCHAR(20),
  diagnosis_id INT ,
  treatment VARCHAR(200),
  reason_to_visit VARCHAR(255),
  other_chief_complaints VARCHAR(255) NULL,
  other_medical_history VARCHAR(255) NULL,
  status TINYINT DEFAULT 0 COMMENT '0: pending, 1: completed, 2: rescheduled',
  checked_in_status TINYINT DEFAULT 0 COMMENT '0: pending, 1: check_in, 2: engaged',
  follow_up_status INT NULL DEFAULT 0 COMMENT '0: no_follow_ups, 1:Has_followups, 2:is_a_follow_up', 
  follow_up_count INT DEFAULT 0,
  remaining_followup_count INT NULL,
  cancelled_by_id INT NULL,
  cancelled_by VARCHAR(50) NULL, 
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

module.exports = { createAppointmentTable };
