const db = require('../../db');

const createAuthTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS auth (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      auth_token TEXT NOT NULL,
      status TINYINT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
     
    );
  `;

  try {
    await db.query(query);
    console.log("  auth table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating auth table:", err);
  }
};

module.exports = { createAuthTable };
