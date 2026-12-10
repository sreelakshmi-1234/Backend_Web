const db = require('../../db');

const createPrefixTable = async () => {
    const query = `
     CREATE TABLE IF NOT EXISTS prefix (
    id INT AUTO_INCREMENT PRIMARY KEY,
    branch_id INT  NULL,
    type VARCHAR(20) NOT NULL,
    prefix VARCHAR(20),
    suffix INT(11),
    updated_by INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)`
;
  
    try {
        await db.query(query);
        console.log("  Prefix table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Prefix table:", err);
      }
};
  
  module.exports = { createPrefixTable };
  