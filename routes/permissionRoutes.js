const express = require('express');
const router = express.Router();
const {assignModulesToRole,addrole} = require('../controllers/user/roleModulePermissionController');
const { authMiddleware, checkModulePermission  } = require('../middleware/authMiddleware');

router.use(authMiddleware);

router.post('/add', checkModulePermission("doctors"), assignModulesToRole);
router.post('/addrole',addrole);

module.exports = router;