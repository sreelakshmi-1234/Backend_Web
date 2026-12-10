const db = require('../../db');
require('dotenv').config();
const axios = require('axios');

// status=0   -- Active
// status=1   -- InActive
// status=3   -- Request To Update Or Add
// status=4   -- Removed


const createOrUpdateClinic = async (req, res) => {
  try {
    const { clinic_id, clinic_name, account_name, account_number, ifsc, email, phone, commission_percent } = req.body;
 if(!clinic_id ||  !clinic_name || !account_name ||
   !account_number || !ifsc || !email ||  !phone ||  !commission_percent){
    return res.status(400).json({success:false,message:"Required feilds missing"});
   }
   let verification_status='pending';
    
    const contactResp = await axios.post(
      "https://api.razorpay.com/v1/contacts",
      {
        name: account_name,
        email,
        contact: phone,
        type: "vendor",
        reference_id: `clinic_${clinic_id}`,
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
// console.log("contactResp",contactResp.data);
  
    let fundAccountResp;
    try{
     fundAccountResp = await axios.post(
      "https://api.razorpay.com/v1/fund_accounts",
      {
        contact_id: contactResp.data.id,
        account_type: "bank_account",
        bank_account: {
          name: account_name,
          ifsc,
          account_number,
        },
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
  }catch (err) {
  console.error("  Error creating fund account:", err.response?.data || err.message);
  throw err; // Re-throw the error to handle it upstream
}
// let validationResp;
//   try {
//    validationResp = await axios.post(
//     "https://api.razorpay.com/v1/fund_accounts/validations",
//     {
//       account_number: process.env.RAZORPAYX_ACCOUNT_NUMBER,
//       fund_account: {
//         id: fundAccountResp.data.id,
//       },
//       amount: 100,
//       currency: "INR",
//     },
//     {
//       auth: {
//         username: process.env.RAZORPAY_KEY_ID,
//         password: process.env.RAZORPAY_KEY_SECRET,
//       },
//     }
//   );
//   console.log("Fund Account Validation Response:", validationResp.data);
 
// } catch (err) {
//   console.error("  Error validating fund account:", err.response?.data || err.message);
//   throw new Error(`Fund account validation failed: ${err.response?.data?.error?.description || err.message}`);
// }

  
//     if (validationResp.data.status !== "success") {
//       //   Delete fund account if validation fails
//       // await axios.delete(
//       //   `https://api.razorpay.com/v1/fund_accounts/${fundAccountResp.data.id}`,
//       //   {
//       //     auth: {
//       //       username: process.env.RAZORPAY_KEY_ID,
//       //       password: process.env.RAZORPAY_KEY_SECRET,
//       //     },
//       //   }
//       // );
//       verification_status='failed';
//       // return res.status(400).json({
//       //   success: false,
//       //   message: "Bank account validation failed",
//       //   details: validationResp.data,
//       // });
//     }

   
    await db.query(
      `INSERT INTO clinic_accounts 
        (clinic_id, name,email,phone, bank_account_name, bank_account_number, bank_ifsc, x_contact_id, fund_account_id, commission_percent,verification_status) 
       VALUES (?,?,?,?,?,?,?,?,?,?,?) 
       ON DUPLICATE KEY UPDATE 
        name=?,email=?,phone=?, bank_account_name=?, bank_account_number=?, bank_ifsc=?, x_contact_id=?, fund_account_id=?, commission_percent=?,verification_status=?`,
      [
        clinic_id, clinic_name,email,phone, account_name, account_number, ifsc, contactResp.data.id, fundAccountResp.data.id, commission_percent,verification_status,
        clinic_name,email,phone, account_name, account_number, ifsc, contactResp.data.id, fundAccountResp.data.id, commission_percent,verification_status
      ]
    );

    res.json({
      success: true,
      message: "Clinic onboarded successfully",
      contact_id: contactResp.data.id,
      fund_account_id: fundAccountResp.data.id,
    });

  } catch (err) {
    console.error("  Error onboarding clinic:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: err.response?.data || err.message });
  }
};


const getClinics = async (req, res) => {
    try {
        const id  = req.body?.id;
        const clinic_id = req.body?.clinic_id;
        if (id) {
           
            const query = `
                SELECT 
                    id,
                    name,
                    clinic_id,
                    commission_percent,
                    bank_account_name,
                    bank_account_number,
                    bank_ifsc,
                    x_contact_id,
                    fund_account_id,
                    active,
                    verification_status,
                    created_at,
                    updated_at
                FROM clinic_accounts 
                WHERE id = ?
            `;
            
            const [rows] = await db.query(query, [id]);
            
            if (rows.length === 0) {
                return res.status(404).json({ error: 'Clinic not found' });
            }
            
            return res.status(200).json({success:true,clinics:rows[0]});
        }else if (clinic_id) {
            
            const query = `
                SELECT 
                    id,
                    name,
                    clinic_id,
                    commission_percent,
                    bank_account_name,
                    bank_account_number,
                    bank_ifsc,
                    x_contact_id,
                    fund_account_id,
                    active,
                    verification_status,
                    created_at,
                    updated_at
                FROM clinic_accounts 
                WHERE clinic_id = ?
            `;
            
            const [rows] = await db.query(query, [id]);
            
            if (rows.length === 0) {
                return res.status(404).json({ error: 'Clinic not found' });
            }
            
            return res.status(200).json({success:true,clinics:rows});
        } else {
           
            const query = `
                SELECT 
                    id,
                    name,
                    clinic_id,
                    commission_percent,
                    bank_account_name,
                    bank_account_number,
                    bank_ifsc,
                    x_contact_id,
                    fund_account_id,
                    active,
                    verification_status,
                    created_at,
                    updated_at
                FROM clinic_accounts 
                ORDER BY created_at DESC
            `;
            
            const [rows] = await db.query(query);
            return res.status(200).json({success:true,clinics:rows});
        }
    } catch (err) {
        console.error('  Error in getClinics:', err);
        return res.status(500).json({ error: 'Internal server error' });
    }
};



const verifyBankAccount = async (req, res) => {
  try {
    const { fund_account_id, id } = req.body;

    if (!fund_account_id || !id) {
      return res.status(400).json({
        success: false,
        message: "fund_account_id and id are required",
      });
    }

  
    const validationResp = await axios.post(
      "https://api.razorpay.com/v1/fund_accounts/validations",
      {
        fund_account: fund_account_id, 
        amount: 1, 
        currency: "INR",
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );

 
    if (validationResp.data.status !== "success") {
      return res.status(400).json({
        success: false,
        message: "Bank account validation failed",
        details: validationResp.data,
      });
    }

  
    await db.query(
      `UPDATE clinic_accounts SET verification_status = 1 WHERE id = ?`,
      [id]
    );

    return res.json({
      success: true,
      message: "Bank account validation successful",
      details: validationResp.data,
    });
  } catch (err) {
    console.error(
      "  Error verifying bank account:",
      err.response?.data || err.message
    );
    res.status(500).json({
      success: false,
      error: err.response?.data || err.message,
    });
  }
};



const toggleClinicAccountStatus = async (req, res) => {
  try {
    const { id, status } = req.body;
   
    if (![0, 1].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid status. Use 1 for active, 0 for inactive",
      });
    }
   if(!id){
    return res.status(400).json({
        success: false,
        message: "id is required",
      })
   }

    const [result] = await db.query(
      `UPDATE clinic_accounts SET active=? WHERE id=?`,
      [status, id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "Clinic account not found",
      });
    }

    res.json({
      success: true,
      message: `Clinic account ${status === 1 ? "activated" : "deactivated"} successfully`,
    });
  } catch (err) {
    console.error("  Error toggling clinic account status:", err.message);
    res.status(500).json({ success: false, error: err.message });
  }
};

const acceptClinicAccount = async (req, res) => {
  const {id} = req.body;
  if(![1,6].includes(req.user.role_id)){
      return res.status(401).json({success:false,message:"unauthorized only superadmin and executive can access"})
    }
  if(!id){
    return res.status(400).json({success:false,message:"required id"});
  }
  try {

    const [[getacc]] = await db.query(`SELECT * FROM clinic_accounts WHERE id=?`,[id]);
    if(!getacc){
            return res.status(200).json({success:false,message:"Account not found"})
    }
    if(getacc && getacc.status!==3){
            return res.status(200).json({success:false,message:"Account is not requested to accept "})
    } 
    const { clinic_id, clinic_name, account_name, account_number, ifsc, email, phone, commission_percent } = getacc;
 if(!clinic_id ||  !clinic_name || !account_name ||
   !account_number || !ifsc || !email ||  !phone ||  !commission_percent){
    return res.status(400).json({success:false,message:"Required feilds missing"});
   }
   let verification_status='pending';
  
    const contactResp = await axios.post(
      "https://api.razorpay.com/v1/contacts",
      {
        name: account_name,
        email,
        contact: phone,
        type: "vendor",
        reference_id: `clinic_${clinic_id}`,
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
// console.log("contactResp",contactResp.data);
  
    let fundAccountResp;
    try{
     fundAccountResp = await axios.post(
      "https://api.razorpay.com/v1/fund_accounts",
      {
        contact_id: contactResp.data.id,
        account_type: "bank_account",
        bank_account: {
          name: account_name,
          ifsc,
          account_number,
        },
      },
      {
        auth: {
          username: process.env.RAZORPAY_KEY_ID,
          password: process.env.RAZORPAY_KEY_SECRET,
        },
      }
    );
  }catch (err) {
  console.error("  Error creating fund account:", err.response?.data || err.message);
  throw err; 
}


       await db.query(`UPDATE clinic_accounts SET status=4 WHERE clinic_id=? AND status=0 AND ACTIVE =1 `,[clinic_id]);
       await db.query(`UPDATE clinic_accounts SET status=0 WHERE clinic_id=? AND status=0 AND ACTIVE =1 `,[clinic_id])

    res.json({
      success: true,
      message: "Clinic onboarded successfully",
      contact_id: contactResp.data.id,
      fund_account_id: fundAccountResp.data.id,
    });

  } catch (err) {
    console.error("  Error onboarding clinic:", err.response?.data || err.message);
    res.status(500).json({ success: false, error: err.response?.data || err.message });
  }
};

module.exports = {
    createOrUpdateClinic,
    getClinics,
    verifyBankAccount,
    toggleClinicAccountStatus
};