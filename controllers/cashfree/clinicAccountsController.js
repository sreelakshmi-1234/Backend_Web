const db = require("../../db");
require("dotenv").config();
const CASHFREE_BASE_URL = process.env.CASHFREE_BASE_URL;
// const CASHFREE_BASE_URL = "https://sandbox.cashfree.com/payout";
// const CASHFREE_BASE_URL = "https://api.cashfree.com/payout";
const CASHFREE_CLIENT_ID = process.env.CF_PAYOUT_CLIENT_ID;
const CASHFREE_CLIENT_SECRET = process.env.CF_PAYOUT_CLIENT_SECRET;
let cachedToken = null;
let tokenExpiry = null;

async function getCashfreeToken() {
  if (!CASHFREE_CLIENT_ID || !CASHFREE_CLIENT_SECRET) {
    console.error("Environment variables missing:", {
      clientId: CASHFREE_CLIENT_ID ? `Set (partially hidden): ${CASHFREE_CLIENT_ID.slice(-4)}` : "Missing",
      clientSecret: CASHFREE_CLIENT_SECRET ? `Set (partially hidden): ${CASHFREE_CLIENT_SECRET.slice(-4)}` : "Missing",
    });
    throw new Error("Missing CF_PAYOUT_CLIENT_ID or CF_PAYOUT_CLIENT_SECRET in environment variables");
  }

  
  if (cachedToken && tokenExpiry && Date.now() < tokenExpiry) {
    return cachedToken;
  }

  const url =process.env.CASHFREE_ENV=="sandbox"?`https://payout-gamma.cashfree.com/payout/v1/authorize`:`https://payout-api.cashfree.com/payout/v1/authorize`;
  const options = {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Client-Id": CASHFREE_CLIENT_ID,
      "X-Client-Secret": CASHFREE_CLIENT_SECRET,
    },
  };

  try {
    const response = await fetch(url, options);
    const data = await response.json();

    if (!response.ok) {
      throw new Error(`Auth request failed: ${data.message || response.statusText} (Status: ${response.status})`);
    }

    if (!data?.data?.token) {
      throw new Error(`No token received from Cashfree auth endpoint. Response: ${JSON.stringify(data)}`);
    }

   
    cachedToken = data.data.token;
    tokenExpiry = Date.now() + 25 * 60 * 1000;

    return cachedToken;
  } catch (err) {
    console.error("Auth error details:", {
      message: err.message,
      response: err.response?.data,
    });
    throw new Error(`Auth failed: ${err.message}`);
  }
}


async function getPayoutsHeaders() {
  const token = await getCashfreeToken();
  return {
    Accept: "application/json",
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
  };
}



const addBeneficiary = async (beneData) => {
  // console.log(beneData);
  const url = `${CASHFREE_BASE_URL}/beneficiary`;
  const options = {
    method: "POST",
     headers: {
    'x-api-version': '2024-01-01',
    'x-client-id': CASHFREE_CLIENT_ID,
    'x-client-secret': CASHFREE_CLIENT_SECRET,
    'Content-Type': 'application/json'
  },
    body:JSON.stringify(beneData),
  };

  const response = await fetch(url, options);
  // console.log(response)
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      `Add beneficiary failed: ${
        errorData.message || response.statusText
      } (Status: ${response.status})`
    );
  }
  return response.json();
};


const verifyBeneficiary = async (beneficiaryId) => {
  // console.log(beneficiaryId);
  const url = `${CASHFREE_BASE_URL}/beneficiary?beneficiary_id=${beneficiaryId}`;
  const options = {
    method: 'GET',
     headers: {
    'x-api-version': '2024-01-01',
    'x-client-id': CASHFREE_CLIENT_ID,
    'x-client-secret': CASHFREE_CLIENT_SECRET
  },
  body: undefined
  };

  const response = await fetch(url, options);
  // console.log("response",response);
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      `Verify failed: ${errorData.message || response.statusText} (Status: ${
        response.status
      })`
    );
  }
  return response.json();
};


const getBeneficiaryStatus = async (beneficiaryId) => {
  const url = `${CASHFREE_BASE_URL}/beneficiary?beneficiary_id=${beneficiaryId}`;
  const options = {
    method: "GET",
    headers: getPayoutsHeaders(),
  };

  const response = await fetch(url, options);
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    throw new Error(
      `Get status failed: ${
        errorData.message || response.statusText
      } (Status: ${response.status})`
    );
  }
  return response.json();
};

// const createOrUpdateClinic = async (req, res) => {
//   const { clinic_id, id, name, email, phone, account_name, account_number, ifsc, commission_percent } = req.body;

//   try {
//     let existing;

//     // if (id) {
//     //   // Fetch specific record if id is provided
//     //   const [rows] = await db.query(
//     //     "SELECT * FROM cashfree_clinic_accounts WHERE id = ? LIMIT 1",
//     //     [id]
//     //   );
//     //   existing = rows[0];
//     //   if (!existing) {
//     //     return res.status(404).json({ success: false, message: "Clinic record not found for the given ID" });
//     //   }
//     // } else {
//       // Fetch active record for the clinic
//       const [rows] = await db.query(
//         "SELECT * FROM cashfree_clinic_accounts WHERE clinic_id = ? AND status = 0 LIMIT 1",
//         [clinic_id]
//       );
//       existing = rows[0];
//     // }
//      const [[getclinic]] = await db.query(`SELECT mc.id FROM clinics c
//                                             LEFT JOIN clinics mc ON c.clinic_id=mc.branch_id
//                                              WHERE c.id=?`,[clinic_id]);
//      if(!getclinic){
//       return res.status(200).json({success:false,message:"Clinic Not Found"});
//      }
//      if(getclinic.id===clinic_id) {
//        const [rows] = await db.query(
//         "SELECT * FROM cashfree_clinic_accounts WHERE clinic_id = ? AND status = 0 LIMIT 1",
//         [clinic_id]
//       );
//       existing = rows[0];
//      }
//     //    No existing record → create new
//     if (!existing) {
//       const beneficiaryId = `CLINIC_${clinic_id}_${Date.now()}`;
//       const beneData = {
//         beneficiary_id: beneficiaryId,
//         beneficiary_name: account_name,
//         beneficiary_contact_details: { beneficiary_email: email, beneficiary_phone: phone, beneficiary_address: "Clinic Beneficiary Account" },
//         beneficiary_instrument_details: { bank_account_number: account_number, bank_ifsc: ifsc }
//       };

//       let cashfreeResponse;
//       try { cashfreeResponse = await addBeneficiary(beneData); }
//       catch (err) { return res.status(400).json({ success: false, message: "Failed to add beneficiary", details: err.message }); }

//       let cashfreeStatus = cashfreeResponse.beneficiary_status || "PENDING";
//       let verificationStatus = cashfreeStatus === "VERIFIED" ? "verified" :
//                                cashfreeStatus === "FAILED" ? "failed" : "pending";

//       try {
//         const verifyResponse = await verifyBeneficiary(beneficiaryId);
//         cashfreeStatus = verifyResponse.beneficiary_status || cashfreeStatus;
//         verificationStatus = cashfreeStatus === "VERIFIED" ? "verified" :
//                              cashfreeStatus === "FAILED" ? "failed" : "pending";
//       } catch {}

//       await db.query(
//         `INSERT INTO cashfree_clinic_accounts
//           (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
//          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
//         [clinic_id, name, email, phone, account_name, account_number, ifsc, commission_percent, beneficiaryId, verificationStatus]
//       );

//       return res.json({ success: true, message: "Clinic onboarded (new record)", beneficiary_id: beneficiaryId, verification_status: verificationStatus });
//     }

//     //   Check if account_number or IFSC changed → create new record

//      const isAccountChanged = existing.bank_account_number !== account_number || existing.bank_ifsc !== ifsc;

//     if (isAccountChanged) {
//       await db.query("UPDATE cashfree_clinic_accounts SET status = 1 WHERE id = ?", [existing.id]);

//       const beneficiaryId = `CLINIC_${clinic_id}_${Date.now()}`;
//       const beneData = {
//         beneficiary_id: beneficiaryId,
//         beneficiary_name: account_name,
//         beneficiary_contact_details: { beneficiary_email: email, beneficiary_phone: phone, beneficiary_address: "Clinic Beneficiary Account" },
//         beneficiary_instrument_details: { bank_account_number: account_number, bank_ifsc: ifsc }
//       };

//       let cashfreeResponse;
//       try { cashfreeResponse = await addBeneficiary(beneData); }
//       catch (err) { return res.status(400).json({ success:false, message:"Failed to add beneficiary", details: err.message }); }

//       let cashfreeStatus = cashfreeResponse.beneficiary_status || "PENDING";
//       let verificationStatus = cashfreeStatus === "VERIFIED" ? "verified" :
//                                cashfreeStatus === "FAILED" ? "failed" : "pending";

//       try {
//         const verifyResponse = await verifyBeneficiary(beneficiaryId);
//         cashfreeStatus = verifyResponse.beneficiary_status || cashfreeStatus;
//         verificationStatus = cashfreeStatus === "VERIFIED" ? "verified" :
//                              cashfreeStatus === "FAILED" ? "failed" : "pending";
//       } catch {}

//       await db.query(
//         `INSERT INTO cashfree_clinic_accounts
//           (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
//          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
//         [clinic_id, name, email, phone, account_name, account_number, ifsc, commission_percent, beneficiaryId, verificationStatus]
//       );

//       return res.json({ success: true, message: "Account details changed — new record created", beneficiary_id: beneficiaryId, verification_status: verificationStatus });
//     }

//     //     Other fields changed → just update existing record
//     const isOtherChanged =
//       existing.name !== name ||
//       existing.email !== email ||
//       existing.phone !== phone ||
//       existing.bank_account_name !== account_name ||
//       existing.commission_percent !== commission_percent;

//     if (isOtherChanged) {
//       await db.query(
//         `UPDATE cashfree_clinic_accounts SET name = ?, email = ?, phone = ?, bank_account_name = ?, commission_percent = ? WHERE id = ?`,
//         [name, email, phone, account_name, commission_percent, existing.id]
//       );

//       return res.json({ success: true, message: "Clinic updated (details only, account unchanged)", verification_status: existing.verification_status });
//     }

//     //   Nothing changed
//     return res.json({ success: true, message: "No changes detected", verification_status: existing.verification_status });

//   } catch (err) {
//     console.error("Error onboarding/updating clinic:", err.message);
//     res.status(500).json({ success: false, message: err.message });
//   }
// };
const createOrUpdateClinic = async (req, res, next) => {
  const {
    clinic_id,
    id,
    name,
    email,
    phone,
    account_name,
    account_number,
    ifsc,
    commission_percent,
    phone_country_code,
  } = req.body;

  try {

    if (
      clinic_id &&
      commission_percent &&
      !name &&
      !email &&
      !phone &&
      !account_name &&
      !account_number &&
      !ifsc
    ) {
      const [result] = await db.query(
        `UPDATE cashfree_clinic_accounts 
         SET commission_percent = ? 
         WHERE clinic_id = ? AND status = 0`,
        [commission_percent, clinic_id]
      );

      if (result.affectedRows > 0) {
        return res.json({
          success: true,
          message: "Commission percent updated successfully",
        });
      } else {
        return res.status(404).json({
          success: false,
          message:
            "No active account found for this clinic to update commission",
        });
      }
    }

    //   Fetch existing active record
    const [rows] = await db.query(
      "SELECT * FROM cashfree_clinic_accounts WHERE clinic_id =? AND status=0",
      [clinic_id]
    );
    const existing = rows[0];
  // console.log(existing);
    
    if (!existing) {
      const [[getclinic]] = await db.query(
        `SELECT mc.clinic_id FROM clinics c 
                                            LEFT JOIN clinics mc ON c.clinic_id=mc.branch_id 
                                             WHERE c.id=?`,
        [clinic_id]
      );
      if (!getclinic) {
        return res
          .status(200)
          .json({ success: false, message: "Clinic Not Found" });
      }
      const [getclinicId] = await db.query(
        `SELECT id FROM clinics WHERE clinic_id=?`,
        [getclinic.clinic_id]
      );
      const clinicIds = getclinicId.map((item) => item.id);
      // console.log(clinicIds);
      const [rows] = await db.query(
        "SELECT * FROM cashfree_clinic_accounts WHERE clinic_id IN(?) AND bank_account_number=? AND bank_ifsc=?",
        [clinicIds, account_number, ifsc]
      );
      const existing = rows[0];
      // console.log("existiing",existing);
      if (!existing) {
        const beneficiaryId = `CLINIC_${clinic_id}_${Date.now()}`;
        const beneData = {
          beneficiary_id: beneficiaryId,
          beneficiary_name: account_name,
          beneficiary_contact_details: {
            beneficiary_email: email,
            beneficiary_phone: phone,
            beneficiary_address: "Clinic Beneficiary Account",
          },
          beneficiary_instrument_details: {
            bank_account_number: account_number,
            bank_ifsc: ifsc,
          },
        };

        let cashfreeResponse;
        try {

          cashfreeResponse = await addBeneficiary(beneData);
        } catch (err) {
          console.log(err)
                    await db.query(
          `INSERT INTO cashfree_clinic_accounts 
          (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
         await db.query(
          `INSERT INTO cashfree_account_errors 
          (error_type,clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?,?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [err.message,
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
          return res.status(400).json({
            success: false,
            message: "Failed to add beneficiary",
            details: err.message,
          });
        }

        let cashfreeStatus = cashfreeResponse.beneficiary_status || "PENDING";
        let verificationStatus =
          cashfreeStatus === "VERIFIED"
            ? "verified"
            : cashfreeStatus === "FAILED"
            ? "failed"
            : "pending";

        try {
          const verifyResponse = await verifyBeneficiary(beneficiaryId);
          cashfreeStatus = verifyResponse.beneficiary_status || cashfreeStatus;
          verificationStatus =
            cashfreeStatus === "VERIFIED"
              ? "verified"
              : cashfreeStatus === "FAILED"
              ? "failed"
              : "pending";
        } catch {}

        await db.query(
          `INSERT INTO cashfree_clinic_accounts 
          (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
          [
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            beneficiaryId,
            verificationStatus,
          ]
        );

        return res.json({
          success: true,
          message: "Clinic onboarded (new record)",
          beneficiary_id: beneficiaryId,
          verification_status: verificationStatus,
        });
      }else{
    await db.query(
      `INSERT INTO cashfree_clinic_accounts 
      (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
      [
        clinic_id, name, email, phone, account_name, account_number, ifsc,
        commission_percent, existing.payout_account_id, existing.verification_status
      ]
    );
    
    return res.json({
      success: true,
      message: "Clinic onboarded — existing beneficiary reused",
      beneficiary_id: existing.payout_account_id,
      verification_status: existing.verification_status,
    });
  }
      
    }
    else{

const isAccountChanged =
  existing.bank_account_number !== account_number ||
  existing.bank_ifsc !== ifsc;

if (isAccountChanged) {
  

  //   Fetch all branch clinics (including main clinic)
  const [[mainClinic]] = await db.query(
    `SELECT mc.clinic_id FROM clinics c 
      LEFT JOIN clinics mc ON c.clinic_id = mc.branch_id 
     WHERE c.id = ?`,
    [clinic_id]
  );

  if (!mainClinic) {
    return res
      .status(400)
      .json({ success: false, message: "Clinic Not Found" });
  }

  const [getclinicIds] = await db.query(
    `SELECT id FROM clinics WHERE clinic_id = ? `,
    [mainClinic.clinic_id]
  );

  const clinicIds = getclinicIds.map((item) => item.id);
  // console.log(clinicIds);

  const [existingBeneRows] = await db.query(
    `SELECT payout_account_id 
       FROM cashfree_clinic_accounts 
      WHERE clinic_id IN (?) 
        AND bank_account_number = ? 
        AND bank_ifsc = ?
      LIMIT 1`,
    [clinicIds, account_number, ifsc]
  );

  let beneficiaryId;
  let verificationStatus = "pending";
  // console.log("existingBeneRows",existingBeneRows)
  if (existingBeneRows.length > 0) {
 
    const existingBeneId = existingBeneRows[0].payout_account_id;

    try {
      const verifyResponse = await verifyBeneficiary(existingBeneId);
      // console.log("verifyResponse",verifyResponse);
      const cashfreeStatus = verifyResponse.beneficiary_status;

      if (cashfreeStatus === "VERIFIED") {
        beneficiaryId = existingBeneId;
        verificationStatus = "verified";
      } else {
       
        throw new Error("Existing beneficiary not valid");
      }
    } catch {

      beneficiaryId = `CLINIC_${clinic_id}_${Date.now()}`;
      const beneData = {
        beneficiary_id: beneficiaryId,
        beneficiary_name: account_name,
        beneficiary_contact_details: {
          beneficiary_email: email,
          beneficiary_phone: phone,
          beneficiary_address: "Clinic Beneficiary Account",
        },
        beneficiary_instrument_details: {
          bank_account_number: account_number,
          bank_ifsc: ifsc,
        },
      };

      let cashfreeResponse;
      try {
        cashfreeResponse = await addBeneficiary(beneData);
      } catch (err) {
       console.log("err",err)
                            await db.query(
          `INSERT INTO cashfree_clinic_accounts 
          (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
         await db.query(
          `INSERT INTO cashfree_account_errors 
          (error_type,clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?,?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [ err.message,
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
        return res.status(400).json({
          success: false,
          message: "Failed to add new beneficiary,"+" " + err.message,
          details: err.message,
        });
      }

      const cashfreeStatus = cashfreeResponse.beneficiary_status || "PENDING";
      verificationStatus =
        cashfreeStatus === "VERIFIED"
          ? "verified"
          : cashfreeStatus === "FAILED"
          ? "failed"
          : "pending";

      try {
        const verifyResponse = await verifyBeneficiary(beneficiaryId);
        const newStatus = verifyResponse.beneficiary_status;
        verificationStatus =
          newStatus === "VERIFIED"
            ? "verified"
            : newStatus === "FAILED"
            ? "failed"
            : verificationStatus;
      } catch {}
    }
  } else {
   
    beneficiaryId = `CLINIC_${clinic_id}_${Date.now()}`;
    const beneData = {
      beneficiary_id: beneficiaryId,
      beneficiary_name: account_name,
      beneficiary_contact_details: {
        beneficiary_email: email,
        beneficiary_phone: phone,
        beneficiary_address: "Clinic Beneficiary Account",
      },
      beneficiary_instrument_details: {
        bank_account_number: account_number,
        bank_ifsc: ifsc,
      },
    };

    let cashfreeResponse;
    try {
      cashfreeResponse = await addBeneficiary(beneData);
    } catch (err) {
      console.log("error",err)
                          await db.query(
          `INSERT INTO cashfree_clinic_accounts 
          (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
         await db.query(
          `INSERT INTO cashfree_account_errors 
          (error_type,clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
         VALUES (?,?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
          [err.message,
            clinic_id,
            name,
            email,
            phone,
            account_name,
            account_number,
            ifsc,
            commission_percent,
            null,
            "failed",
          ]
        );
      return res.status(400).json({
        success: false,
        message: "Failed to add beneficiary",
        details: err.message,
      });
    }

    const cashfreeStatus = cashfreeResponse.beneficiary_status || "PENDING";
    verificationStatus =
      cashfreeStatus === "VERIFIED"
        ? "verified"
        : cashfreeStatus === "FAILED"
        ? "failed"
        : "pending";

    try {
      const verifyResponse = await verifyBeneficiary(beneficiaryId);
      const newStatus = verifyResponse.beneficiary_status;
      verificationStatus =
        newStatus === "VERIFIED"
          ? "verified"
          : newStatus === "FAILED"
          ? "failed"
          : verificationStatus;
    } catch {}
  }


  await db.query(
    `INSERT INTO cashfree_clinic_accounts 
      (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)`,
    [
      clinic_id,
      name,
      email,
      phone,
      account_name,
      account_number,
      ifsc,
      commission_percent,
      beneficiaryId,
      verificationStatus,
    ]
  );
await db.query(
    "UPDATE cashfree_clinic_accounts SET status = 1 WHERE id = ?",
    [existing.id]
  );
  return res.json({
    success: true,
    message:
      existingBeneRows.length > 0
        ? "Account changed — existing beneficiary reused"
        : "Account changed — new beneficiary created",
    beneficiary_id: beneficiaryId,
    verification_status: verificationStatus,
  });
 
}
  else{
    const [updateResult] = await db.query(
      `UPDATE cashfree_clinic_accounts
       SET 
         name = ?,
         email = ?,
         phone = ?,
         bank_account_name = ?,
         commission_percent = ?
       WHERE clinic_id = ? AND status = 0`,
      [
        name || existing.name,
        email || existing.email,
        phone || existing.phone,
        account_name || existing.bank_account_name,
        commission_percent || existing.commission_percent,
        clinic_id,
      ]
    );

    if (updateResult.affectedRows > 0) {
      return res.json({
        success: true,
        message: "Clinic details updated successfully",
      });
    } else {
      return res.json({
        success: false,
        message: "No changes made to clinic record",
      });
    }
  }
    }
  } catch (error) {
    console.error("Error onboarding/updating clinic:", error);
    // res.status(500).json({ success: false, message: err.message });
    next(error);
  }
};
const checkBeneficiaryExistsController = async (req, res) => {
  const { id, bank_account_number, bank_ifsc,clinic_id } = req.body;

  if (!bank_account_number || !bank_ifsc) {
    return res.status(400).json({
      success: false,
      message: "bank_account_number and bank_ifsc are required",
    });
  }

  try {
    let existing;

  
    if (id) {
      const [rows] = await db.query(
        "SELECT * FROM cashfree_clinic_accounts WHERE id = ? LIMIT 1",
        [id]
      );
      existing = rows[0];

      if (existing) {
     
        const isAccountChanged =
          existing.bank_account_number !== bank_account_number ||
          existing.bank_ifsc !== bank_ifsc;

        if (!isAccountChanged) {
         
          return res.status(200).json({
            success: true,
            message:
              "Bank account and IFSC unchanged. Skipping Cashfree verification.",
            existing_data: existing,
          });
        }
      }
    }
     if (clinic_id) {
      // Get main clinic_id for this branch (or itself)
      const [[mainClinic]] = await db.query(
        `SELECT mc.clinic_id
           FROM clinics c
           LEFT JOIN clinics mc ON c.clinic_id = mc.branch_id
          WHERE c.id = ?`,
        [clinic_id]
      );

      if (mainClinic) {
        // Get all clinic IDs under the main clinic (including branches)
        const [clinicRows] = await db.query(
          `SELECT id FROM clinics WHERE clinic_id = ? `,
          [mainClinic.clinic_id]
        );

        const clinicIds = clinicRows.map((c) => c.id);

        // Check if any of these clinics already have the bank account + IFSC
        const [existingBeneRows] = await db.query(
          `SELECT * FROM cashfree_clinic_accounts 
           WHERE clinic_id IN (?) 
             AND bank_account_number = ? 
             AND bank_ifsc = ? 
           LIMIT 1`,
          [clinicIds, bank_account_number, bank_ifsc]
        );

        if (existingBeneRows.length > 0) {
          return res.status(200).json({
            success: true,
            message: "Bank account already exists for this clinic network",
            existing_data: existingBeneRows[0],
          });
        }
      }
    }

   
    // const ifscUrl = "https://sandbox.cashfree.com/verification/ifsc";
    // const ifscOptions = {
    //   method: "POST",
    //   headers: {
    //     "x-client-id": CASHFREE_CLIENT_ID,
    //     "x-client-secret": CASHFREE_CLIENT_SECRET,
    //     "Content-Type": "application/json",
    //   },
    //   body: JSON.stringify({
    //     verification_id: `${Date.now()}`,
    //     ifsc: bank_ifsc,
    //   }),
    // };
    const ifscUrl = `https://payout-api.cashfree.com/payout/v1/ifsc/${bank_ifsc}`;
    const ifscOptions = {
      method: "GET",
      headers: {
        "x-client-id": CASHFREE_CLIENT_ID,
        "x-client-secret": CASHFREE_CLIENT_SECRET,
        "Content-Type": "application/json",
      },
      // body: JSON.stringify({
      //   verification_id: `${Date.now()}`,
      //   ifsc: bank_ifsc,
      // }),
    };

    const ifscResponse = await fetch(ifscUrl, ifscOptions);
    const ifscData = await ifscResponse.json();
    //  console.log("ifscResponse",ifscResponse);

    if (ifscResponse.status !== 200) {
      return res.status(400).json({
        success: false,
        message: "Invalid IFSC code or IFSC verification failed",
        data: ifscData,
      });
    }

  
    const beneficiaryUrl = `https://${process.env.CASHFREE_ENV=="sandbox"?`sandbox`:`api`}.cashfree.com/payout/beneficiary?bank_account_number=${bank_account_number}&bank_ifsc=${bank_ifsc}`;
    const beneficiaryOptions = {
      method: "GET",
      headers: {
        "x-api-version": "2024-01-01",
        "x-client-id": CASHFREE_CLIENT_ID,
        "x-client-secret": CASHFREE_CLIENT_SECRET,
        "Content-Type": "application/json",
      },
    };

    const response = await fetch(beneficiaryUrl, beneficiaryOptions);
    const data = await response.json();

    const result = {
      success: true,
      ifsc_details: ifscData.data,
    };
    // console.log(response)
    if (response.statusText=="OK" && response.status === 200) {
      result.beneficiary_found = true;
      result.beneficiary_data = data.data;
      result.message = "Beneficiary already exists and IFSC verified successfully";
      return res.status(200).json({ success: false,message:"Beneficiary already exists and IFSC verified successfully" ,result });
    } else if (response.status === 404 || data?.subCode === "404") {
      result.beneficiary_found = false;
      result.message = "No beneficiary found for this account/IFSC";
      return res.status(200).json({ success: true, result });
    } else {
      return res.status(response.status || 500).json({
        success: false,
        message: data.message || "Failed to check beneficiary",
        error: data,
        ifsc_details: ifscData.data,
      });
    }
  } catch (error) {
    console.error("  Error checking beneficiary:", error);
    return res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: error.message,
    });
  }
};


const checkBeneficiaryStatus = async (req, res) => {
  const { beneficiary_id } = req.params;

  try {
    const statusData = await getBeneficiaryStatus(beneficiary_id);
    const cashfreeStatus = statusData.beneficiary_status;
    const verificationStatus =
      cashfreeStatus === "VERIFIED"
        ? "verified"
        : cashfreeStatus === "FAILED"
        ? "failed"
        : "pending";

    // Update database
    await db.query(
      "UPDATE cashfree_clinic_accounts SET verification_status = ? WHERE payout_account_id = ? AND status = 0",
      [verificationStatus, beneficiary_id]
    );

    res.json({
      success: true,
      beneficiary_id,
      cashfree_status: cashfreeStatus,
      verification_status: verificationStatus,
    });
  } catch (err) {
    console.error("Status check error:", err.message);
    res.status(500).json({
      success: false,
      message: "Failed to fetch status",
      details: err.message,
    });
  }
};

const getClinicaccount = async (req, res) => {
  try {
    const clinic_id = req.user.branch_id;
    if (!clinic_id) {
      return res
        .status(400)
        .json({ success: false, message: "branch_id required" });
    }
    const query = `
                SELECT 
                    id,
                    name,
                    clinic_id,
                    commission_percent,
                    bank_account_name,
                    bank_account_number,
                    bank_ifsc,
                    active,
                    verification_status,
                    created_at,
                    updated_at
                FROM cashfree_clinic_accounts
                WHERE clinic_id = ? AND status=0
            `;

    const [rows] = await db.query(query, [clinic_id]);

    if (rows.length === 0) {
      return res
        .status(200)
        .json({ success: false, data:{clinic_id:clinic_id}, error: "Clinic not found" });
    }

    return res.status(200).json({ success: true, data: rows[0] });
  } catch (err) {
    console.error("  Error in getClinics:", err);
    return res.status(500).json({ error: "Internal server error" });
  }
};
const onboardAllClinics = async (req, res) => {
  try {

    const [clinics] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_name,
        c.email,
        c.mobile_number,
        ANY_VALUE(ca.name) AS account_name,
        ANY_VALUE(ca.email) AS account_email,
        ANY_VALUE(ca.phone) AS account_phone,
        ANY_VALUE(ca.bank_account_name) AS bank_account_name,
        ANY_VALUE(ca.bank_account_number) AS bank_account_number,
        ANY_VALUE(ca.bank_ifsc) AS bank_ifsc,
        ANY_VALUE(ca.commission_percent) AS commission_percent,
        ANY_VALUE(ca.payout_account_id) AS payout_account_id
      FROM clinics c
      LEFT JOIN cashfree_clinic_accounts ca 
        ON c.id = ca.clinic_id AND ca.status = 0
      WHERE c.delete_status = 0
      GROUP BY c.id  ORDER BY c.id ASC
      `
    );

    if (!clinics.length) {
      return res.status(404).json({
        success: false,
        message: "No active clinics found.",
      });
    }
 let payout_ids=[];
    
    for (let clinic of clinics) {
      
      
      if (payout_ids.includes[clinic.payout_account_id]) {
       
        console.log(`Clinic ${clinic.clinic_name} already onboarded`);
        continue;
      }
      else{
           payout_ids.push(clinic.payout_account_id);
      }
      if(!clinic.payout_account_id){
        console.log(`Clinic ${clinic.clinic_id} dont have benef id i.e null`)
        continue;
      }
        
          const beneficiaryUrl = `https://${process.env.CASHFREE_ENV=="sandbox"?`sandbox`:`api`}.cashfree.com/payout/beneficiary?bank_account_number=${clinic.bank_account_number}&bank_ifsc=${clinic.bank_ifsc}`;
    const beneficiaryOptions = {
      method: "GET",
      headers: {
        "x-api-version": "2024-01-01",
        "x-client-id": CASHFREE_CLIENT_ID,
        "x-client-secret": CASHFREE_CLIENT_SECRET,
        "Content-Type": "application/json",
      },
    };
    const response = await fetch(beneficiaryUrl, beneficiaryOptions);
    // console.log(response)
    if (response.statusText=="OK" && response.status === 200) {
      
      console.log(`Beneficiary already exists and IFSC verified successfullyfor ${clinic.clinic_id}`)
       continue;
    }
      const beneficiaryId = clinic.payout_account_id;

      const beneData = {
        beneficiary_id: beneficiaryId,
        beneficiary_name: clinic.bank_account_name,
        beneficiary_contact_details: {
          beneficiary_email: clinic.account_email || clinic.email,
          beneficiary_phone: clinic.account_phone || clinic.mobile_number,
          beneficiary_address: "Clinic Beneficiary Account",
        },
        beneficiary_instrument_details: {
          bank_account_number: clinic.bank_account_number,
          bank_ifsc: clinic.bank_ifsc,
        },
      };

      let cashfreeResponse;

    
      try {
        cashfreeResponse = await addBeneficiary(beneData);
      } catch (err) {
     
        // await db.query(
        //   `
        //   INSERT INTO cashfree_clinic_accounts
        //   (clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
        //   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        //   `,
        //   [
        //     clinic.clinic_id,
        //     clinic.account_name,
        //     clinic.account_email,
        //     clinic.account_phone,
        //     clinic.bank_account_name,
        //     clinic.bank_account_number,
        //     clinic.bank_ifsc,
        //     clinic.commission_percent,
        //     null,
        //     "failed",
        //   ]
        // );

        await db.query(
          `
          INSERT INTO cashfree_account_errors
          (error_type, clinic_id, name, email, phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent, payout_account_id, verification_status, status)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
          `,
          [
            err.message,
            clinic.clinic_id,
            clinic.account_name,
            clinic.account_email,
            clinic.account_phone,
            clinic.bank_account_name,
            clinic.bank_account_number,
            clinic.bank_ifsc,
            clinic.commission_percent,
            null,
            "failed",
          ]
        );
        console.log(`Failed to add beneficiary for clinic: ${clinic.clinic_name}`);
        continue; // Skip this clinic if there's an error
      }

      //   Verify beneficiary status after adding
      let cashfreeStatus = cashfreeResponse?.beneficiary_status || "PENDING";
      let verificationStatus =
        cashfreeStatus === "VERIFIED"
          ? "verified"
          : cashfreeStatus === "FAILED"
          ? "failed"
          : "pending";

      try {
        const verifyResponse = await verifyBeneficiary(beneficiaryId);
        cashfreeStatus = verifyResponse?.beneficiary_status || cashfreeStatus;
        verificationStatus =
          cashfreeStatus === "VERIFIED"
            ? "verified"
            : cashfreeStatus === "FAILED"
            ? "failed"
            : "pending";
      } catch (_) {
        console.log(`Verification failed for clinic: ${clinic.clinic_id}${clinic.clinic_name}`);
      }

      console.log(`Successfully onboarded clinic: ${clinic.clinic_id}${clinic.clinic_name}`);
    }

  
    return res.json({
      success: true,
      message: "All clinics processed",
    });
  } catch (error) {
    console.error("Error onboarding clinics:", error);
    return res.status(500).json({
      success: false,
      message: "Internal server error",
    });
  }
};

module.exports = {
  addBeneficiary,
  verifyBeneficiary,
  getBeneficiaryStatus,
  createOrUpdateClinic,
  getClinicaccount,
  checkBeneficiaryExistsController,
  onboardAllClinics
};
