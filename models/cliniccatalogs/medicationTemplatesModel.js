const db = require('../../db');

const createMedicationTemplatesTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS medication_templates (
  id INT AUTO_INCREMENT PRIMARY KEY,
  template_id INT NULL,
  title VARCHAR(100) NULL,
  medication_id INT  NULL,
  dosage_intake_timing VARCHAR(50) NULL,
  frequency VARCHAR(30) NULL,
  dosage_quantity VARCHAR(30) NULL,
  days INT DEFAULT 0,
  status TINYINT DEFAULT 0,
  price DECIMAL(5,2),
  type INT DEFAULT 0,
  notes VARCHAR(100),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("   Medication Templates table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating  Medication Templates table:", err);
      }
};
  
  module.exports = { createMedicationTemplatesTable };
  