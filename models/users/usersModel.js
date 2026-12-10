const db = require('../../db');

const createUsersTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS users (
      id INT AUTO_INCREMENT PRIMARY KEY,
      role_id INT(11),
      full_name VARCHAR(255),
      phone_number VARCHAR(20),
      email VARCHAR(255) ,
      password VARCHAR(255),
      phone_country_code VARCHAR(10) DEFAULT '+91',
      gender ENUM('male', 'female', 'other'),
      dob VARCHAR(25),
      alternate_phone_number VARCHAR(20),
      alternate_phone_number_country_code VARCHAR(10),
      relation VARCHAR(15),
      blood_group VARCHAR(12),
      designation VARCHAR(50),
      profile VARCHAR(255),
      occupation VARCHAR(50),
      origin_country VARCHAR(56),
      country VARCHAR(56),
      state VARCHAR(30),
      address TEXT,
      permenant_address TEXT,
      bio TEXT,
      is_nri INT DEFAULT 0,
      is_a_doctor TINYINT(1) DEFAULT 0,
      delete_status INT(11) DEFAULT 0,
      auth_token TEXT  NULL,
      status TINYINT DEFAULT 0,
      first_time_login_status INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    );
  `;

  try {
    await db.query(query);
    console.log("  users table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating users table:", err);
  }
};

module.exports = { createUsersTable };
