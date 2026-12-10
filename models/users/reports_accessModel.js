const db = require('../../db');

const createReportsAccessTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS reports_access (
      id INT AUTO_INCREMENT PRIMARY KEY,
      report_id INT  NULL,
      clinic_id INT NULL,
      branch_id INT NULL,
      status INT DEFAULT 0,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
      );
  `;

  try {
    await db.query(query);
    console.log("  Reports Access table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Reports Access table:", err);
  }
};

module.exports = {  createReportsAccessTable };
