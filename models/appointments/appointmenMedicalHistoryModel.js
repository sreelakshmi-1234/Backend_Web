const db = require('../../db');

const createAppointmentMedicalHistory = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS appointment_medicalhistory (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    appointment_id INT NULL,
    medical_history INT NULL,
    delete_status INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;

    try {
        await db.query(query);
        console.log("  user_medicalhistory table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating appointment_medicalhistory table:", err);
      }
  };
  
  module.exports = { createAppointmentMedicalHistory };
  