const express = require('express');
const router = express.Router();
const {updateRoleModule,
  getAllRoleModules,
  deleteRoleModule,
  addRoleModule,createPermission,updateRoleModulePermissions,getRoleModulePermissions}  =require('../../controllers/roleModules/roleModulesController');
const { authMiddleware } = require('../../middleware/authMiddleware');

router.post("/role-module", addRoleModule);
router.post("/role-modules", updateRoleModule);
router.get("/role-modules", getAllRoleModules);
router.delete("/role-modules", deleteRoleModule);
//permisssions
router.post('/addrolemodule',authMiddleware,createPermission);
router.post('/updaterolemodules',authMiddleware,updateRoleModulePermissions);
router.post('/getrolemodules',authMiddleware,getRoleModulePermissions);
module.exports = router;