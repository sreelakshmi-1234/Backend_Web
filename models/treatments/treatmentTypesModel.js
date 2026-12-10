const db = require('../../db');

const createTreatmentTypesTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS treatment_types (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    treatment_name VARCHAR(225) NOT NULL, 
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    price DECIMAL(9,2),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) `;
  
    try {
        await db.query(query);
        console.log("  treatment_types table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating treatment_types table:", err);
      }
  };
  
  module.exports = { createTreatmentTypesTable };
  