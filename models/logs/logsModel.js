const db = require("../../db");

const createLogsTable = async () => {
  const query = `
  CREATE TABLE IF NOT EXISTS api_error_logs (
  id INT AUTO_INCREMENT PRIMARY KEY,
  method VARCHAR(10),
  url VARCHAR(255),
  module_name VARCHAR(50),
  user_id INT NULL,
  status INT,
  body JSON,
  query JSON,
  error_message TEXT,
  stack TEXT,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
`;

  try {
    await db.query(query);
    console.log("  Logs table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating Logs table:", err);
  }
};

module.exports = { createLogsTable };
