const db = require('../../db');

const createSettingsTable = async () => {
    const query = `
     CREATE TABLE IF NOT EXISTS settings (
    id INT AUTO_INCREMENT PRIMARY KEY,
    type VARCHAR(50) NOT NULL,
    description TEXT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`
;
  
    try {
        await db.query(query);
        console.log("  Settings table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Settings table:", err);
      }
};
  
  module.exports = { createSettingsTable };
  