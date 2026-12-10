const db = require('../../db');

const createroleTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS roles (
      id INT AUTO_INCREMENT PRIMARY KEY,
      name ENUM('super_admin', 'clinic_admin', 'branch_admin', 'doctor', 'receptionist', 'executive', 'patient') NOT NULL UNIQUE
    );
  `;

  try {
    await db.query(query);
    console.log("  role table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating role table:", err);
  }
};

module.exports = { createroleTable };
