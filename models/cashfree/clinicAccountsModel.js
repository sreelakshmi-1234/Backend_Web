const db = require('../../db');

const createCashfreeClinicAccountTable = async () => {
    const query = `CREATE TABLE IF NOT EXISTS cashfree_clinic_accounts (
        id INT AUTO_INCREMENT PRIMARY KEY,
        clinic_id INT  NULL,
        name VARCHAR(255) NULL,
        email VARCHAR(100) NULL,
        phone VARCHAR(17) NULL,
        commission_percent DECIMAL(5,2) DEFAULT 0,
        bank_account_name VARCHAR(120) NULL,
        bank_account_number VARCHAR(30) NULL,
        payout_account_id VARCHAR(100) NULL,
        bank_ifsc VARCHAR(15)  NULL,
        active TINYINT(1) DEFAULT 1,
        verification_status ENUM('pending','verified','failed') DEFAULT 'pending',
        status INT DEFAULT 0,
        delete_status INT DEFAULT 0,
        type ENUM('cashfree','razorpay') DEFAULT 'cashfree',
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    )`;
    
    try {
        await db.query(query);
        console.log("  cashfree clinics accounts table created successfully or already exists.");
    } catch (err) {
        console.error("  Error creating cashfree clinic accounts table:", err);
    }
};

module.exports = { createCashfreeClinicAccountTable };