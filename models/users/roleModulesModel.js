const db = require('../../db');

const createRoleModules = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS role_modules (
      id INT AUTO_INCREMENT PRIMARY KEY,
      module_name VARCHAR(30),
      delete_status INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  role_modules table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating role_modules table:", err);
  }
};

module.exports = { createRoleModules };
