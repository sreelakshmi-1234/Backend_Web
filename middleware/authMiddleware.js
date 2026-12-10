const jwt = require('jsonwebtoken');
const db = require('../db'); 
require('dotenv').config();


const authMiddleware = async (req, res, next) => {
  let token = req.header('Authorization')?.split(' ')[1] || req.body?.token;

  if (!token) {
    return res.status(401).json({ success: false, message: 'Authorization token missing.' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    const userId = decoded.user_id;

    const [results] = await db.query(
      `SELECT * FROM auth WHERE user_id = ? AND auth_token = ? AND status = 0`,
      [userId, token]
    );

    if (results.length === 0) {
      return res.status(401).json({ success: false, message: 'Token not registered or has been removed.' });
    }

   
    const [[user]] = await db.query(`SELECT id, role_id, is_a_doctor FROM users WHERE id = ? AND status=0`, [userId]);

    if (!user) {
      return res.status(401).json({ success: false, message: 'User not found.' });
    }

    // If clinic admin is also a practicing doctor and authenticated with doctor role (4), reflect role 4
    const activeRoleId = (user.role_id === 2 && user.is_a_doctor === 1 && decoded.role === 4)
      ? 4
      : user.role_id;

    req.user = {
      id: user.id,
      role_id: activeRoleId,
      is_a_doctor: user.is_a_doctor,
      branch_id: decoded.branch_id
    };

    console.log(`  Authenticated User: ID=${user.id}, Role_ID=${activeRoleId}`);

    next();
  } catch (err) {
    //console.error("  Auth Error:", err);
    if (err.name === 'TokenExpiredError') {
    return res.status(401).json({ success: false, message: 'Token has expired. Please login again.' });
  }
  if (err.name === 'JsonWebTokenError') {
    return res.status(401).json({ success: false, message: 'Invalid token.' });
  }
    return res.status(401).json({ success: false, message: 'Token is invalid or expired.' });
  }
};

const checkModulePermission = (moduleName) => {
  return async (req, res, next) => {
    try {
      const roleId = req.user?.role_id;

      if (!roleId) {
        return res.status(401).json({ message: "Invalid role" });
      }

      const [rows] = await db.query(
        `SELECT module_id FROM role_module_permissions WHERE role_id = ?`,
        [roleId]
      );

      if (!rows.length) {
        return res.status(403).json({ message: "No modules assigned to this role" });
      }

      let allowedModules = [];

      try {
        allowedModules = JSON.parse(rows[0].module_id);
      } catch (e) {
        return res.status(500).json({ message: "Invalid module format in DB" });
      }

      console.log(` Role ${roleId} has access to modules:`, allowedModules);

      if (!allowedModules.includes(moduleName)) {
        console.log(`  Access Denied: Role ${roleId} tried to access '${moduleName}'`);
        return res.status(403).json({ message: `Access denied to module: ${moduleName}` });
      }

      console.log(`  Access Granted to module: '${moduleName}' for role: ${roleId}`);
      next();
    } catch (err) {
      console.error("  Module permission check error:", err);
      res.status(500).json({ message: "Internal server error" });
    }
  };
};


module.exports = { authMiddleware, checkModulePermission };
