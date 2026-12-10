const db = require('../../db');

const createRoleModulePermission = async () => {
  const query = `
    CREATE TABLE IF NOT EXISTS role_module_permissions (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NULL,
      role_id INT NULL,
      module_name VARCHAR(100) NULL,
      can_view INT NULL DEFAULT 0,
      can_edit INT NULL DEFAULT 0,
      can_add INT NULL DEFAULT 0,
      can_delete INT NULL DEFAULT 0,
      can_download INT NULL DEFAULT 0,
      can_activate_deactivate INT DEFAULT 0,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    )
  `;

  try {
    await db.query(query);
    console.log("  role_module_permissions table created successfully or already exists.");
  } catch (err) {
    console.error("  Error creating role_module_permissions table:", err);
  }
};

module.exports = { createRoleModulePermission };
