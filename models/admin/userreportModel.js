const db = require('../../db');

const createUserReportsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS user_reports (
    id INT AUTO_INCREMENT PRIMARY KEY,
    title VARCHAR(50) NULL, 
    uploaded_by INT,
    uploaded_by_role_id INT,
    user_id INT NULL,
    clinic_id INT NULL,
    branch_id INT NULL,
    file_type VARCHAR(50) NULL,
    file_path TEXT,
    file_size FLOAT,
    doctor_id INT NULL,
    appointment_id INT NULL,
    delete_status INT NULL,
    visibility INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  user_reports table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating user_medicalhistory table:", err);
      }
  };
  
  module.exports = { createUserReportsTable };
  