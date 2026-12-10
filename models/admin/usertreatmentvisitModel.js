const db = require('../../db');

const createTreatmentVisitsTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS treatment_visits (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    user_id INT NULL,
    doctor_id INT NULL,
    visit_date INT NULL,
    treatment_id INT NULL,
    main_appointment_id INT NULL,
    appointment_id INT NULL,
    appointment_time_slot VARCHAR(20),
    appointment_status INT DEFAULT 0,
    status INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  treatment_visits table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating treatment_visits table:", err);
      }
  };
  
  module.exports = { createTreatmentVisitsTable };
  