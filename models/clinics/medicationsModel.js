const db = require('../../db');

const createMedicationsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS medications (
  id INT AUTO_INCREMENT PRIMARY KEY,
  medication_name VARCHAR(100) NOT NULL,
  status TINYINT DEFAULT 0,
  delete_status INT DEFAULT 0,
  price DECIMAL(9,2),
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  medications table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating medications table:", err);
      }
};
  
  module.exports = { createMedicationsTable };
  