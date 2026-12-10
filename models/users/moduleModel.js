const db = require('../../db');

const createModuleTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS modules (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(50) NOT NULL UNIQUE,
      description TEXT
    );
  `;

  try {
    await db.query(query);
    console.log("  modules table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating modules table:", err);
  }
};

module.exports = { createModuleTable };
