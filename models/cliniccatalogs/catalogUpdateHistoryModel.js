const db = require('../../db');

const createCatalogUpdateHistoryTable = async () => {
    const query = `
      CREATE TABLE IF NOT EXISTS catalog_update_history (
    id INT AUTO_INCREMENT PRIMARY KEY, 
    catalog_id INT,
    catalog_type VARCHAR(20),
    type VARCHAR(20),
    updated_type VARCHAR(20),
    name VARCHAR(255),              
    price DECIMAL(10,2),
    user_id INT,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
`;
  
    try {
        await db.query(query);
        console.log("  Catalog Update History table created successfully or already exists.");
      } catch (err) {
        console.error("  Error creating Catalog Update History table:", err);
      }
  };
  
  module.exports = { createCatalogUpdateHistoryTable };