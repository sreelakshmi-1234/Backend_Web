const db = require('../../db');

const createRelationsTable = async () => {
  const query = `
   CREATE TABLE IF NOT EXISTS relations (
  id INT AUTO_INCREMENT PRIMARY KEY,
  parent_id INT NOT NULL,
  child_id INT NOT NULL,
  relation VARCHAR(20) NOT NULL,
  status TINYINT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
  `;

  try {
    await db.query(query);
    console.log("  Relations table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Relations table:", err);
  }
};

module.exports = { createRelationsTable };
