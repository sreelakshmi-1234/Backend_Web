const db = require('../../db');

const createUserExaminationTable = async () => {
    const query = `
    CREATE TABLE IF NOT EXISTS user_examinations (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    user_id INT NULL, 
    appointment_id INT NULL,
    examination_id VARCHAR(50) NULL,
    doctor_id INT NULL,
    examination_name VARCHAR(100) NULL,
    branch_id INT NULL,
    tooth_id TEXT NULL,  
    diagnosis_id INT NULL,
    medical_history_id INT NULL,
    complaint_id INT NULL,
    observation VARCHAR(255) NULL,
    status INT NULL,
    delete_status INT NULL,
    selection_type VARCHAR(10),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  user_examinations table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating user_examinations table:", err);
      }
  };
  
  module.exports = { createUserExaminationTable };
  