const db = require('../../db');

const createPatientDataAccessTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS patient_data_access (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT  NULL,
      branch_id INT NULL,
      date DATE NULL,
      status INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );
  `;

  try {
    await db.query(query);
    console.log("  patient_data_access  table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating patient_data_access  table:", err);
  }
};

module.exports = {  createPatientDataAccessTable };
