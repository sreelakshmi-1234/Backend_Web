const db = require('../../db');

const createNotificationsTable = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS notifications (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT  NULL,
      type VARCHAR(30) NULL,
      title VARCHAR(100) NULL,
      body TEXT NULL,
      view_status TINYINT DEFAULT 0,
      type_id INT NULL,
      count_status TINYINT DEFAULT 0,
      clinic_id INT NULL,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
     
    );
  `;

  try {
    await db.query(query);
    console.log("  Notifications table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Notifications table:", err);
  }
};

module.exports = { createNotificationsTable };
