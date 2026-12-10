const db = require('../../db');

const createClinicChiefComplaintsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS clinic_chief_complaints (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    main_catalog_id INT NULL,
    chief_name VARCHAR(160) NOT NULL,
    clinic_id INT NULL,
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_by INT DEFAULT 0,
    updated_by INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  clinic_chief_complaints table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating clinic_chief_complaints table:", err);
      }
  };
  
  module.exports = { createClinicChiefComplaintsTable };
  