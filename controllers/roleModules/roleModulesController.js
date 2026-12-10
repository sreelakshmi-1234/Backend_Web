require("dotenv").config();
const db = require("../../db")

const addRoleModule = async (req, res,next) => {
  const { module_name } = req.body;

  if (!module_name) {
    return res.status(400).json({ success: false, message: "module_name is required" });
  }

  try {
    const [result] = await db.query(
      "INSERT INTO role_modules (module_name) VALUES (?)",
      [module_name]
    );

    return res.status(201).json({
      success: true,
      message: "Module added successfully",
      module_id: result.insertId
    });
  } catch (error) {
    console.error("  Error adding module:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const updateRoleModule = async (req, res,next) => {
  const { id } = req.body;
  const { module_name } = req.body;

  if (!id) return res.status(400).json({ success: false, message: "id is required" });

  try {
    const updateFields = [];
    const params = [];

    if (module_name !== undefined) {
      updateFields.push("module_name = ?");
      params.push(module_name);
    }

    if (updateFields.length === 0) {
      return res.status(400).json({ success: false, message: "No fields to update" });
    }

    params.push(id);

    await db.query(
      `UPDATE role_modules SET ${updateFields.join(", ")}, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      params
    );

    return res.status(200).json({ success: true, message: "Module updated successfully" });
  } catch (error) {
    console.error("  Error updating module:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const getAllRoleModules = async (req, res,next) => {
  try {
    const [modules] = await db.query("SELECT * FROM role_modules WHERE delete_status = 0");
    return res.status(200).json({
      success: true,
      message: "Modules fetched successfully",
      data: modules
    });
  } catch (error) {
    console.error("  Error fetching modules:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const deleteRoleModule = async (req, res,next) => {
  const { id } = req.body;

  if (!id) return res.status(400).json({ success: false, message: "id is required" });

  try {
    await db.query(
      "UPDATE role_modules SET delete_status = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      [id]
    );
    return res.status(200).json({ success: true, message: "Module deleted successfully" });
  } catch (error) {
    console.error("  Error deleting module:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};


const createPermission = async (req, res,next) => {
  const { user_id, role_id, permissions } = req.body;
  if (!user_id || !Array.isArray(permissions) || permissions.length === 0) {
    return res.status(400).json({
      success: false,
      message: "role_id and permissions array are required"
    });
  }

  try {
    const insertPromises = permissions.map(async (p) => {
      const fields = ['user_id', 'role_id', 'module_name'];
      const values = [user_id, role_id || null, p.module_name];

      if (p.can_view !== undefined) { fields.push('can_view'); values.push(p.can_view); }
      if (p.can_edit !== undefined) { fields.push('can_edit'); values.push(p.can_edit); }
      if (p.can_add !== undefined) { fields.push('can_add'); values.push(p.can_add); }
      if (p.can_delete !== undefined) { fields.push('can_delete'); values.push(p.can_delete); }
      if (p.can_download !== undefined) { fields.push('can_download'); values.push(p.can_download); }
      if (p.can_activate_deactivate !== undefined) { fields.push('can_activate_deactivate'); values.push(p.can_activate_deactivate); }

      const placeholders = fields.map(() => '?').join(',');
      const sql = `INSERT INTO role_module_permissions (${fields.join(',')}) VALUES (${placeholders})`;

      await db.query(sql, values);
    });

    await Promise.all(insertPromises);

    return res.status(201).json({ success: true, message: "Permissions added successfully" });
  } catch (error) {
    console.error("Error adding permissions:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const updateRoleModulePermissions = async (req, res,next) => {
  const { modules,user_id } = req.body;
  if (!Array.isArray(modules) || modules.length === 0) {
    return res.status(400).json({ success: false, message: "Modules array is required" });
  }

  const connection = await db.getConnection(); 
  

  try {
    await connection.beginTransaction();
    for (const moduleData of modules) {
      const { id,role_id, module_name, can_view, can_add, can_edit, can_delete, can_download,can_activate_deactivate } = moduleData;

      let targetId = id;
      const targetUserId = user_id || req.body.user_id;

      if (!targetId && targetUserId && module_name) {
        const [existing] = await connection.query(
          "SELECT id FROM role_module_permissions WHERE user_id = ? AND module_name = ?",
          [targetUserId, module_name]
        );
        if (existing.length > 0) {
          targetId = existing[0].id;
        } else {
          const [ins] = await connection.query(
            "INSERT INTO role_module_permissions (user_id, role_id, module_name, can_view, can_add, can_edit, can_delete, can_download, can_activate_deactivate) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            [targetUserId, role_id || null, module_name, can_view || 0, can_add || 0, can_edit || 0, can_delete || 0, can_download || 0, can_activate_deactivate || 0]
          );
          targetId = ins.insertId;
        }
      }

      if (!targetId) {
        if(connection)  await connection.rollback();
        return res.status(400).json({ success: false, message: "id is required for each module record" });
      }

      const updateFields = [];
      const values = [];

      //if (user_id !== undefined) { updateFields.push("user_id = ?"); values.push(user_id); }
      if (role_id !== undefined) { updateFields.push("role_id = ?"); values.push(role_id); }
      if (module_name !== undefined) { updateFields.push("module_name = ?"); values.push(module_name); }
      if (can_view !== undefined) { updateFields.push("`can_view` = ?"); values.push(can_view); }
      if (can_add !== undefined) { updateFields.push("`can_add` = ?"); values.push(can_add); }
      if (can_edit !== undefined) { updateFields.push("`can_edit` = ?"); values.push(can_edit); }
      if (can_delete !== undefined) { updateFields.push("`can_delete` = ?"); values.push(can_delete); }
      if (can_download !== undefined) { updateFields.push("can_download = ?"); values.push(can_download); }
      if (can_activate_deactivate !== undefined) { updateFields.push("can_activate_deactivate = ?"); values.push(can_activate_deactivate); }

      if (updateFields.length > 0) {
        updateFields.push("updated_at = NOW()");
        values.push(targetId);

        const query = `UPDATE role_module_permissions SET ${updateFields.join(", ")} WHERE id = ?`;
        await connection.query(query, values);
      }
    }

    await connection.commit();
    return res.status(200).json({ success: true, message: "Modules updated successfully" });
  } catch (error) {
    await connection.rollback();
    console.error("  Error updating modules:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  } finally {
    if(connection) connection.release();
  }
};

const getRoleModulePermissions = async (req, res,next) => {
    const currentUser = req.user;
    let user_id;
    if(currentUser.role_id===7){
      return res.status(200).json({
      success: true,
      message: "Fetched permissions successfully",
    });
}
    else if((currentUser.role_id===2 ||  currentUser.role_id===3)  && (!req.body || !req.body.user_id)){
      return res.status(200).json({
      success: true,
      message: "Fetched permissions successfully",
    });
    }
    
    else if(req.body && req.body.user_id){
      user_id=req.body.user_id;
    }
    else{
       user_id=currentUser.id;
    } 
    if(!user_id){
        return res.status(400).json({
      success: false,
      message: "Missing user_id",
    });
    }
  try {
  
    const [rows] = await db.query(`SELECT * FROM role_module_permissions WHERE user_id=?`, [user_id]);
    const formatted = rows.map((item) => {
      const obj = { ...item };

      //   Apply rule ONLY for role_id === 4
      if (currentUser.role_id === 4) {
        if (obj.can_add === 1) {
          obj.can_view = 1;
        }
      }

      return obj;
    });
    return res.status(200).json({
      success: true,
      message: "Fetched permissions successfully",
      data: formatted
    });
  } catch (error) {
    console.error("  Error fetching role module permissions:", error);
    // return res.status(500).json({ success: false, message: "Internal server error" });
    next(error);
  }
};


module.exports = {addRoleModule,
  updateRoleModule,
  getAllRoleModules,
  deleteRoleModule,
  createPermission,
  updateRoleModulePermissions,
  getRoleModulePermissions};
