const db = require("../../db");

const createClinicDiagnosisTypeTable = async () => {
  const query = `
      CREATE TABLE IF NOT EXISTS clinic_diagnosis_type (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    main_catalog_id INT NULL,
    clinic_id INT NULL,
    diagnosis_name VARCHAR(150) NOT NULL, 
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_by INT DEFAULT 0,
    updated_by INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;

  try {
    await db.query(query);
    console.log(
      " clinic diagnosis_type table created successfully or already exists."
    );
  } catch (err) {
    console.error("  Error creating clinic diagnosis_type table:", err);
  }
};

module.exports = { createClinicDiagnosisTypeTable };
