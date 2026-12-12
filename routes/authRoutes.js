const express = require("express");
const router = express.Router();
const { authMiddleware } = require("../middleware/authMiddleware");
const {
  changePasswordWithCurrentPassword,
  getPasswordStatus,
} = require("../controllers/user/userController");

router.get("/password-status", authMiddleware, getPasswordStatus);
router.post(
  "/change-password",
  authMiddleware,
  changePasswordWithCurrentPassword
);

module.exports = router;
