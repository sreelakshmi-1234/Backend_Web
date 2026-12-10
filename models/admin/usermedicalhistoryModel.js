const db = require('../../db');

const createUserMedicalHistory = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS user_medicalhistory (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    user_id INT NULL,
    medical_history INT NULL,
    delete_status INT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  user_medicalhistory table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating user_medicalhistory table:", err);
      }
  };
  
  module.exports = { createUserMedicalHistory };
  