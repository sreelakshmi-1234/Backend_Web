const db = require('../../db');

const createClinicAccountTable = async () => {
    const query = `CREATE TABLE IF NOT EXISTS clinic_accounts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        clinic_id INT NOT NULL,
        name VARCHAR(255) NULL,
        email VARCHAR(100) NULL,
        phone VARCHAR(17) NULL,
        commission_percent DECIMAL(5,2) NOT NULL,
        bank_account_name VARCHAR(255) NOT NULL,
        bank_account_number VARCHAR(255) NOT NULL,
        bank_ifsc VARCHAR(11) NOT NULL,
        x_contact_id VARCHAR(255),
        fund_account_id VARCHAR(255),
        active TINYINT(1) DEFAULT 1,
        verification_status ENUM('pending','verified','failed') DEFAULT 'pending',
        status INT DEFAULT 0,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`;
    
    try {
        await db.query(query);
        console.log("  clinics table created successfully or already exists.");
    } catch (err) {
        console.error("  Error creating clinics table:", err);
    }
};

module.exports = { createClinicAccountTable };