const db = require('../../db');

const createClinicAdminsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS clinic_admins (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clinic_id INT NOT NULL,
      branch_id INT NOT NULL,
      user_id INT NOT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  clinic_admins table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating clinic_admins table:", err);
  }
};

module.exports = { createClinicAdminsTable };
