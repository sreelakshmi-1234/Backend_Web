const db = require('../../db');

const createTreatmentMedicationsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS treatment_medications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  appointment_id INT ,
  treatment_id INT NOT NULL,
  medication_id INT,
  medication_name VARCHAR(100) NOT NULL,
  template_name VARCHAR(100) DEFAULT NULL,
  dosage_intake_timing VARCHAR(50),
  frequency VARCHAR(30),
  dosage_quantity VARCHAR(30),
  days INT DEFAULT 0,
  status TINYINT DEFAULT 0,
  price DECIMAL(9,2),
  notes VARCHAR(100),
  bill_generated_status INT DEFAULT 0,
  medication_billing_status TINYINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        const [cols] = await db.query(`SHOW COLUMNS FROM treatment_medications LIKE 'template_name'`);
        if (cols.length === 0) {
          await db.query(`ALTER TABLE treatment_medications ADD COLUMN template_name VARCHAR(100) DEFAULT NULL`);
        }
        console.log("  Treatment Medications table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Treatment Medications table:", err);
      }
};
  
  module.exports = { createTreatmentMedicationsTable };
  