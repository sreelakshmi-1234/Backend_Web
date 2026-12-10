const db = require('../../db');

const createDoctorsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS doctors (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  doctor_id VARCHAR(20) NOT NULL UNIQUE,
  clinic_id INT,
  branch_id INT,
  reg_no VARCHAR(25),
  designation VARCHAR(30),
  bio TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
`;
  try {
    await db.query(query);
    console.log("  Doctors table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Doctors table:", err);
  }
};

module.exports = { createDoctorsTable };
