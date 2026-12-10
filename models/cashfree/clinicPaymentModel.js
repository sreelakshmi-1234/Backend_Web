const db = require('../../db');

const createClinicPaymentsCashfreeTable = async () => {
    const query = `CREATE TABLE IF NOT EXISTS clinic_payments_cashfree (
        id INT AUTO_INCREMENT PRIMARY KEY,
        user_id INT ,
        clinic_id INT  NULL,
        bill_id INT ,
        bill_type ENUM('treatment','medication') DEFAULT 'treatment',
        payment_id VARCHAR(255)  NULL,
        order_id VARCHAR(255)  NULL,
        commission_percent DECIMAL(5,2) DEFAULT 0,
        super_admin_share DECIMAL(10,2)  DEFAULT 0, 
        clinic_share DECIMAL(10,2)  DEFAULT 0,
        amount DECIMAL(10,2)  NULL,
        status ENUM('created', 'captured', 'failed', 'refunded') NOT NULL,
        currency VARCHAR(20),
        description TEXT,
        bank_reference_id VARCHAR(50),
        international_payment ENUM('true','false') DEFAULT 'false',
        payment_group VARCHAR(50),
        payment_method JSON,
        payment_gateway_details JSON,
        error_details JSON,
        payment_surcharge JSON,
        payment_time DATETIME,
        payment_captured_time DATETIME,
        type ENUM('cashfree','razorpay') DEFAULT 'cashfree',
        settlement_status ENUM('pending','pending_approval','approved','eligible','processing','settled','failed') DEFAULT 'pending',
        eligible_settlement_date DATE NULL,
        payout_id VARCHAR(50) NULL,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        invoice_id VARCHAR(50) DEFAULT NULL,
        INDEX idx_clinic_id (clinic_id)
    )`;
    
    try {
        await db.query(query);
        console.log("  cashfree payments table created successfully or already exists.");
    } catch (err) {
        console.error("  Error creating payments table:", err);
    }
};

module.exports = { createClinicPaymentsCashfreeTable };