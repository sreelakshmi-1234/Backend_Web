const db = require("../../db");

const createDiagnosisTypeTable = async () => {
  const query = `
      CREATE TABLE IF NOT EXISTS diagnosis_type (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    diagnosis_name VARCHAR(150) NOT NULL, 
    user_id INT NOT NULL,
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`;

  try {
    await db.query(query);
    console.log(
      "  diagnosis_type table created successfully or already exists."
    );
  } catch (err) {
    console.error("  Error creating diagnosis_type table:", err);
  }
};

module.exports = { createDiagnosisTypeTable };
