const db = require('../../db');

const createMedicalHistoryOptionsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS medical_history_options (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    name VARCHAR(160) NOT NULL, 
    delete_status INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    severity_status  INT DEFAULT 0,
    status INT DEFAULT 0,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) `;
  
    try {
        await db.query(query);
        console.log("  medical_history_options table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating medical_history_options table:", err);
      }
  };
  
  module.exports = { createMedicalHistoryOptionsTable };
  