const db = require('../../db');
const { body, param, validationResult } = require('express-validator');



// Add a new role-module permission
const assignModulesToRole = async (req, res,next) => {
    const { id, role_id, module_id } = req.body;

    if (!Array.isArray(module_id)) {
        return res.status(400).json({ message: "module_id must be an array" });
    }

    try {
        const [role] = await db.query("SELECT * FROM roles WHERE id = ?", [role_id]);
        if (!role.length) {
            return res.status(404).json({ message: "Role not found" });
        }

        const moduleJson = JSON.stringify(module_id);

        if (id) {
            // Check if ID exists
            const [record] = await db.query("SELECT * FROM role_module_permissions WHERE id = ?", [id]);
            if (!record.length) {
                return res.status(404).json({ message: "Record with this id not found" });
            }

            // Check for duplicate role_id in other rows
            const [duplicate] = await db.query(
                "SELECT * FROM role_module_permissions WHERE role_id = ? AND id != ?",
                [role_id, id]
            );
            if (duplicate.length > 0) {
                return res.status(400).json({ message: "Another record already uses this role_id" });
            }

            // Update
            await db.query(
                "UPDATE role_module_permissions SET role_id = ?, module_id = ? WHERE id = ?",
                [role_id, moduleJson, id]
            );
            return res.json({ message: "Modules updated for role successfully" });
        }

        // Check if role_id already exists before insert
        const [existing] = await db.query(
            "SELECT * FROM role_module_permissions WHERE role_id = ?",
            [role_id]
        );
        if (existing.length > 0) {
            return res.status(400).json({ message: "role_id already exists. Cannot create duplicate." });
        }

        // Insert new
        await db.query(
            "INSERT INTO role_module_permissions (role_id, module_id) VALUES (?, ?)",
            [role_id, moduleJson]
        );

        res.json({ message: "Modules assigned to role successfully" });
    } catch (err) {
        console.error(err);
        // res.status(500).json({ error: "Server error" });
        next(error);
    }
};

const addDoctordurationslots = async (req, res,next) => {
  const { id, clinic_id, branch_id, doctor_id, duration_time, description } = req.body;

  let authuserid = req.user;
  console.log('authuserid', authuserid);
  if (!clinic_id || !doctor_id) {
    return res.status(400).json({ message: 'clinic_id and doctor_id are required.' });
  }

  try {
    if (id) {
      await db.query(
        `UPDATE doctor_slot_durations SET clinic_id = ?, branch_id = ?, doctor_id = ?, duration_time = ?, description = ? WHERE id = ?`,
        [clinic_id, branch_id, doctor_id, duration_time, description, id]
      );
      return res.status(200).json({ message: 'Doctor slot duration updated successfully.' });
    } else {
      const [existing] = await db.query(
        `SELECT id FROM doctor_slot_durations WHERE clinic_id = ? AND doctor_id = ?`,
        [clinic_id, doctor_id]
      );
      if (existing.length > 0) {
        return res.status(409).json({ message: 'Doctor slot duration already exists for this clinic doctor.' });
      }

      await db.query(
        `INSERT INTO doctor_slot_durations (clinic_id, branch_id, doctor_id, duration_time, description) VALUES (?, ?, ?, ?, ?)`,
        [clinic_id, branch_id, doctor_id, duration_time, description]
      );
      return res.status(201).json({ message: 'Doctor slot duration added successfully.' });
    }
  } catch (error) {
    console.error("  Error in addDoctordurationslots:", error);
    // return res.status(500).json({ message: 'Server error.' });
    next(error);
  }
};
const addDoctorBreakOrLeave = async (req, res,next) => {
  const { clinic_id, branch_id, doctor_id, type, date, start_time, end_time, description } = req.body;

  if (!clinic_id || !doctor_id || !type || !date) {
    return res.status(400).json({ message: 'clinic_id, doctor_id, type, and date are required.' });
  }

  if (type === 'break' && (!start_time || !end_time)) {
    return res.status(400).json({ message: 'start_time and end_time are required for break.' });
  }

  try {
    await db.query(
      `INSERT INTO doctor_breaks_leaves (clinic_id, branch_id, doctor_id, type, date, start_time, end_time, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [clinic_id, branch_id, doctor_id, type, date, start_time || null, end_time || null, description]
    );

    return res.status(201).json({ message: `Doctor ${type} added successfully.` });
  } catch (error) {
    console.error("  Error in addDoctorBreakOrLeave:", error);
    // return res.status(500).json({ message: 'Server error.' });
    next(error);
  }
};
const getdoctorsheduleslots = async (req, res,next) => {
  const { clinic_id, branch_id } = req.body;

  try {
    const [slots] = await db.query(
      'SELECT * FROM schedule_slots WHERE branch_id = ?',
      [branch_id]
    );

    // Group by doctor_id and merge week_names
    const doctorSchedules = {};

    for (const slot of slots) {
      const { doctor_id, week_name } = slot;

      if (!doctorSchedules[doctor_id]) {
        doctorSchedules[doctor_id] = {
          doctor_id,
          clinic_id: slot.clinic_id,
          branch_id: slot.branch_id,
          start_time: slot.start_time,
          end_time: slot.end_time,
          // Collect all other fields as needed
          week_names: [week_name]
        };
      } else {
        doctorSchedules[doctor_id].week_names.push(week_name);
      }
    }

    const result = Object.values(doctorSchedules);

    res.status(200).json({
      success: true,
      data: result
    });
  } catch (error) {
    console.error('Error fetching doctor schedule slots:', error);
    // res.status(500).json({
    //   success: false,
    //   message: 'Internal server error'
    // });
    next(error);
  }
};
const addrole = async (req,res,next)=>{
  const {role} = req.body;
  if(!role){
    return res.status(400).json({
      success:false,
      message:"missing role",
    });
  }
  try{
    const [getroles] = await db.query(`SELECT * FROM roles WHERE name=?`,[role]);
    if(getroles.length>0){
      return res.status(200).json({
      success:false,
      message:"Role already exists",
    });
    }
     const [addrole] = await db.query(`INSERT INTO roles(name) VALUES(?)`,[role]);
     return res.status(200).json({
      success:true,
      message:"Role successfully added",
    });

  }catch (error) {
    console.error('Error adding role:', error);
    // res.status(500).json({
    //   success: false,
    //   message: 'Internal server error'
    // });
    next(error);
  }
};

// Usage: checkPermission('module_name', 'permission_field')
const checkPermission = (moduleName, permissionFields) => {
  return async (req, res, next) => {
    try {
      const userId = req.user?.id;
      const roleId = req.user?.role_id;

      if (!userId || !roleId) {
        return res.status(401).json({ success: false, message: "Unauthorized access" });
      }

      //   Super Admin: Full access
      if (roleId === 1) return next();

      //   Restricted role
      if (roleId === 7) {
        return res.status(403).json({ success: false, message: "Unauthorized role" });
      }

      //   Fetch permission (role or user)
      const [rows] = await db.query(
        `
        SELECT *
        FROM role_module_permissions
        WHERE (role_id = ? OR user_id = ?) AND module_name = ?
        LIMIT 1
        `,
        [roleId, userId, moduleName]
      );

      if (!rows.length) {
        return res.status(403).json({
          success: false,
          message: "No permission assigned for this module",
        });
      }

      const permissions = rows[0];

      //   Handle single or multiple permission checks
      const requiredPermissions = Array.isArray(permissionFields)
        ? permissionFields
        : [permissionFields];

      // Check if any of the required permissions are granted
      const hasPermission = requiredPermissions.some(
        (field) => permissions[field] && permissions[field] === 1
      );

      if (!hasPermission) {
        return res.status(403).json({
          success: false,
          message: `Permission denied: Needs one of [${requiredPermissions
            .map((p) => p.replace("can_", "").toUpperCase())
            .join(", ")}]`,
        });
      }

      //   Permission granted
      return next();
    } catch (error) {
      console.error("Permission check error:", error);
      return res.status(500).json({ success: false, message: "Internal Server Error" });
    }
  };
};
// router.put(
//   '/update',
//   authMiddleware,
//   checkPermission('users', ['can_edit', 'can_add']),
//   updateUser
// );


module.exports = { assignModulesToRole,
                  addDoctorBreakOrLeave,
                  addDoctordurationslots,
                  getdoctorsheduleslots,
                  addrole,
                  checkPermission};