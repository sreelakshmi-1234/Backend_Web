const db = require("../../db");
const { createFundAccount, sendPayout } = require("../../services/razorpayClient");
const crypto = require("crypto");
const axios = require("axios");


const sendClinicPayout = async (req, res) => {
  try {
    const { clinic_id, amount } = req.body;

   
    const [clinic] = await db.query(`SELECT * FROM clinic_accounts WHERE clinic_id = ?`, [clinic_id]);
    if (!clinic.length) return res.status(404).json({ success: false, error: "Clinic not found" });
    const clinicData = clinic[0];

  
    let fundAccountId = clinicData.fund_account_id;
    if (!fundAccountId) {
      const fundAccount = await createFundAccount(clinicData.x_contact_id, clinicData);
      fundAccountId = fundAccount.id;

      await db.query(`UPDATE clinic_accounts SET x_fund_account_id = ? WHERE id = ?`, [
        fundAccountId,
        clinicData.id,
      ]);
    }

  
    const payout = await sendPayout(fundAccountId, amount);

    res.json({
      success: true,
      payout,
    });
  } catch (err) {
    console.error("  Payout Error:", err);
    res.status(500).json({ success: false, error: "Payout failed" });
  }
};



async function getBalance() {
  const resp = await axios.get("https://api.razorpay.com/v1/banking_balances", {
    auth: {
      username: process.env.RAZORPAY_KEY_ID,
      password: process.env.RAZORPAY_KEY_SECRET,
    },
  });
 // console.log(resp.data);
  return resp.data.items[0].available_amount / 100; 
}


async function processSettlements() {
 
  const [rows] = await db.query(
    `SELECT cp.*, ca.fund_account_id,ca.bank_account_number,ca.bank_ifsc,ca.commission_percent
     FROM clinic_payments cp
     JOIN clinic_accounts ca ON cp.clinic_id = ca.clinic_id
     JOIN clinics c ON cp.clinic_id = c.id AND c.status=0 AND c.delete_status=0
     WHERE cp.settlement_status = 'pending'
       AND cp.eligible_settlement_date <= CURDATE()
       AND cp.status = 'captured' 
       AND ca.verification_status='verified' AND ca.active=1
       ORDER BY cp.created_at ASC`
  );

  if (!rows.length) {
    console.log("  No eligible settlements today");
    return;
  }

 
  let availableBalance = await getBalance();
  console.log("availableBalance",availableBalance);
  for (const row of rows) {
    try {
      if (Number(availableBalance) < Number(row.clinic_share) + 10) {
        console.log(`  Skipping settlement ${row.id}, insufficient funds`);
        continue;
      }
      const bankStatus = await checkBankStatus(row.bank_ifsc);
      if (bankStatus.status === "active") {
        console.log("  Safe to create payout");
      
     
      const payoutResp = await axios.post(
        "https://api.razorpay.com/v1/payouts",
        {
          account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
          fund_account_id: row.fund_account_id,
          amount: Math.round(row.clinic_share * 100),
          currency: "INR",
          mode: "IMPS",
          purpose: "payout",
          queue_if_low_balance: true,
          reference_id: `settlement_${row.id}`,
          narration: "Clinic Settlement",
        },
        {
          auth: {
            username: process.env.RAZORPAY_KEY_ID,
            password: process.env.RAZORPAY_KEY_SECRET,
          },
        }
      );
    console.log(payoutResp.data);
      
      await db.query(
        `UPDATE clinic_payments 
         SET settlement_status = ?, payout_id = ? 
         WHERE id = ?`,
        ["processing", payoutResp.data.id, row.id]
      );
   
      await db.query(
        `INSERT INTO settlements 
          (payment_id, clinic_id, fund_account_id,amount,currency,fees,tax, rp_utr,
           reference_id,rp_mode,created_time,
           account_number, ifsc_code,
          status, rp_payout_id, rp_payout_status,status_description) 
         VALUES (?, ?, ?,?, ?,?,?,?,?,?,?, ?, ?,?,?,?,?)`,
        [row.id, row.clinic_id,row.fund_account_id, row.clinic_share,payoutResp.data.currency,
          payoutResp.data.fees/100,payoutResp.data.tax/100,payoutResp.data.utr,
          payoutResp.data.reference_id,payoutResp.data.mode,payoutResp.data.created_at,
          row.bank_account_number, row.bank_ifsc,
           "processing", payoutResp.data.id, payoutResp.data.status,payoutResp.data.status_details.description]
      );

      console.log(`  Payout initiated for payment ${row.id}`);
      availableBalance -= row.clinic_share; 
    } else {
        console.log("  Bank is in downtime, avoid payout now");
      }
    } catch (err) {
      console.error(`  Settlement failed for payment ${row.id}:`, err.response?.data || err.message);
      await db.query(
        `UPDATE clinic_payments 
         SET settlement_status = 'failed' 
         WHERE id = ?`,
        [row.id]
      );
       await db.query(
        `INSERT INTO settlements 
          (payment_id, clinic_id, amount, status) 
         VALUES (?, ?, ?, ?) 
         ON DUPLICATE KEY UPDATE status='failed'`,
        [row.id, row.clinic_id, row.clinic_share, "failed"]
      );
    }
  
  }
}

const updatepayoutstatus  = async (req, res) => {
  try {
    const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];
    const body = req.rawBody;
console.log("  Webhook received:", req.rawBody);
  console.log("Headers:", req.headers);
   
    const expectedSignature = crypto
  .createHmac("sha256", secret)
  .update(req.rawBody)
  .digest("hex");

    if (signature !== expectedSignature) {
      return res.status(400).send("Invalid signature");
    }

    const event = req.body.event;
    const payout = req.body.payload.payout.entity;

    if (event === "payout.processed") {
      await db.query(
        `UPDATE clinic_payments 
         SET settlement_status = 'settled' 
         WHERE payout_id = ?`,
        [payout.id]
      );
      await db.query(
        `UPDATE settlements 
         SET rp_payout_status = 'settled' 
         WHERE rp_payout_id = ?`,
        [payout.id]
      );
      console.log(`  Settlement settled for payout ${payout.id}`);
    }

    if (event === "payout.rejected") {
      await db.query(
        `UPDATE clinic_payments 
         SET settlement_status = 'failed' 
         WHERE payout_id = ?`,
        [payout.id]
      );
      await db.query(
        `UPDATE settlements 
         SET rp_payout_status = 'failed' 
         WHERE rp_payout_id = ?`,
        [payout.id]
      );
      console.log(`  Settlement failed for payout ${payout.id}`);
    }

    if (event === "payout.reversed") {
      await db.query(
        `UPDATE clinic_payments 
         SET settlement_status = 'failed' 
         WHERE payout_id = ?`,
        [payout.id]
      );
      await db.query(
        `UPDATE settlements 
         SET rp_payout_status = 'failed' 
         WHERE rp_payout_id = ?`,
        [payout.id]
      );
      console.log(`  Settlement reversed for payout ${payout.id}`);
    }

    res.json({ status: "ok" });
  } catch (err) {
    console.error("Webhook handler error:", err);
    res.status(500).send("Webhook handler error");
  }
};

async function checkBankStatus(ifsc) {
  try {
    const response = await axios.get(
      `https://api.razorpay.com/v1/bank_transfer/status?ifsc=${ifsc}`,
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );

    if (response.data) {
      console.log("Bank Status:", response.data);
      return response.data; 
    }
  } catch (error) {
    console.error("Error checking bank status:", error.response?.data || error.message);
    throw error;
  }
}


module.exports = {sendClinicPayout, processSettlements,processSettlements ,updatepayoutstatus};

