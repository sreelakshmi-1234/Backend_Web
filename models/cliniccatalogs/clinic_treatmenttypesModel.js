const db = require('../../db');

const createClinicTreatmentTypesTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS clinic_treatment_types (
    id INT AUTO_INCREMENT PRIMARY KEY,
    main_catalog_id INT NULL,
    clinic_id INT NULL,
    treatment_name VARCHAR(225) NOT NULL,
    price DECIMAL(9,2), 
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_by INT DEFAULT 0,
    updated_by INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  Clinic treatment_types table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Clinic treatment_types table:", err);
      }
  };
  
  module.exports = { createClinicTreatmentTypesTable };
  