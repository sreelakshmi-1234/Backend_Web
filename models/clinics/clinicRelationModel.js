const db = require('../../db');

const createClinicRelationTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS clinic_relations (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clinic_id INT NOT NULL,
      branch_id INT DEFAULT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  clinic_relations table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating clinic_relations table:", err);
  }
};

module.exports = { createClinicRelationTable };
