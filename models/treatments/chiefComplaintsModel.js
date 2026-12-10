const db = require('../../db');

const createChiefComplaintsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS chief_complaints (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    chief_name VARCHAR(160) NOT NULL, 
    delete_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  chief_complaints table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating chief_complaints table:", err);
      }
  };
  
  module.exports = { createChiefComplaintsTable };
  