const db = require('../../db');

const createClinicMedicalHistoryOptionsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS clinic_medical_history_options (
    id INT AUTO_INCREMENT PRIMARY KEY,
    main_catalog_id INT NULL, 
    clinic_id INT NULL,
    name VARCHAR(160) NOT NULL, 
    status INT DEFAULT 0,
    delete_status INT DEFAULT 0,
    severity_status  INT DEFAULT 0,
    created_by INT DEFAULT 0,
    updated_by INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  clinic_medical_history_options table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating clinic_medical_history_options table:", err);
      }
  };
  
  module.exports = { createClinicMedicalHistoryOptionsTable };
  