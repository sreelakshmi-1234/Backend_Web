const db = require('../../db');

const createClinicMedicationsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS clinic_medications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  main_catalog_id INT NULL,
  clinic_id INT NULL,
  medication_name VARCHAR(100) NOT NULL,
  status TINYINT DEFAULT 0,
  delete_status INT DEFAULT 0,
  created_by INT DEFAULT 0,
  price DECIMAL(9,2),
  updated_by INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  clinic_medications table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating clinic_medications table:", err);
      }
};
  
  module.exports = { createClinicMedicationsTable };
  