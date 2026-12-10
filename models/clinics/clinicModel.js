const db = require('../../db');

const createClinicsTable = async () => {
  const query = `
      CREATE TABLE IF NOT EXISTS clinics (
    id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT  NULL UNIQUE,
    clinic_id VARCHAR(20) NOT NULL,
    branch_id VARCHAR(20) UNIQUE NOT NULL,
    person_name VARCHAR(50)  NULL,
    email VARCHAR(50)  NULL ,
    phone_country_code VARCHAR(5) DEFAULT '+91',
    mobile_number VARCHAR(20) NOT NULL,
    clinic_name VARCHAR(255) NOT NULL,
    branch_name VARCHAR(100)  NULL,
    brief TEXT NULL,
    languages JSON NULL,
    clinic_location TEXT  NULL,
    clinic_city VARCHAR(50)  NULL,
    latitude VARCHAR(50)   NULL,
    longitude VARCHAR(50)  NULL,
    address TEXT NULL,
    clinic_state VARCHAR(50) NOT NULL,
    clinic_zip_code VARCHAR(10) NOT NULL,
    clinic_country VARCHAR(50) NOT NULL,
    clinic_timezone VARCHAR(50) NOT NULL,
    clinic_logo VARCHAR(255) NULL,
    letter_head VARCHAR(255) NULL,
    medication_billing_status INT DEFAULT 0 COMMENT '0: show_price, 1:no_price_display',
    doctors_apt_show INT DEFAULT 0,
    created_by INT NULL,
    approved_by INT NULL,
    status TINYINT DEFAULT 0,
    delete_status TINYINT DEFAULT 0,
    main_clinic_bank_account INT DEFAULT 0,
    rating DECIMAL(2,1) DEFAULT 0,
    user_ratings_total INT DEFAULT 0,
    google_place_id VARCHAR(55),
    google_timings JSON,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
); `;

  try {
    await db.query(query);
    console.log("  clinics table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating clinics table:", err);
  }
};

module.exports = { createClinicsTable };

module.exports = { createClinicsTable };
