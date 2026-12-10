const db = require("../db"); // adjust path as needed

const addPermissions = async (user_id, role_id, permissions) => {
  if (!user_id || !Array.isArray(permissions) || permissions.length === 0) {
    return {
      success: false,
      message: "user_id and permissions array are required"
    };
  }

  try {
    const insertPromises = permissions.map(async (p) => {
      const fields = ["user_id", "role_id", "module_name"];
      const values = [user_id, role_id || null, p.module_name];

      if (p.can_view !== undefined) { fields.push("can_view"); values.push(p.can_view); }
      if (p.can_edit !== undefined) { fields.push("can_edit"); values.push(p.can_edit); }
      if (p.can_add !== undefined) { fields.push("can_add"); values.push(p.can_add); }
      if (p.can_delete !== undefined) { fields.push("can_delete"); values.push(p.can_delete); }
      if (p.can_download !== undefined) { fields.push("can_download"); values.push(p.can_download); }
      if (p.can_activate_deactivate !== undefined) { fields.push("can_activate_deactivate"); values.push(p.can_activate_deactivate); }

      const placeholders = fields.map(() => "?").join(",");
      const sql = `INSERT INTO role_module_permissions (${fields.join(",")}) VALUES (${placeholders})`;

      await db.query(sql, values);
    });

    await Promise.all(insertPromises);

    return { success: true, message: "Permissions added successfully" };
  } catch (error) {
    console.error("Error adding permissions:", error);
    return { success: false, message: "Internal server error" };
  }
};

module.exports = { addPermissions };
