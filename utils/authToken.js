const jwt = require('jsonwebtoken');
const crypto = require('crypto'); // for generating random tokens
const db = require("../db");


const generateAndStoreAuthToken = async (
  user_id,
  role,
  branch_id = null,
  storage = db
) => {
  if (!user_id) {
    throw new Error('User ID is required.');
  }

  const payload = { user_id,role};

  if (branch_id) payload.branch_id = branch_id;
  //if (branch_id) payload.branch_id = branch_id;
  
  const auth_token = jwt.sign(payload, process.env.JWT_SECRET, {algorithm: 'HS512', expiresIn: '180d' });
  // const token = jwt.sign(payload, process.env.JWT_SECRET, {
  //   algorithm: 'HS512',
  //   expiresIn: '5h'
  // });
  // Update users table with latest token
  // await db.query(
  //   `UPDATE users SET auth_token = ? WHERE id = ?`,
  //   [auth_token, user_id]
  // );

  // Maintain max 4 active tokens
  // const [activeTokens] = await db.query(
  //   `SELECT id FROM auth WHERE user_id = ? AND status = 0 ORDER BY created_at ASC`,
  //   [user_id]
  // );

  // if (activeTokens.length >= 5) {
  //   const tokensToDelete = activeTokens.length - 4;
  //   const idsToDelete = activeTokens.slice(0, tokensToDelete).map(row => row.id);

  //   await db.query(
  //     `DELETE FROM auth WHERE id IN (?)`,
  //     [idsToDelete]
  //   );
  // }

  // Insert token into auth table
  await storage.query(
    `INSERT INTO auth (user_id, auth_token, status, created_at) VALUES (?, ?, 0, NOW())`,
    [user_id, auth_token]
  );

  return auth_token;
};

module.exports = generateAndStoreAuthToken;

