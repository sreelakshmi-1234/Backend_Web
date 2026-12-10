const db = require('../../db');

const createClinicImagesTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS clinic_images(
    id INT AUTO_INCREMENT PRIMARY KEY,
    clinic_id INT NOT NULL,
    clinic_images VARCHAR(255) NULL,
    status TINYINT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON UPDATE CASCADE ON DELETE CASCADE
); `;
  
    try {
        await db.query(query);
        console.log("  clinic Images table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating clinic Images table:", err);
      }
  };
  
  module.exports = { createClinicImagesTable };
  