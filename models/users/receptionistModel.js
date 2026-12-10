const db = require('../../db');

const createReceptionistsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS receptionists (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  clinic_id INT,
  branch_id INT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
`;
  try {
    await db.query(query);
    console.log("  Receptionists table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Receptionists table:", err);
  }
};

module.exports = { createReceptionistsTable };
