const db = require('../../db');
const razorpay = require("../../config/razorpay");
require('dotenv').config();
const crypto = require("crypto");
const axios = require("axios");
const generateAndSendInvoicePDF = require('../../utils/invoiceHelper');
exports.getPaymentStatus = async (req,res) => {
  const {paymentId} = req.body;
  try {
    const response = await axios.get(
      `https://api.razorpay.com/v1/payments/${paymentId}`,
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
    console.log("Payment Status:", response.data);
    return res.status(200).json({success:true,data:response.data})
    return response.data;
  } catch (err) {
    console.error("  Error fetching payment status:", err.response?.data || err.message);
    throw new Error(`Failed to fetch payment status: ${err.response?.data?.error?.description || err.message}`);
  }
};



exports.createOrder = async (req, res) => {
  const user_id = req.user.id;
  const { bill_id, amount } = req.body;
  const total_amount = amount / 100; 

  if (!bill_id || !amount) {
    return res.status(400).json({ success: false, message: "bill_id and amount are required" });
  }

  try {
   
    const [[bill]] = await db.query(
      `SELECT id, clinic_id, amount, total_amount, paid_amount, item_type
       FROM bills 
       WHERE id = ?`,
      [bill_id]
    );

    if (!bill) {
      return res.status(200).json({ success: false, message: "Bill not found" });
    }
     const bill_type=bill.item_type;
    const [getclinicdetails] = await db.query(`SELECT * FROM clinic_accounts WHERE clinic_id=?`,[bill.clinic_id]);
    if(getclinicdetails.length===0){
            return res.status(200).json({ success: false, message: "Clinic account not found" });
    }

  
    const effectiveTotal = bill.amount !== null && bill.amount !== undefined ? Number(bill.amount) : Number(bill.total_amount);
    const dueAmount = Math.max(0, effectiveTotal - Number(bill.paid_amount || 0));
    if (total_amount > dueAmount) {
      return res.status(400).json({ 
        success: false, 
        message: `Overpayment not allowed. Remaining due: ${dueAmount}` 
      });
    }

 
    const order = await razorpay.orders.create({
      amount: amount, 
      currency: "INR",
      receipt: `order_rcptid_${Date.now()}`
    });

   
    const [paymentResult] = await db.query(
      `INSERT INTO clinic_payments (user_id, clinic_id, bill_id,bill_type, amount, rzp_order_id, status) 
       VALUES (?, ?, ?, ?, ?, ?, 'created')`,
      [user_id, bill.clinic_id, bill.id,bill_type, total_amount, order.id]
    );
    const payment_id = paymentResult.insertId;
    await db.query(
  `INSERT INTO bill_item_payments (bill_id, razorpay_payment_id, amount) VALUES (?, ?, ?)`,
  [bill.id, payment_id, total_amount]
);

    return res.json({ success: true, order, payment_id, dueAmount });
  } catch (err) {
    console.error("  Error creating order:", err);
    res.status(500).json({ success: false, error: err.message });
  }
};



exports.verifyPayment = async (req, res) => {
  try {
    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body;

  
    const hmac = crypto.createHmac("sha256", process.env.RAZORPAY_KEY_SECRET);
    hmac.update(razorpay_order_id + "|" + razorpay_payment_id);
    const generatedSignature = hmac.digest("hex");

    if (generatedSignature !== razorpay_signature) {
      return res.status(400).json({ error: "Invalid signature" });
    }

   
    const [paymentRows] = await db.query(
      "SELECT * FROM clinic_payments WHERE rzp_order_id = ?",
      [razorpay_order_id]
    );
    if (!paymentRows.length) {
      return res.status(404).json({ error: "Payment record not found" });
    }
    const payment = paymentRows[0];

    // 3. Get clinic commission
    // const [clinicRows] = await db.query(
    //   "SELECT commission_percent FROM clinic_accounts WHERE clinic_id = ?",
    //   [payment.clinic_id]
    // );
    // if (!clinicRows.length) {
    //   return res.status(404).json({ error: "Clinic not found" });
    // }
 const [billRows] = await db.query(
      "SELECT bill_id FROM bill_item_payments WHERE razorpay_payment_id = ?",
      [payment.id]
    );
    if (!billRows.length) {
      return res.status(404).json({ error: "Bill item payment record not found" });
    }
     const [BillRecords] = await db.query(
      "SELECT commission_percent,item_type FROM bills WHERE id = ?",
      [billRows[0].bill_id]
    );

    let commissionPercent = BillRecords[0].commission_percent;
    let superAdminShare=0;
    let clinicShare=payment.amount;
    let bill_type=BillRecords[0].item_type;
    if(bill_type==='treatment'){
     superAdminShare = (payment.amount * commissionPercent) / 100;
     clinicShare = payment.amount - superAdminShare;
    }
   
    const eligibleSettlementDate = new Date();
    eligibleSettlementDate.setDate(eligibleSettlementDate.getDate() + 2);
    // const paymentResponse = await axios.get(
    //     `https://api.razorpay.com/v1/payments/${razorpay_payment_id}`,
    //     {
    //     },
    //     {
    //       auth: {
    //         username: process.env.RAZORPAY_KEY_ID,
    //         password: process.env.RAZORPAY_KEY_SECRET,
    //       },
    //     }
    //   );
    //  const paymentResp = paymentResponse.data;
    //   const payment_method=paymentResp.method ;
    //   const currency=paymentResp.currency ;
    //   const rp_fee =paymentResp.fee/100 ;
    //   const tax=paymentResp.tax/100 ;
    //   const description=paymentResp.description ;
    //   const card_id=paymentResp.card_id ;
    //   const bank=paymentResp.bank ;
    //   const wallet=paymentResp.wallet ;
    //   const vpa=paymentResp.vpa ;
    //   const bank_transaction_id=paymentResp.acquirer_data.bank_transaction_id?
    //                                        paymentResp.acquirer_data.bank_transaction_id:paymentResp.acquirer_data.transaction_id?
    //                                        paymentResp.acquirer_data.transaction_id:paymentResp.upi_transaction_id?paymentResp.upi_transaction_id:null;
    //   const payment_captured_time=paymentResp.created_at ;
    //   const error_code =paymentResp.error_code ;
    //   const error_description=paymentResp.error_description ;

    await db.query( 
      `UPDATE clinic_payments 
       SET rzp_payment_id=?, commission_percent=?, super_admin_share=?, clinic_share=?, 
           status='captured', settlement_status='pending', eligible_settlement_date=? 
       WHERE id=?`,
      // `UPDATE clinic_payments 
      //  SET rzp_payment_id=?, commission_percent=?, super_admin_share=?, clinic_share=?, 
      //      status='captured', settlement_status='pending', eligible_settlement_date=? ,
      //      payment_method=?, currency=?, rp_fee=?, tax=?, description=?, card_id=?,
      //      bank=?,wallet=?, vpa=?,bank_transaction_id=?, payment_captured_time=?,
      //      error_code=?, error_description=?
      //  WHERE id=?`,
      [
        razorpay_payment_id,
        commissionPercent=bill_type=='treatment'?commissionPercent:0,
        superAdminShare,
        clinicShare,
        eligibleSettlementDate,
        // payment_method,
        // currency,
        // rp_fee,
        // tax,
        // description,
        // card_id,
        // bank,
        // wallet,
        // vpa,
        // bank_transaction_id,
        // payment_captured_time,
        // error_code,
        // error_description,
        payment.id,
      ]
    );

    
    await db.query(
      `UPDATE bill_item_payments 
       SET status='captured' 
       WHERE razorpay_payment_id=?`,
      [payment.id]
    );

   
    await db.query(
      `UPDATE bills 
       SET paid_amount = paid_amount + ?, 
           status = CASE 
                      WHEN paid_amount + ? >= COALESCE(amount, total_amount) THEN 'paid' 
                      ELSE 'partially_paid' 
                    END
       WHERE id = ?`,
      [payment.amount, payment.amount, payment.bill_id]
    );

    res.json({
      success: true,
      message: "Payment verified & applied to bill", 
      superAdminShare,
      clinicShare,
    });
  } catch (err) {
    console.error("  Payment Verification Error:", err);
    res.status(500).json({ error: "Payment verification failed" });
  }
};

// const paymentResp = await axios.get(
//         `https://api.razorpay.com/v1/payments/${razorpay_payment_id}`,
//         {
//         },
//         {
//           auth: {
//             username: process.env.RAZORPAY_KEY_ID,
//             password: process.env.RAZORPAY_KEY_SECRET,
//           },
//         }
//       );

      // const payment_method=paymentResp.method ;
      // const currency=paymentResp.currency ;
      // const rp_fee =paymentResp.fee ;
      // const tax=paymentResp.tax ;
      // const description=paymentResp.description ;
      // const card_id=paymentResp.card_id ;
      // const bank=paymentResp.bank ;
      // const wallet=paymentResp.wallet ;
      // const vpa=paymentResp.vpa ;
      // const bank_transaction_id=paymentResp.acquirer_data.bank_transaction_id?transaction_id ;
      // const payment_captured_time=paymentResp.created_at ;
      // const error_code =paymentResp.error_code ;
      // const error_description=paymentResp.error_description ;







