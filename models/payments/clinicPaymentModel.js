const db = require('../../db');

const createClinicPaymentsTable = async () => {
    const query = `CREATE TABLE IF NOT EXISTS clinic_payments (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT ,
        clinic_id INT  NULL,
        bill_id INT ,
        bill_type ENUM('treatment','medication') DEFAULT 'treatment',
        rzp_payment_id VARCHAR(255)  NULL,
        rzp_order_id VARCHAR(255)  NULL,
        commission_percent DECIMAL(5,2) DEFAULT 0,
        super_admin_share DECIMAL(10,2)  DEFAULT 0, 
        clinic_share DECIMAL(10,2)  DEFAULT 0,
        amount DECIMAL(10,2)  NULL,
        status ENUM('created', 'captured', 'failed', 'refunded') NOT NULL,
        settlement_status ENUM('pending','eligible','processing','settled','failed') DEFAULT 'pending',
        eligible_settlement_date DATE NULL,
        payout_id VARCHAR(50) NULL,
        payment_method VARCHAR(15),
        currency VARCHAR(20),
        rp_fee DECIMAL(10,2)  DEFAULT 0,
        tax DECIMAL(10,2)  DEFAULT 0,
        description TEXT,
        card_id VARCHAR(50),
        bank VARCHAR(60),
        wallet VARCHAR(70),
        vpa VARCHAR(100),
        bank_transaction_id VARCHAR(50),
        payment_captured_time VARCHAR(13),
        error_code VARCHAR(50),
        error_description TEXT,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_clinic_id (clinic_id)
    )`;
    
    try {
        await db.query(query);
        console.log("  payments table created successfully or already exists.");
    } catch (err) {
        console.error("  Error creating payments table:", err);
    }
};

module.exports = { createClinicPaymentsTable };