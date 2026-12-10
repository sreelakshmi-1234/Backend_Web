const db = require('../../db');
require('dotenv').config();
const { getCashfreeSandboxConfig } = require('../../utils/cashfreeSandboxConfig');
const crypto = require("crypto");
const axios = require("axios");
const {sendNotification} = require('../../utils/sendNotification');
const {
  sendEmail
} = require("../../utils/brevoService");
const fs = require("fs");
const path = require("path");
const htmlPath = path.join(__dirname, "payment-received.html");
let html = fs.readFileSync(htmlPath, "utf8");
const {generateInvoiceId} = require('../../utils/invoiceHelper');

exports.createOrder = async (req, res,next) => {
  const authUser = req.user;
  const { bill_id, amount } = req.body;
  const total_amount = amount;

  if (!bill_id || !amount) {
    return res.status(400).json({ success: false, message: "bill_id and amount are required" });
  }
  if(amount<1){
    return res.status(200).json({success:false,message:"amount must be greater than 1"});
  }
  try {
    let billQuery = `SELECT id, user_id, clinic_id, amount, total_amount, paid_amount, item_type FROM bills WHERE id = ?`;
    const billParams = [bill_id];

    if (authUser.role_id === 7) {
      // Patient paying for their own bill
      billQuery += ` AND user_id = ?`;
      billParams.push(authUser.id);
    } else if (authUser.branch_id && [2, 3, 4, 5].includes(authUser.role_id)) {
      // Clinic staff collecting payment for their clinic's bill
      billQuery += ` AND clinic_id = ?`;
      billParams.push(authUser.branch_id);
    }

    const [[bill]] = await db.query(billQuery, billParams);
    
    if (!bill) {
      return res.status(200).json({ success: false, message: "Bill not found" });
    }

    const patient_user_id = bill.user_id;
    const [[getuser]] = await db.query(
      `SELECT full_name, email, phone_country_code, phone_number FROM users WHERE id = ?`,
      [patient_user_id]
    );

    const bill_type = bill.item_type;

    // 2. Validate against due: net payable amount after discount (bill.amount)
    const effectiveTotal = bill.amount !== null && bill.amount !== undefined ? Number(bill.amount) : Number(bill.total_amount);
    const dueAmount = Math.max(0, effectiveTotal - Number(bill.paid_amount || 0));
    if (total_amount > dueAmount) {
      return res.status(400).json({ 
        success: false, 
        message: `Overpayment not allowed. Remaining due: ${dueAmount}` 
      });
    }

    const orderId = "CFORD_" + Date.now() + "_" + Math.random().toString(36).substr(2, 5);

    const cashfreeConfig = await getCashfreeSandboxConfig();
    const headers = cashfreeConfig.headers;
    const expiryMinutes = 20;
    const expiryTime = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString(); 
    const orderRequest = {
      order_id: orderId,
      order_amount: total_amount,
      order_currency: "INR",
      order_expiry_time: expiryTime,
      customer_details: {
        customer_id: String(patient_user_id),
        customer_email: getuser?.email || "patient@atidi.com",
        customer_phone: getuser?.phone_number || "9999999999",
      },
      order_meta: {
        return_url: `https://yourdomain.com/payment-success?order_id={order_id}`,
      },
    };

    const cashfreeUrl = `${cashfreeConfig.baseUrl}/orders`;

    const response = await axios.post(cashfreeUrl, orderRequest, { headers });
    const orderData = response.data;
    // console.log(orderData);

    const [paymentResult] = await db.query(
      `INSERT INTO clinic_payments_cashfree (user_id, clinic_id, bill_id, bill_type, amount, order_id, status) 
       VALUES (?, ?, ?, ?, ?, ?, 'created')`,
      [patient_user_id, bill.clinic_id, bill.id, bill_type, total_amount, orderId]
    );
    const payment_id = paymentResult.insertId;

    await db.query(
      `INSERT INTO bill_item_payments (bill_id, razorpay_payment_id, payment_id, amount) VALUES (?, ?, ?, ?)`,
      [bill.id, payment_id, payment_id, total_amount]
    );

    return res.json({ 
      success: true, 
      phone_number: getuser?.phone_number || null,
      orderData, 
      payment_id, 
      dueAmount, 
      image: process.env.IMAGE_BASE_URL + "/atidi-files/clinics/2/images/1759735610024-571e2e68.png",
      name: "ATIDI NRIS CARE" 
    });
  } catch (error) {
    console.error("Cashfree order creation failed:", { name: error?.name, code: error?.code, status: error?.response?.status });
    next(error);
    //res.status(500).json({ success: false, error: err.message });
  }
};


// Helper to calculate business day (skips Saturday and Sunday)
function getNextBusinessDay(daysToAdd = 1) {
  const d = new Date();
  let added = 0;
  while (added < daysToAdd) {
    d.setDate(d.getDate() + 1);
    const dayOfWeek = d.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      added++;
    }
  }
  return d.toISOString().slice(0, 10);
}

exports.verifyPayment = async (req, res,next) => {
  try {
    const { order_id, payment_id } = req.body;
   
    if (!order_id) {
      return res.status(400).json({ success: false, message: "order_id is required" });
    }
    const cashfreeConfig = await getCashfreeSandboxConfig();
    const getorder = await axios.get(
      `${cashfreeConfig.baseUrl}/orders/${order_id}/payments`,
      {
        headers: cashfreeConfig.headers,
      }
    );

const payments = getorder.data;
console.log(payments)
if (!Array.isArray(payments) || payments.length === 0) {
  return res.status(404).json({
    success: false,
    message: "No payments found for this order_id",
  });
}


const gpayment = payments.sort(
  (a, b) => new Date(b.payment_completion_time) - new Date(a.payment_completion_time)
)[0];

//console.log("Latest payment:", gpayment);

   
    const url = `${cashfreeConfig.baseUrl}/orders/${order_id}/payments/${gpayment.cf_payment_id}`;

    const response = await axios.get(url, {
      headers: cashfreeConfig.headers,
    });
    const paymentDetails = response.data;
                       let payment_gateway_details= paymentDetails.payment_gateway_details;
                       let error_details=paymentDetails.error_details===null?{}:paymentDetails.error_details;
                       let payment_surcharge=paymentDetails.payment_surcharge;
                      //  let payment_method = paymentDetails.payment_method?.[paymentDetails.payment_group] || {};
                      // Extract payment_method safely regardless of group mismatch
                      let payment_method = {};

                      if (paymentDetails.payment_method) {
                        const groupKey = paymentDetails.payment_group;

                        if (groupKey && paymentDetails.payment_method[groupKey]) {
                       
                          payment_method = paymentDetails.payment_method[groupKey];
                        } else {
                          
                          const methods = Object.values(paymentDetails.payment_method);
                          if (methods.length > 0) {
                            payment_method = methods[0];
                          } else {
                            payment_method = paymentDetails.payment_method; 
                          }
                        }
                      } else {
                        payment_method = {};
                      }

                      // console.log(payment_gateway_details,error_details,payment_surcharge,payment_method)
   // console.log("payment_details",paymentDetails);
    if (paymentDetails.payment_status == "SUCCESS") {
      //return res.status(400).json({ error: "Payment not successful or not found" });
    
     
    // 2. Find the payment record
    const [paymentRows] = await db.query(
      "SELECT * FROM clinic_payments_cashfree WHERE order_id = ?",
      [order_id]
    );
    if (!paymentRows.length) {
      return res.status(404).json({ error: "Payment record not found" });
    }
    const payment = paymentRows[0];
    const invoice_id=await generateInvoiceId(payment);
    if(payment.status=="captured" ) return res.json({ success: true,message: "Payment verified & applied to bill",});
   // console.log("payment",payment);
 const [billRows] = await db.query(
      "SELECT bill_id FROM bill_item_payments WHERE payment_id = ?",
      [payment.id]
    );
    //console.log("billRows",billRows);
    if (!billRows.length) {
      return res.status(404).json({ error: "Bill item payment record not found" });
    }
     const [BillRecords] = await db.query(
      "SELECT id,commission_percent,clinic_id,item_type,bill_id FROM bills WHERE id = ?",
      [billRows[0].bill_id]
    );

    let commissionPercent = Number(BillRecords[0]?.commission_percent || 0);
    let paymentAmt = Number(payment.amount || 0);
    let superAdminShare = 0;
    let clinicShare = paymentAmt;
    let bill_type = BillRecords[0]?.item_type;
    const bill_type_id = billRows[0]?.bill_id;
    const nbill_id = BillRecords[0]?.bill_id;
    if (bill_type === 'treatment') {
      superAdminShare = (paymentAmt * commissionPercent) / 100;
      clinicShare = paymentAmt - superAdminShare;
    }
   
    const eligibleSettlementDate = getNextBusinessDay(1);
   
    const settlementStatus = bill_type === 'treatment' ? 'pending_approval' : 'approved';
    try {
      await db.query( 
        `UPDATE clinic_payments_cashfree 
         SET payment_id=?, commission_percent=?, super_admin_share=?, clinic_share=?, 
             status='captured', settlement_status=?, eligible_settlement_date=?,invoice_id=?
         WHERE id=?`,
        [
          gpayment.cf_payment_id,
          bill_type === 'treatment' ? commissionPercent : 0,
          superAdminShare,
          clinicShare,
          settlementStatus,
          eligibleSettlementDate,
          invoice_id,
          payment.id,
        ]
      );
    } catch (statusErr) {
      if (statusErr.code === 'ER_DATA_TRUNCATED' || statusErr.message?.includes('settlement_status') || statusErr.errno === 1265) {
        console.warn("⚠️ settlement_status column truncated. Attempting auto-alter or fallback:", statusErr.message);
        try {
          await db.query("ALTER TABLE clinic_payments_cashfree MODIFY COLUMN settlement_status VARCHAR(50) NOT NULL DEFAULT 'pending'");
          await db.query( 
            `UPDATE clinic_payments_cashfree 
             SET payment_id=?, commission_percent=?, super_admin_share=?, clinic_share=?, 
                 status='captured', settlement_status=?, eligible_settlement_date=?,invoice_id=?
             WHERE id=?`,
            [
              gpayment.cf_payment_id,
              bill_type === 'treatment' ? commissionPercent : 0,
              superAdminShare,
              clinicShare,
              settlementStatus,
              eligibleSettlementDate,
              invoice_id,
              payment.id,
            ]
          );
        } catch (repairErr) {
          console.warn("Auto-alter failed, falling back to 'pending':", repairErr.message);
          await db.query( 
            `UPDATE clinic_payments_cashfree 
             SET payment_id=?, commission_percent=?, super_admin_share=?, clinic_share=?, 
                 status='captured', settlement_status='pending', eligible_settlement_date=?,invoice_id=?
             WHERE id=?`,
            [
              gpayment.cf_payment_id,
              bill_type === 'treatment' ? commissionPercent : 0,
              superAdminShare,
              clinicShare,
              eligibleSettlementDate,
              invoice_id,
              payment.id,
            ]
          );
        }
      } else {
        throw statusErr;
      }
    }

    if (bill_type === 'treatment') {
      try {
        const [superAdmins] = await db.query("SELECT id FROM users WHERE role_id = 1 AND delete_status = 0");
        for (const sa of superAdmins) {
          await sendNotification(
            sa.id,
            `Treatment Payment Split Approval - Bill #${nbill_id || bill_type_id}`,
            `Payment of Rs.${payment.amount} received. Platform Share: Rs.${superAdminShare.toFixed(2)}, Clinic Share: Rs.${clinicShare.toFixed(2)}. Approval required in Bills tab.`,
            bill_type_id,
            "bills",
            BillRecords[0].clinic_id
          );
        }
      } catch (notifErr) {
        console.error("Failed to notify super admin for split approval:", notifErr.message);
      }
    }
    await db.query(`UPDATE clinic_payments_cashfree SET 
                       
                       bank_reference_id=?,
                       international_payment=?,
                       payment_group=?,
                       payment_method=?,
                       payment_gateway_details=?,
                       error_details=?,
                       payment_surcharge=?,
                       payment_time=?,
                       payment_captured_time=?,
                       status=?,
                       currency=?
                       WHERE order_id=?
                       `,
                      [ 
                        paymentDetails.bank_reference,
                        paymentDetails.international_payment?.international===false?"false":"true",
                        paymentDetails.payment_group,
                        JSON.stringify(payment_method),
                        JSON.stringify(payment_gateway_details),
                        JSON.stringify(error_details),
                        JSON.stringify(payment_surcharge),
                        paymentDetails.payment_time,
                        paymentDetails.payment_completion_time,
                        "captured",
                        paymentDetails.payment_currency,
                        order_id
                      ])

   
    await db.query(
      `UPDATE bill_item_payments 
       SET status='captured' 
       WHERE razorpay_payment_id=? OR payment_id=?`,
      [payment.id, payment.id]
    );


await db.query(
  `UPDATE bills 
   SET paid_amount = paid_amount + ?
   WHERE id = ?`,
  [Number(payment.amount), payment.bill_id]
);


await db.query(
  `UPDATE bills 
   SET status = CASE 
                  WHEN paid_amount >= COALESCE(amount, total_amount) THEN 'paid'
                  ELSE 'partially_paid'
                END
   WHERE id = ?`,
  [payment.bill_id]
);

    console.log("asldkfgnoadn",payment);
    console.log(payment.amount);
    const [getusers] = await db.query(`SELECT u.id, u.full_name, u.role_id,u.email
FROM users u
JOIN clinic_admins ca ON ca.user_id = u.id
WHERE ca.branch_id = ? AND u.status = 0 AND u.delete_status = 0
UNION
SELECT u.id, u.full_name, u.role_id,u.email
FROM users u
JOIN receptionists r ON r.user_id = u.id
WHERE r.branch_id = ? AND u.status = 0 AND u.delete_status = 0
UNION
SELECT u.id, u.full_name, u.role_id,u.email
FROM users u
WHERE u.role_id IN (1, 6, 8) AND u.status = 0 AND u.delete_status = 0
UNION
SELECT u.id, u.full_name, u.role_id,u.email
FROM users u 
WHERE u.id=?
`,[BillRecords[0].clinic_id,BillRecords[0].clinic_id,req.user.id]);
   const user_Id = req.user.id;
    res.json({
      success: true,
      message: "Payment verified & applied to bill", 
      superAdminShare,
      clinicShare,
    });

    const [[updatedBillData]] = await db.query(
      `SELECT amount, total_amount, paid_amount FROM bills WHERE id = ?`,
      [payment.bill_id]
    );
    const billTotal = Number(updatedBillData?.amount || updatedBillData?.total_amount || 0);
    const billPaid = Number(updatedBillData?.paid_amount || 0);
    const billDue = Math.max(0, billTotal - billPaid);
    const paymentNotifMsg = billDue > 0
      ? `Payment of ₹${payment.amount} for ${nbill_id} is successful. Total Paid: ₹${billPaid.toFixed(2)} / ₹${billTotal.toFixed(2)} (Due: ₹${billDue.toFixed(2)})`
      : `Payment of ₹${payment.amount} for ${nbill_id} is successful. Bill fully paid (Total: ₹${billTotal.toFixed(2)})`;

    (async()=>{
      try{
        const patientName= getusers.find(item=>item.role_id==7)?.full_name || "Patient";
        const uniqueUsersMap = new Map();
        for (const u of getusers) {
          if (u && u.id && !uniqueUsersMap.has(u.id)) {
            uniqueUsersMap.set(u.id, u);
          }
        }
        if (user_Id && !uniqueUsersMap.has(user_Id)) {
          try {
            await sendNotification(user_Id,"Payment Successful",paymentNotifMsg,bill_type_id,"payments",BillRecords[0].clinic_id);
          } catch (payerErr) {
            console.error("  Failed to notify payer:", payerErr.message);
          }
        }
        for (const user of uniqueUsersMap.values()) {
          try {
            await sendNotification(user.id,"Payment Successful",paymentNotifMsg,bill_type_id,"payments",BillRecords[0].clinic_id);
          } catch (uErr) {
            console.error(`  Failed to send payment notification to user ${user.id}:`, uErr.message);
          }
          if(user.role_id==2 && user.email){
            try {
              const [getclinic] =await db.query(`SELECT c.clinic_name 
                                                    FROM clinics c 
                                                    JOIN clinic_admins ca ON ca.branch_id=c.id 
                                                    WHERE ca.user_id=?`,[user.id]);
              await sendEmail({
                to: user.email,
                subject: `Payment Received –  ${nbill_id}`,
                htmlContent: html
                  .replace("{{PATIENT_NAME}}", patientName)
                  .replace("{{BILL_ID}}", nbill_id)
                  .replace("{{AMOUNT}}", payment.amount)
                  .replace("{{PAYMENT_MODE}}", paymentDetails.payment_group?.replace("_", " "))
                  .replace("{{PAYMENT_ID}}", gpayment.cf_payment_id)
                  .replace("{{ORDER_ID}}", order_id)
                  .replace("{{PAYMENT_TIME}}", paymentDetails.payment_completion_time)
                  .replace("{{CLINIC_NAME}}", getclinic.length>0?getclinic[0].clinic_name:"")
                  .replace("{{BREVO_ATIDI_NAME}}", process.env.BREVO_ATIDI_NAME || "ATIDI NRI CARE")
              });
            } catch (emailErr) {
              console.error(`  Failed to send payment email to clinic admin ${user.id}:`, emailErr.message);
            }
          }
        }
    } catch (notifyErr) {
    console.error("  Notification Error:", notifyErr);
  }
      })();
    }
    else if(paymentDetails.payment_status == "PENDING"){
      await db.query(`UPDATE clinic_payments_cashfree SET 
                       bank_reference_id=?,
                       international_payment=?,
                       payment_group=?,
                       payment_method=?,
                       payment_gateway_details=?,
                       error_details=?,
                       payment_surcharge=?,
                       payment_time=?,
                       payment_captured_time=?,
                       status=?,
                       currency=?
                       WHERE order_id=?
                       `,
                      [paymentDetails.bank_reference,
                        paymentDetails.international_payment?.international===false?"false":"true",
                        paymentDetails.payment_group,
                        JSON.stringify(payment_method),
                        JSON.stringify(payment_gateway_details),
                        JSON.stringify(error_details),
                        JSON.stringify(payment_surcharge),
                        paymentDetails.payment_time,
                        paymentDetails.payment_completion_time,
                        "pending",
                        paymentDetails.payment_currency,
                        order_id
                      ])
                      return res.status(200).json({success:true,message:"payment pending",});
    }
    else{
      await db.query(`UPDATE clinic_payments_cashfree SET 
                       bank_reference_id=?,
                       international_payment=?,
                       payment_group=?,
                       payment_method=?,
                       payment_gateway_details=?,
                       error_details=?,
                       payment_surcharge=?,
                       payment_time=?,
                       payment_captured_time=?,
                       status=?,
                       currency=?
                       WHERE order_id=?
                       `,
                      [paymentDetails.bank_reference,
                        paymentDetails.international_payment?.international===false?"false":"true",
                        paymentDetails.payment_group,
                        JSON.stringify(payment_method),
                        JSON.stringify(payment_gateway_details),
                        JSON.stringify(error_details),
                        JSON.stringify(payment_surcharge),
                        paymentDetails.payment_time,
                        paymentDetails.payment_completion_time,
                        paymentDetails.is_captured===false?"failed":"captured",
                        paymentDetails.payment_currency,
                        order_id
                      ])
                      return res.status(200).json({success:false,message:"payment failed",error:paymentDetails.error_details});
    }
  } catch (error) {
    console.error("Cashfree payment verification failed:", { name: error?.name, code: error?.code, status: error?.response?.status });
    return res.status(500).json({ success: false, error: "Payment verification failed", message: error.message });
  }
};

exports.cashfreeWebhook = async (req, res,next) => {
  try {
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body.toString("utf8")
      : req.rawBody;
    const timestamp = req.headers["x-webhook-timestamp"];
    const signature = req.headers["x-webhook-signature"];

    if (
      typeof rawBody !== "string" ||
      typeof timestamp !== "string" ||
      !timestamp ||
      typeof signature !== "string" ||
      !signature
    ) {
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    const cashfreeConfig = await getCashfreeSandboxConfig();
    const webhookSecret = cashfreeConfig.headers["x-client-secret"];
    if (typeof webhookSecret !== "string" || !webhookSecret) {
      throw new Error("Cashfree webhook signing secret unavailable");
    }

    const expectedSignature = crypto
      .createHmac("sha256", webhookSecret)
      .update(timestamp + rawBody, "utf8")
      .digest("base64");
    const receivedBytes = Buffer.from(signature, "utf8");
    const expectedBytes = Buffer.from(expectedSignature, "utf8");

    if (
      receivedBytes.length !== expectedBytes.length ||
      !crypto.timingSafeEqual(receivedBytes, expectedBytes)
    ) {
      return res.status(400).json({ message: "Invalid webhook signature" });
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ message: "Invalid webhook payload" });
    }

    const order_id = event?.data?.order?.order_id;
    if (!order_id) return res.status(400).json({ message: "order_id missing" });

    const getorder = await axios.get(
      `${cashfreeConfig.baseUrl}/orders/${order_id}/payments`,
      {
        headers: cashfreeConfig.headers,
      }
    );

    const payments = getorder.data;

    if (!Array.isArray(payments) || payments.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No payments found for this order_id",
      });
    }

    const gpayment = payments.sort(
      (a, b) => new Date(b.payment_completion_time) - new Date(a.payment_completion_time)
    )[0];


    const url = `${cashfreeConfig.baseUrl}/orders/${order_id}/payments/${gpayment.cf_payment_id}`;

    const response = await axios.get(url, {
      headers: cashfreeConfig.headers,
    });

    const paymentDetails = response.data;
    const payment_status = paymentDetails.payment_status;

  
    let payment_gateway_details = paymentDetails.payment_gateway_details;
    let error_details = paymentDetails.error_details || {};
    let payment_surcharge = paymentDetails.payment_surcharge || {};

    let payment_method = {};
    if (paymentDetails.payment_method) {
      const groupKey = paymentDetails.payment_group;
      if (groupKey && paymentDetails.payment_method[groupKey]) {
        payment_method = paymentDetails.payment_method[groupKey];
      } else {
        const methods = Object.values(paymentDetails.payment_method);
        payment_method = methods[0] || paymentDetails.payment_method;
      }
    }


    const [paymentRows] = await db.query(
      "SELECT * FROM clinic_payments_cashfree WHERE order_id = ?",
      [order_id]
    );

    if (!paymentRows.length) {
      return res.status(404).json({ message: "Payment record not found" });
    }

    const payment = paymentRows[0];
    if (payment.status === "captured") {
      return res.status(200).json({
        success: true,
        message: "Payment already captured, ignoring subsequent webhook",
      });
    }
    const invoice_id=await generateInvoiceId(payment);

    if (payment_status === "SUCCESS") {

     
      const [billRows] = await db.query(
        "SELECT bill_id FROM bill_item_payments WHERE payment_id = ?",
        [payment.id]
      );
      if (!billRows.length)
        return res.status(404).json({ message: "Bill item payment not found" });

      const bill_id = billRows[0].bill_id;

      const [BillRecords] = await db.query(
        "SELECT id,commission_percent,clinic_id,item_type,bill_id,user_id FROM bills WHERE id = ?",
        [bill_id]
      );
      const [[user]] = await db.query(
        "SELECT role_id,id,email,full_name FROM users WHERE id = ?",
        [BillRecords[0].user_id]
      );
      const userfull_name=user.full_name;
      const bill = BillRecords[0];
      const nbill_id=BillRecords[0].bill_id;

     
      let superAdminShare = 0;
      let clinicShare = Number(payment.amount);

      const webhookCommPercent = Number(bill.commission_percent || 0);
      const webhookPaymentAmt = Number(payment.amount || 0);
      if (bill.item_type === "treatment") {
        superAdminShare = (webhookPaymentAmt * webhookCommPercent) / 100;
        clinicShare = webhookPaymentAmt - superAdminShare;
      }

      const eligibleSettlementDate = getNextBusinessDay(1);
 
      
      const webhookSettlementStatus = bill.item_type === "treatment" ? "pending_approval" : "approved";
      const webhookUpdateParams = [
        paymentDetails.cf_payment_id,
        bill.item_type === "treatment" ? bill.commission_percent : 0,
        superAdminShare,
        clinicShare,
        webhookSettlementStatus,
        eligibleSettlementDate,
        paymentDetails.bank_reference,
        paymentDetails.international_payment?.international === false ? "false" : "true",
        paymentDetails.payment_group,
        JSON.stringify(payment_method),
        JSON.stringify(payment_gateway_details),
        JSON.stringify(error_details),
        JSON.stringify(payment_surcharge),
        paymentDetails.payment_time,
        paymentDetails.payment_completion_time,
        paymentDetails.payment_currency,
        invoice_id,
        payment.id,
      ];
      const webhookUpdateQuery = `UPDATE clinic_payments_cashfree SET 
            payment_id=?, 
            commission_percent=?, 
            super_admin_share=?, 
            clinic_share=?, 
            status='captured', 
            settlement_status=?,
            eligible_settlement_date=?,
            bank_reference_id=?,
            international_payment=?,
            payment_group=?,
            payment_method=?,
            payment_gateway_details=?,
            error_details=?,
            payment_surcharge=?,
            payment_time=?,
            payment_captured_time=?,
            currency=?,
            invoice_id=?
         WHERE id=?`;

      try {
        await db.query(webhookUpdateQuery, webhookUpdateParams);
      } catch (whErr) {
        if (whErr.code === 'ER_DATA_TRUNCATED' || whErr.message?.includes('settlement_status') || whErr.errno === 1265) {
          console.warn("⚠️ Webhook settlement_status column truncated. Attempting auto-alter or fallback:", whErr.message);
          try {
            await db.query("ALTER TABLE clinic_payments_cashfree MODIFY COLUMN settlement_status VARCHAR(50) NOT NULL DEFAULT 'pending'");
            await db.query(webhookUpdateQuery, webhookUpdateParams);
          } catch (repairErr) {
            console.warn("Webhook auto-alter failed, falling back to 'pending':", repairErr.message);
            const fallbackParams = [...webhookUpdateParams];
            fallbackParams[4] = 'pending';
            await db.query(webhookUpdateQuery, fallbackParams);
          }
        } else {
          throw whErr;
        }
      }
      // console.log(JSON.stringify(payment_method));
      console.log(" payment_gateway_details.gateway_payment_id,", payment_gateway_details.gateway_payment_id,)

      if (bill.item_type === "treatment") {
        try {
          const [superAdmins] = await db.query("SELECT id FROM users WHERE role_id = 1 AND delete_status = 0");
          for (const sa of superAdmins) {
            await sendNotification(
              sa.id,
              `Treatment Payment Split Approval - Bill #${nbill_id || bill.bill_id}`,
              `Payment of Rs.${payment.amount} received. Platform Share: Rs.${superAdminShare.toFixed(2)}, Clinic Share: Rs.${clinicShare.toFixed(2)}. Approval required in Bills tab.`,
              bill.id,
              "bills",
              bill.clinic_id
            );
          }
        } catch (saErr) {
          console.error("Failed to notify super admin:", saErr.message);
        }
      }
     
      await db.query(
        `UPDATE bills SET paid_amount = paid_amount + ? WHERE id=?`,
        [payment.amount, bill_id]
      );
      await db.query(
        `UPDATE bills SET status = 
          CASE WHEN paid_amount >= COALESCE(amount, total_amount) THEN 'paid' 
          ELSE 'partially_paid' END 
         WHERE id=?`,
        [bill_id]
      );

      await db.query(
        `UPDATE bill_item_payments SET status='captured' WHERE payment_id=? OR razorpay_payment_id=?`,
        [payment.id, payment.id]
      );

      const [[webhookUpdatedBill]] = await db.query(
        `SELECT amount, total_amount, paid_amount FROM bills WHERE id = ?`,
        [bill_id]
      );
      const whTotal = Number(webhookUpdatedBill?.amount || webhookUpdatedBill?.total_amount || 0);
      const whPaid = Number(webhookUpdatedBill?.paid_amount || 0);
      const whDue = Math.max(0, whTotal - whPaid);
      const whNotifMsg = whDue > 0
        ? `Payment of ₹${payment.amount} for bill ${nbill_id} is successful. Total Paid: ₹${whPaid.toFixed(2)} / ₹${whTotal.toFixed(2)} (Due: ₹${whDue.toFixed(2)})`
        : `Payment of ₹${payment.amount} for bill ${nbill_id} is successful. Bill fully paid (Total: ₹${whTotal.toFixed(2)})`;

      (async () => {
        try {
          const [branchUsers] = await db.query(
        `SELECT u.id,u.role_id,u.email FROM users u
         JOIN clinic_admins ca ON ca.user_id=u.id
         WHERE ca.branch_id=? AND u.status=0 AND u.delete_status=0
         UNION
         SELECT u.id,u.role_id,u.email FROM users u
         JOIN receptionists r ON r.user_id=u.id
         WHERE r.branch_id=? AND u.status=0 AND u.delete_status=0
         UNION
         SELECT u.id,u.role_id,u.email FROM users u
         WHERE u.role_id IN (1, 6, 8) AND u.status=0 AND u.delete_status=0`,
        [bill.clinic_id, bill.clinic_id]
      );
      const uniqueBranchUsersMap = new Map();
      for (const u of branchUsers) {
        if (u && u.id && !uniqueBranchUsersMap.has(u.id)) {
          uniqueBranchUsersMap.set(u.id, u);
        }
      }

      for (const user of uniqueBranchUsersMap.values()) {
            try {
              await sendNotification(
                user.id,
                "Payment Successful",
                whNotifMsg,
                bill_id,
                "payments",
                bill.clinic_id
              );
            } catch (uErr) {
              console.error(`  Failed to send payment notification to user ${user.id}:`, uErr.message);
            }

            if(user.role_id==2 && user.email){
              try {
                const [getclinic] =await db.query(`SELECT c.clinic_name 
                                                      FROM clinics c 
                                                      JOIN clinic_admins ca ON ca.branch_id=c.id 
                                                      WHERE ca.user_id=?`,[user.id]);
                await sendEmail({
                  to: user.email,
                  subject: `Payment Received –  ${nbill_id}`,
                  htmlContent: html
                    .replace("{{PATIENT_NAME}}", userfull_name)
                    .replace("{{BILL_ID}}", nbill_id)
                    .replace("{{AMOUNT}}", payment.amount)
                    .replace("{{PAYMENT_MODE}}", paymentDetails.payment_group?.replace("_", " "))
                    .replace("{{PAYMENT_ID}}", gpayment.cf_payment_id)
                    .replace("{{ORDER_ID}}", order_id)
                    .replace("{{PAYMENT_TIME}}", paymentDetails.payment_completion_time)
                    .replace("{{CLINIC_NAME}}", getclinic.length>0?getclinic[0].clinic_name:"")
                    .replace("{{BREVO_ATIDI_NAME}}", process.env.BREVO_ATIDI_NAME || "ATIDI NRI CARE")
                });
              } catch (emailErr) {
                console.error(`  Failed to send payment email to clinic admin ${user.id}:`, emailErr.message);
              }
            }
          }
        } catch (err) {
          console.error("Notification error:", err);
        }
      })();

      return res.json({
        success: true,
        message: "Payment captured successfully",
      });
    }

    if (payment_status === "PENDING") {
      await db.query(
        `UPDATE clinic_payments_cashfree SET 
            status='pending',
            bank_reference_id=?,
            international_payment=?,
            payment_group=?,
            payment_method=?,
            payment_gateway_details=?,
            error_details=?,
            payment_surcharge=?,
            payment_time=?,
            payment_captured_time=?,
            currency=?
         WHERE id=?`,
        [
          paymentDetails.bank_reference,
          paymentDetails.international_payment?.international === false ? "false" : "true",
          paymentDetails.payment_group,
          JSON.stringify(payment_method),
          JSON.stringify(payment_gateway_details),
          JSON.stringify(error_details),
          JSON.stringify(payment_surcharge),
          paymentDetails.payment_time,
          paymentDetails.payment_completion_time,
          paymentDetails.payment_currency,
          payment.id,
        ]
      );

      return res.json({ success: true, message: "payment pending" });
    }


    await db.query(
      `UPDATE clinic_payments_cashfree SET 
            status='failed',
            bank_reference_id=?,
            international_payment=?,
            payment_group=?,
            payment_method=?,
            payment_gateway_details=?,
            error_details=?,
            payment_surcharge=?,
            payment_time=?,
            payment_captured_time=?,
            currency=?
         WHERE id=?`,
      [
        paymentDetails.bank_reference,
        paymentDetails.international_payment?.international === false ? "false" : "true",
        paymentDetails.payment_group,
        JSON.stringify(payment_method),
        JSON.stringify(payment_gateway_details),
        JSON.stringify(error_details),
        JSON.stringify(payment_surcharge),
        paymentDetails.payment_time,
        paymentDetails.payment_completion_time,
        paymentDetails.payment_currency,
        payment.id,
      ]
    );

    return res.json({ success: false, message: "payment failed", error: error_details });

  } catch (error) {
    console.error("Webhook Error:", error);
    next(error)
    // return res.status(500).json({ message: "Webhook processing error" });
  }
};

