const db = require("../../db");
const axios = require("axios");
require("dotenv").config();
const {sendNotification} = require('../../utils/sendNotification')
//   Cashfree Sandbox URLs
const CF_BASE_URL = process.env.CASHFREE_ENV=="prod"?"https://api.cashfree.com/payout":"https://sandbox.cashfree.com/payout"// For /transfers (v2024-01-01)
const CF_AUTH_BASE_URL = "https://payout-gamma.cashfree.com/payout/v1.2"; 
const CF_CLIENT_ID = process.env.CF_PAYOUT_CLIENT_ID;
const CF_CLIENT_SECRET = process.env.CF_PAYOUT_CLIENT_SECRET;


async function getCashfreeToken() {
  if (!CF_CLIENT_ID || !CF_CLIENT_SECRET) {
    console.error("Environment variables missing:", {
      clientId: CF_CLIENT_ID ? `Set (partially hidden): ${CF_CLIENT_ID.slice(-4)}` : "Missing",
      clientSecret: CF_CLIENT_SECRET ? `Set (partially hidden): ${CF_CLIENT_SECRET.slice(-4)}` : "Missing"
    });
    throw new Error("Missing CF_PAYOUT_CLIENT_ID or CF_PAYOUT_CLIENT_SECRET in environment variables");
  }

  const url = `https://payout-${process.env.CASHFREE_ENV=="prod"?`api`:`gamma`}.cashfree.com/payout/v1/authorize`;
  const options = {
    method: "POST",
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'X-Client-Id': CF_CLIENT_ID,
      'X-Client-Secret': CF_CLIENT_SECRET,
    },
    body: undefined
  };

  try {
    const response = await fetch(url, options);
    const data = await response.json();
   // console.log("Auth response:", JSON.stringify(data, null, 2));

    if (!response.ok) {
      throw new Error(`Auth request failed: ${data.message || response.statusText} (Status: ${response.status})`);
    }

    if (!data?.data?.token) {
      throw new Error(`No token received from Cashfree auth endpoint. Response: ${JSON.stringify(data)}`);
    }

    return data.data.token;
  } catch (err) {
    console.error("Auth error details:", {
      message: err.message,
      response: err.response?.data
    });
    throw new Error(`Auth failed: ${err.message}`);
  }
}


async function getBalance(token) {
  const url = `https://payout-${process.env.CASHFREE_ENV=="prod"?`api`:`gamma`}.cashfree.com/payout/v1.2/getBalance`;
  const options = {
    method: "GET",
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'X-Client-Id': CF_CLIENT_ID,
      'X-Client-Secret': CF_CLIENT_SECRET,
    },
    body: undefined
  };

  try {
    const response = await fetch(url, options);
    const data = await response.json();
   // console.log("Balance response:", JSON.stringify(data, null, 2));

    if (!response.ok) {
      throw new Error(`Balance check failed: ${data.message || response.statusText} (Status: ${response.status})`);
    }

    if (!data?.data?.availableBalance) {
      throw new Error(`No balance data received. Response: ${JSON.stringify(data)}`);
    }
    return Number(data.data.availableBalance) || 0;
  } catch (err) {
    console.error("Balance error details:", {
      message: err.message,
      response: err.response?.data
    });
    throw new Error(`Balance check failed: ${err.message}`);
  }
}

async function sendPayout(token, beneId, amount, referenceId) {
  const url = `${CF_BASE_URL}/transfers`;
  const payload = {
    transfer_id: referenceId,
    transfer_amount: amount,
    beneficiary_details: {
      beneficiary_id: beneId
    },
    transfer_mode:amount<450000?"imps":"NEFT", // or "NEFT"/"UPI"
    transfer_remarks: "Clinic Settlement"
  };

  const options = {
    method: "POST",
    headers: {
      'Accept': 'application/json',
      'Content-Type': 'application/json',
      'x-api-version': '2024-01-01',
      'x-client-id': CF_CLIENT_ID,
      'x-client-secret': CF_CLIENT_SECRET,
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify(payload)
  };

  try {
    const response = await fetch(url, options);
    console.log("response ",response);
    const data = await response.json();
    console.log("data",data);
    console.log("Transfer response:", JSON.stringify(data, null, 2));

    if (!response.ok) {
      throw new Error(`Transfer failed: ${data.message || data.sub_code || response.statusText} (Status: ${response.status})`);
    }

    // if (data.status !== "FAILED" || data.status !== "REJECTED") {
    //   throw new Error(data.message || "Payout request failed");
    // }

    return data;
  } catch (err) {
    console.error("Payout error details:", {
      message: err.message,
      response: err.response?.data
    });
    throw new Error(`Payout failed: ${err.message}`);
  }
}


const sendClinicPayout = async (req, res,next) => {
  try {
    const { clinic_id, amount } = req.body;

   
    const [rows] = await db.query(
      `SELECT * FROM cashfree_clinic_accounts WHERE clinic_id = ? AND status = 0 AND verification_status = 'verified'`,
      [clinic_id]
    );
    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Verified clinic not found" });
    }

    const clinic = rows[0];
    const beneId = clinic.payout_account_id;

    if (!beneId) {
      return res.status(400).json({ success: false, message: "No beneficiary ID found for clinic" });
    }

    // Send payout
    const token = await getCashfreeToken();
    const transferId = `payout_${clinic_id}_${Date.now()}`;
    const payoutResp = await sendPayout(token, beneId, amount, transferId);

    res.json({ success: true, payout: payoutResp });
  } catch (error) {
    console.error("  sendClinicPayout Error:", {
      status: error.response?.status,
      data: error.response?.data,
      message: error.message,
    });
    next(error);
   // res.status(500).json({ success: false, message: "Payout failed", error: error.message });
  }
};


async function processSettlements() {
  const [rows] = await db.query(
    `SELECT cp.*, ca.payout_account_id, ca.bank_account_number, ca.bank_ifsc, ca.commission_percent
    FROM clinic_payments_cashfree cp
    JOIN cashfree_clinic_accounts ca ON cp.clinic_id = ca.clinic_id
    JOIN clinics c ON cp.clinic_id = c.id AND c.status = 0 AND c.delete_status = 0
    WHERE cp.settlement_status IN ('approved','failed') 
    AND cp.eligible_settlement_date <= CURDATE()
    AND cp.status = 'captured'
    AND ca.verification_status = 'verified'
    AND ca.status = 0
    AND cp.clinic_share>1
    ORDER BY cp.created_at ASC`
  );

  if (!rows.length) {
    console.log("  No settlements to process today");
    return;
  }

  let token;
  try {
    token = await getCashfreeToken();
  } catch (err) {
    console.error("  Failed to get auth token:", err.message);
    return;
  }

  let availableBalance;
  try {
    availableBalance = await getBalance(token);
    console.log("Available Cashfree balance:", availableBalance);
  } catch (err) {
    console.error("  Failed to fetch balance:", err.message);
    return;
  }

  for (const row of rows) {
    try {
      const requiredAmount = Number(row.clinic_share);
      if (Number(availableBalance) < requiredAmount + 10) {
        console.log(`  Skipping ${row.id}: insufficient balance`);
        continue;
      }

      const beneId = row.payout_account_id;
      if (!beneId) {
        console.log(`  Skipping ${row.id}: no beneficiary ID`);
        continue;
      }

      const transferId = `settlement_${row.id}_${Date.now()}`;
      const payoutResp = await sendPayout(token, beneId, requiredAmount, transferId);
      console.log("payoutRespp",payoutResp)
   const payout_status = ["FAILED", "REJECTED"].includes(payoutResp.status)?"failed":payoutResp.status==="SUCCESS"?"settled":"processing";
    const settlement_status = payoutResp.status===["RECEIVED","PENDING"].includes(payoutResp.status)
                                               ?"PENDING"
                                               :payoutResp.status==="SUCCESS"
                                                                  ?"COMPLETED"
                                                                  :payoutResp.status==="FAILED"?"FAILED":payoutResp.status==="REJECTED"
                                                                                                                             ?"REJECTED"
                                                                                                                             :payoutResp.status==="APPROVAL_PENDING"
                                                                                                                             ?"APPROVAL_PENDING":"FAILED";
      await db.query(
        `UPDATE clinic_payments_cashfree SET settlement_status = ?, payout_id = ? WHERE id = ?`,
        [payout_status, payoutResp.transfer_id || transferId, row.id]
      );

      await db.query(
        `INSERT INTO cf_settlements 
        (payment_id,clinic_id,amount,payout_status,status_code,
        status_description,payout_id,cf_payout_id,account_id,fees,
        tax,utr,mode,account_number,ifsc_code,
        initiated_on,updated_on,fund_source_id)
        VALUES (?,?,?,?,?,
                ?,?,?,?,?,
                ?,?,?,?,?,
                ?,?,?)`,
        [
          row.id,
          row.clinic_id,
          payoutResp.transfer_amount,
          payoutResp.status,
          payoutResp.status_code,
          payoutResp.status_description,
          payoutResp.transfer_id,
          payoutResp.cf_transfer_id,
          payoutResp.beneficiary_details.beneficiary_id,
          payoutResp.status==="SUCCESS"?payoutResp.transfer_service_charge:0,
          payoutResp.status==="SUCCESS"?payoutResp.transfer_service_tax:0,
          payoutResp.status==="SUCCESS" || payoutResp.status==="PENDING"?payoutResp.transfer_utr:null,
          payoutResp.transfer_mode,
          payoutResp.status==="SUCCESS" || payoutResp.status==="PENDING" || payoutResp.status==="FAILED"?
                 payoutResp.beneficiary_details.beneficiary_instrument_details.bank_account_number:null,
          payoutResp.status==="SUCCESS" || payoutResp.status==="PENDING" || payoutResp.status==="FAILED"?
                 payoutResp.beneficiary_details.beneficiary_instrument_details.bank_ifsc:null,    
          payoutResp.added_on,
          payoutResp.updated_on,
          payoutResp.fundsource_id    
        ]
      );
      
      console.log(`  Payout initiated for clinic_payment ${row.id}`);
      availableBalance -= requiredAmount;
      if(payoutResp.status==="SUCCESS"){
        const [[bill]]= await db.query(`SELECT bill_id FROM bills WHERE id=?`,[row.bill_id]);
          const [getadmins] = await db.query(
                    `SELECT u.id,u.email,u.full_name,c.created_at
                                       FROM clinics c
                                      JOIN clinics mc ON c.clinic_id = mc.branch_id
                                      LEFT JOIN clinic_admins ca ON mc.id=ca.branch_id
                                      LEFT JOIN users  u ON  u.id=ca.user_id
                                       AND u.status=0 AND u.delete_status=0
                                        WHERE c.id=?`,
                    [row.clinic_id]
                  );  
          if(getadmins.length>0){
      for(const adm of getadmins){
        if(adm.id)
         await sendNotification(adm.id,`Payout Successful-${bill.bill_id}`,`Payout of Rs.${requiredAmount} is Successful to Account xxxxx${String(row.bank_account_number).slice(-4)} for transaction with Payment ID ${row.payment_id}`,row.bill_id,"bills",row.clinic_id);
      }
    }   
  }
    } catch (error) {
      const errorMessage = error.response?.data?.message || error.message || "Transfer error";
      console.error(`  Settlement failed for ${row.id}:`, {
        status: error.response?.status,
        data: error.response?.data,
        message: error.message,
      });
      await db.query(
        `UPDATE clinic_payments_cashfree SET settlement_status = 'failed', description = ? WHERE id = ?`,
        [errorMessage, row.id]
      );
      continue;
    }
  }
}


const updatePayoutStatus = async (req, res,next) => {
  try {
    const payload = req.body;
    // return res.status(200).json({success:true});
    if(payload?.event === "LOW_BALANCE_ALERT"){
      return res.status(200).json({success:true});
    }
    const eventType = payload?.type;
    const data = payload?.data;
    console.log("  Webhook payload received:", JSON.stringify(payload, null, 2));
    console.log("evetType",eventType);
    if (!eventType || !data) {
      console.warn("  Missing event type or data in webhook payload");
      return res.status(400).json({ success: false, message: "Missing event type or data" });
    }
    const event = data.type;

    //const payoutId = data.transfer_id; // internal payout ID
    const payoutId = data.cf_transfer_id; // Cashfree payout ID
    const status = data.status || eventType;
    const statusCode = data.status_code || null;
    const statusDesc = data.status_description || null;
    const updatedOn = data.updated_on || new Date();
    // Map Cashfree events to settlement status
    let settlementStatus;
    let payoutstatus;
    let acc_no;
    let ifsc;
    let transfer_service_charge;
    let transfer_service_tax;
    let transfer_mode;
    let transfer_utr;
    switch (eventType) {
      case "TRANSFER_ACKNOWLEDGED":
        settlementStatus = "processing";
        payoutstatus= "PENDING";
        acc_no=data.beneficiary_details.beneficiary_instrument_details.bank_account_number;
        ifsc=data.beneficiary_details.beneficiary_instrument_details.bank_ifsc;
        transfer_service_charge=data.transfer_service_charge;
        transfer_service_tax=data.transfer_service_tax;
        transfer_mode=data.transfer_mode;
        transfer_utr=data.transfer_utr;
        break;
      case "TRANSFER_SUCCESS":
        settlementStatus = "settled";
        payoutstatus= "SUCCESS"
        acc_no=data.beneficiary_details.beneficiary_instrument_details.bank_account_number;
        ifsc=data.beneficiary_details.beneficiary_instrument_details.bank_ifsc;
        transfer_service_charge=data.transfer_service_charge;
        transfer_service_tax=data.transfer_service_tax;
        transfer_mode=data.transfer_mode;
        transfer_utr=data.transfer_utr;
        break;
      case "TRANSFER_FAILED":
        settlementStatus = "failed";
         payoutstatus="FAILED";
         acc_no=data.beneficiary_details.beneficiary_instrument_details.bank_account_number;
        ifsc=data.beneficiary_details.beneficiary_instrument_details.bank_ifsc;
        transfer_service_charge=data.transfer_service_charge;
        transfer_service_tax=data.transfer_service_tax;
        transfer_mode=data.transfer_mode;
        transfer_utr=data.transfer_utr;
         break;
      case "TRANSFER_REVERSED":
        settlementStatus = "pending";
        payoutstatus="REVERSED";
        acc_no=data.beneficiary_details.beneficiary_instrument_details.bank_account_number;
        ifsc=data.beneficiary_details.beneficiary_instrument_details.bank_ifsc;
         break;
      case "TRANSFER_REJECTED":
        settlementStatus = "failed";
        payoutstatus="REJECTED";
        break;
      default:
        console.warn("  Unhandled Cashfree payout event:", eventType);
        return res.status(200).json({ success: true, message: "Event ignored" });
    }

    // Update cf_settlements table
  
    let updatequery=`UPDATE cf_settlements 
       SET payout_status = ?, status_code = ?, status_description = ?, updated_on = ?`;
       let updateparams = [payoutstatus, statusCode, statusDesc, updatedOn];
       if(eventType=='TRANSFER_ACKNOWLEDGED' || eventType=='TRANSFER_SUCCESS' ||  eventType=='TRANSFER_FAILED'){
        updatequery+=`,account_number=?,ifsc_code=?,utr=?,fees=?,tax=?,mode=?`;
        updateparams.push(acc_no,ifsc,transfer_utr,transfer_service_charge,transfer_service_tax,transfer_mode);
       }  
      
       updatequery+=` WHERE cf_payout_id = ?`;
       updateparams.push(payoutId);
      await db.query(updatequery,updateparams);
    // Update clinic_payments_cashfree table
    await db.query(
      `UPDATE clinic_payments_cashfree 
       SET settlement_status = ? 
       WHERE payout_id = ?`,
      [settlementStatus, data.transfer_id]
    );
    // console.log("settlementStatus",settlementStatus,"payoutId",payoutId);
    // console.log(`  Updated payout ${payoutId} → status: ${settlementStatus}`);
    if(payoutstatus==="SUCCESS"){
      const [[getpayment]] =  await db.query(`SELECT cp.payment_id,cp.clinic_id,cp.bill_id,cp.clinic_share,cs.account_number 
                                                 FROM clinic_payments_cashfree cp 
                                                 JOIN cf_settlements cs ON cp.payout_id=cs.payout_id
                                                 WHERE cp.payout_id = ?
                                                 LIMIT 1`,data.transfer_id);
      if(getpayment){
                    const [[bill]]= await db.query(`SELECT bill_id FROM bills WHERE id=?`,[getpayment.bill_id]);
          const [getadmins] = await db.query(
                    `SELECT u.id,u.email,u.full_name,c.created_at
                                       FROM clinics c
                                      JOIN clinics mc ON c.clinic_id = mc.branch_id
                                       JOIN clinic_admins ca ON mc.id=ca.branch_id
                                       JOIN users  u ON  u.id=ca.user_id
                                       AND u.status=0 AND u.delete_status=0
                                        WHERE c.id=?`,
                    [getpayment.clinic_id]
                  );  
          if(getadmins.length>0){
      for(const adm of getadmins){
        if(adm.id)
         await sendNotification(adm.id,`Payout Successful-${bill.bill_id}`,`Payout of Rs.${getpayment.clinic_share} is Successful to Account xxxxx${String(getpayment.account_number).slice(-4)} for transaction with Payment ID ${getpayment.payment_id}`,getpayment.bill_id,"bills",getpayment.clinic_id);

      }
    }  
    }
  }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("  Error in Cashfree webhook handler:", error);
    // return res.status(500).json({ success: false, message: "Server error" });
    next(error);
  }
};

module.exports = { sendClinicPayout, processSettlements, updatePayoutStatus, getCashfreeToken, sendPayout };