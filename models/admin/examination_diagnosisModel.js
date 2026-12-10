const db = require('../../db');

const createExaminationDiagnosisTable = async () => {
    const query = `
    CREATE TABLE IF NOT EXISTS examination_diagnosis (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    examination_id VARCHAR(50) NULL,
    tooth_id JSON NULL,
    diagnosis_id JSON NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  examinations diagnosis table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating examinations diagnosis table:", err);
      }
  };
  
  module.exports = { createExaminationDiagnosisTable };
  