const db = require('../../db');

const createUserFcmTokensTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS user_fcm_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  user_id INT NOT NULL,
  fcm_token VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
)
  `;

  try {
    await db.query(query);
    console.log("  user_fcm_tokens table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating user_fcm_tokens table:", err);
  }
};

module.exports = { createUserFcmTokensTable };
