require('dotenv').config();
const mysql = require('mysql2');

let promisePool;


async function initDB() {
  const dbConfig = {
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    dateStrings: true
  };

  const tempConnection = mysql.createConnection(dbConfig);
  await tempConnection.promise().query(
    `CREATE DATABASE IF NOT EXISTS \`${process.env.DB_NAME}\`;`
  );
  console.log(`  Database '${process.env.DB_NAME}' is ready.`);
  tempConnection.end();

 
  const pool = mysql.createPool({
    ...dbConfig,
    database: process.env.DB_NAME,
    waitForConnections: true,
    connectionLimit: Number(process.env.DB_CONNECTION_LIMIT) || 10,
    queueLimit: 0
  });

  promisePool = pool.promise();
  console.log(`  MySQL pool connected to '${process.env.DB_NAME}'`);
}


async function queryWithRetry(queryFn, args, retries = 2) {
  let attempt = 0;
  while (attempt <= retries) {
    try {
      return await queryFn(...args);
    } catch (err) {
      attempt++;
      console.error(`  DB query error (attempt ${attempt}):`, err.message);
      if (attempt > retries) throw err;
      await new Promise(res => setTimeout(res, 200 * attempt));
    }
  }
}


const db = {
  initDB, 

  query: (...args) => {
    if (!promisePool) throw new Error("DB not initialized yet");
    return queryWithRetry(promisePool.query.bind(promisePool), args);
  },

  getConnection: async () => {
    if (!promisePool) throw new Error("DB not initialized yet");
    const conn = await promisePool.getConnection();
    const originalQuery = conn.query.bind(conn);
    conn.query = (...args) => queryWithRetry(originalQuery, args);
    conn.safeRollback = async () => {
      try { await conn.rollback(); } catch {}
    };
    return conn;
  }
};

module.exports = db;
