const db = require('../../db');

const createUserTreatmentTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS user_treatments (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    user_id INT NULL,
    examination_id INT NULL,
    doctor_id INT NULL,
    branch_id INT NULL,
    treatment_id INT NULL,
    treatment_name VARCHAR(225) NULL,
    amount decimal(10,2) NULL,
    discount VARCHAR(50) NULL,
    discount_type VARCHAR(50) NULL,
    tooth_id TEXT NULL,
    diagnosis_id JSON NULL,
    extra_tooth_id TEXT NULL,
    amount_paid decimal(10,2) NULL,
    remaining_amount decimal(10,2) NULL,
    bill_generated_date TIMESTAMP NULL,
    bill_generated_status INT DEFAULT 0,
    delete_status INT DEFAULT 0,
    type VARCHAR(50),
    appointment_id INT DEFAULT NULL,
    treatment_type INT DEFAULT 0,
    status VARCHAR(25) DEFAULT 'planning',
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;
  
    try {
        await db.query(query);
        console.log("  user_treatments table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating user_treatments table:", err);
      }
  };
  
  module.exports = { createUserTreatmentTable };