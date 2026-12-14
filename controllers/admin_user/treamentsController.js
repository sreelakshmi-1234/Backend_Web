const db = require("../../db");
const path = require("path");
require("dotenv").config();
const { configureUpload } = require("../../utils/imageUpload");
const { formatLocalDate } = require("../../utils/timeChange");
const reportDateFormatter = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Kolkata",
  day: "2-digit",
  month: "short",
  year: "numeric",
});
const formatReportDateIST = (timestamp) => {
  if (timestamp === null || timestamp === undefined) return "";
  const date = new Date(Number(timestamp) * 1000);
  if (Number.isNaN(date.getTime())) return "";

  const parts = reportDateFormatter.formatToParts(date);
  const part = (type) => parts.find((item) => item.type === type)?.value;
  const day = part("day");
  const month = part("month");
  const year = part("year");
  return day && month && year ? `${day}-${month}-${year}` : "";
};
const {
  singleImageUpload,
  multipleImagesUpload,
  deleteFileFromS3,
  uploadToS3,
  uploadToS3NoResize,
  moveFileOnS3,
} = require("../../utils/s3Bucket");
const multer = require("multer");
const upload = multer({ storage: multer.memoryStorage() }).fields([
  { name: "file", maxCount: 1 },
]);
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
} = require("../../utils/brevoService");
// const response = await sendEmail({
//       to: email,
//       subject: "Your OTP Code – ATIDI NRIES CARE",
//       htmlContent: `
//     <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
//       <p>Hello,</p>

//       <p>Your One-Time Password (OTP) is:</p>
//       <h2 style="color: #007BFF;">${otp}</h2>

//       <p>
//         Do not share this OTP with anyone. <strong>ATIDI NRIES CARE PRIVATE LIMITED</strong>
//         will never ask you for your OTP via phone, email, or any other means.
//       </p>

//       <p>If you did not request this code, please ignore this email or contact our support team immediately.</p>

//       <p><strong>Support:</strong> 9999999999<br>
//          <strong>Email:</strong> support@atidinricare.com</p>

//       <p>Stay Secure,<br>
//       <strong>Team ATIDI NRIES CARE PRIVATE LIMITED</strong></p>
//     </div>
//   `,
//     });

//     if (response.success) {
//       console.log(
//         "  Email sent successfully. Message ID:",
//         response.messageId
//       );
//     } else {
//       console.error("  Failed to send email:", response.error);
//     }
const { cp } = require("fs");
const fs = require("fs");
const { bookAppointment} = require('../appointments/appointmentController');
const  puppeteer  = require("puppeteer");
const axios = require('axios');
const { withPage } = require("../../utils/pdfBrowser");
const { downloadQueue,emailQueue } = require("../../utils/pdfQueues");
// const addUserMedicalHistory = async (req, res) => {
//   try {
//     const { user_id, appointment_id, medical_history } = req.body;
//     const now = new Date();

//     if ((!user_id && !appointment_id) || !Array.isArray(medical_history)) {
//       return res.status(400).json({
//         success: false,
//         message:
//           "Either user_id or appointment_id is required, and medical_history must be an array.",
//       });
//     }

//     // Decide which table and column to use
//     let tableName, idColumn, idValue;
//     if (appointment_id) {
//       tableName = "appointment_medicalhistory";
//       idColumn = "appointment_id";
//       idValue = appointment_id;
//     } else {
//       tableName = "user_medicalhistory";
//       idColumn = "user_id";
//       idValue = user_id;
//     }

//     // Fetch existing non-deleted records
//     const [existingRows] = await db.query(
//       `SELECT id, medical_history FROM ${tableName} WHERE ${idColumn} = ? AND delete_status = 0`,
//       [idValue]
//     );

//     const existingMap = new Map(
//       existingRows.map((row) => [row.medical_history, row.id])
//     );
//     const incomingSet = new Set(medical_history);

//     // Find items to soft delete (present in DB but not in incoming)
//     const toDeleteIds = existingRows
//       .filter((row) => !incomingSet.has(row.medical_history))
//       .map((row) => row.id);

//     // Find items to insert (present in incoming but not in DB)
//     const toInsert = medical_history.filter((mh) => !existingMap.has(mh));

//     // Soft delete records
//     if (toDeleteIds.length > 0) {
//       await db.query(
//         `UPDATE ${tableName} SET delete_status = 1, updated_at = ? WHERE id IN (?)`,
//         [now, toDeleteIds]
//       );
//     }

//     // Insert new records
//     if (toInsert.length > 0) {
//       const insertValues = toInsert.map((mh) => [idValue, mh, 0, now, now]);
//       await db.query(
//         `INSERT INTO ${tableName} (${idColumn}, medical_history, delete_status, created_at, updated_at) VALUES ?`,
//         [insertValues]
//       );
//     }

//     return res.status(200).json({
//       success: true,
//       message: "Medical history synced successfully.",
//       inserted_count: toInsert.length,
//       deleted_count: toDeleteIds.length,
//       kept_count: medical_history.length - toInsert.length,
//       context: appointment_id ? "appointment" : "user",
//     });
//   } catch (error) {
//     console.error("Error in addMedicalHistory:", error);
//     return res.status(500).json({ message: "Internal server error." });
//   }
// };
const addUserMedicalHistory = async (req, res,next) => {
  try {
    const { user_id, appointment_id,other_medical_history } = req.body;
    let {medical_history} = req.body;
    const now = new Date();

    if ((!user_id && !appointment_id) || !Array.isArray(medical_history)) {
      return res.status(400).json({
        success: false,
        message:
          "Either user_id or appointment_id is required, and medical_history must be an array.",
      });
    }
     // Decide which table and column to use
   // let tableName, idColumn, idValue;
    if(other_medical_history && Array.isArray(other_medical_history) && other_medical_history.length>0){
      for(const item of other_medical_history){
          const [add] = await db.query(`INSERT INTO medical_history_options(name,delete_status) VALUES(?,1)`,[item]);
          medical_history.push(add.insertId);
    }
  }
    let medhis=[];
    let  aptdata={
      tableName : "appointment_medicalhistory",
      idColumn : "appointment_id",
      idValue : appointment_id,
    }
    let userdata ={
      tableName : "user_medicalhistory",
      idColumn : "user_id",
      idValue : user_id,
    }
    if (appointment_id) {
      medhis.push(aptdata,userdata);
  }
    if( user_id){
      medhis.push(userdata);
    }
  //   for(const item of medhis){
  //     const tableName = item.tableName;
  //     const idColumn=item.idColumn;
  //     const idValue = item.idValue;
    
   

  //   // Fetch existing non-deleted records
  //   const [existingRows] = await db.query(
  //     `SELECT id, medical_history FROM ${tableName} WHERE ${idColumn} = ? AND delete_status = 0`,
  //     [idValue]
  //   );

  //   const existingMap = new Map(
  //     existingRows.map((row) => [row.medical_history, row.id])
  //   );
  //   const incomingSet = new Set(medical_history);

  //   // Find items to soft delete (present in DB but not in incoming)
  //   const toDeleteIds = existingRows
  //     .filter((row) => !incomingSet.has(row.medical_history))
  //     .map((row) => row.id);

  //   // Find items to insert (present in incoming but not in DB)
  //   const toInsert = medical_history.filter((mh) => !existingMap.has(mh));

  //   // Soft delete records
  //   if (toDeleteIds.length > 0) {
  //     await db.query(
  //       `UPDATE ${tableName} SET delete_status = 1, updated_at = ? WHERE id IN (?)`,
  //       [now, toDeleteIds]
  //     );
  //   }

  //   // Insert new records
  //   if (toInsert.length > 0) {
  //     const insertValues = toInsert.map((mh) => [idValue, mh, 0, now, now]);
  //     await db.query(
  //       `INSERT INTO ${tableName} (${idColumn}, medical_history, delete_status, created_at, updated_at) VALUES ?`,
  //       [insertValues]
  //     );
  //   }
  // }
   for (const item of medhis) {
      const tableName = item.tableName;
      const idColumn = item.idColumn;
      const idValue = item.idValue;
      // 1. Delete all existing records for this user/appointment
      await db.query(
        `DELETE FROM ${tableName} WHERE ${idColumn} = ?`,
        [idValue]
      );

      // 2. Insert only the new incoming records
      if (medical_history.length > 0) {
        const insertValues = medical_history.map((mh) => [
          idValue,
          mh,
          0,
          now,
          now,
        ]);
        await db.query(
          `INSERT INTO ${tableName} (${idColumn}, medical_history, delete_status, created_at, updated_at) VALUES ?`,
          [insertValues]
        );
      }
    }
    return res.status(200).json({
      success: true,
      message: "Medical history synced successfully.",
    });
  } catch (error) {
    console.error("Error in addMedicalHistory:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  }
};
const addUserMedicalHistory1 = async (req, res,next) => {
  try {
    const { user_id, medical_history, appointment_id } = req.body;
    const now = new Date();

    if ((!user_id && !appointment_id) || !Array.isArray(medical_history)) {
      return res.status(400).json({
        message: "user_id and medical_history (as array) are required.",
      });
    }

    // Get existing non-deleted records
    const [existingRows] = await db.query(
      `SELECT id, medical_history FROM user_medicalhistory WHERE user_id = ? AND delete_status = 0`,
      [user_id]
    );

    const existingMap = new Map(
      existingRows.map((row) => [row.medical_history, row.id])
    );
    const incomingSet = new Set(medical_history);

    // Find items to soft delete (present in DB but not in incoming)
    const toDeleteIds = existingRows
      .filter((row) => !incomingSet.has(row.medical_history))
      .map((row) => row.id);

    // Find items to insert (present in incoming but not in DB)
    const toInsert = medical_history.filter((mh) => !existingMap.has(mh));

    // Soft delete records
    if (toDeleteIds.length > 0) {
      await db.query(
        `UPDATE user_medicalhistory SET delete_status = 1, updated_at = ? WHERE id IN (?)`,
        [now, toDeleteIds]
      );
    }

    // Insert new records
    if (toInsert.length > 0) {
      const insertValues = toInsert.map((mh) => [user_id, mh, 0, now, now]);
      await db.query(
        `INSERT INTO user_medicalhistory (user_id, medical_history, delete_status, created_at, updated_at) VALUES ?`,
        [insertValues]
      );
    }

    return res.status(200).json({
      success: true,
      message: "Medical history synced successfully.",
      inserted_count: toInsert.length,
      deleted_count: toDeleteIds.length,
      kept_count: medical_history.length - toInsert.length,
    });
  } catch (error) {
    console.error("Error in addUserMedicalHistory:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  }
};

const deleteUserMedicalHistory = async (req, res,next) => {
  try {
    const { id, type = null } = req.body;

    if (!id) {
      return res
        .status(400)
        .json({ success: false, message: "id is required." });
    }
    let result = [];
    if (type == "apt") {
      const [[getid]] = await db.query(`SELECT medical_history,appointment_id FROM appointment_medicalhistory WHERE id=?`,[id]);
      [result] = await db.query(
        `DELETE FROM appointment_medicalhistory WHERE id = ?`,
        [id]
      );
      
      if(getid){
        const [[getuserid]] = await db.query(`SELECT user_id FROM appointments WHERE id=?`,[getid.appointment_id]);
      await db.query(
        `DELETE FROM user_medicalhistory WHERE user_id=? AND medical_history= ?`,
        [getuserid.user_id,getid.medical_history]
      );
    
  }
    } else {
      const [[getid]] = await db.query(`SELECT user_id,medical_history 
                                            FROM user_medicalhistory 
                                            WHERE id=?`,[id]);
      if(getid){
      [result] = await db.query(
        `DELETE FROM user_medicalhistory WHERE id = ?`,
        [id]
      );
      await db.query(`DELETE amh
                        FROM appointment_medicalhistory amh
                        JOIN appointments a ON a.id = amh.appointment_id 
                        WHERE a.status IN (0, 2) 
                          AND a.user_id = ? 
                          AND amh.medical_history = ?`,[getid.user_id,getid.medical_history]);
    }

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: true,
        message: "Record not found or already deleted.",
      });
    }
  }

    return res
      .status(200)
      .json({ success: true, message: "Record deleted successfully." });
  } catch (error) {
    console.error("Error in deleteUserMedicalHistory:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  }
};

const generateExaminationId = async (branch_id) => {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS count FROM user_examinations`
  );
  const count = (rows?.[0]?.count || 0) + 1;
  let prefix = "EX";
  let suffix = "";
  if (branch_id) {
    const [[getexamination_id]] = await db.query(
      `SELECT prefix, suffix FROM prefix WHERE branch_id=? AND type='examination'`,
      [branch_id]
    );
    if (getexamination_id) {
      prefix = getexamination_id.prefix || "EX";
      suffix = getexamination_id.suffix || "";
    }
  }
  return (
    prefix +
    suffix +
    count.toString().padStart(3, "0")
  ); // e.g., EX001
};

// const addUserExamination = async (req, res,next) => {
//   const branch_id = req.user.branch_id;
//   try {
//     const {
//       id,
//       user_id,
//       doctor_id,
//       diagnosis_name,
//       observation,
//       tooth_id,
//       examination_name,
//       medical_history_id,
//       appointment_id,
//       complaint_id,
//     } = req.body;

//     const now = new Date();
//     const toothIdsJson = JSON.stringify(tooth_id);
//     const complaintsId = JSON.stringify(complaint_id); // store array as JSON string
//     const authUser = req.user;
//     const derivedBranchId = authUser.branch_id;
//     let diagnosis_id = req.body.diagnosis_id ? req.body.diagnosis_id : null;
//     if (!diagnosis_name && !diagnosis_id) {
//       return res
//         .status(400)
//         .json({
//           success: false,
//           message: "diagnosis name or diagnosis is required",
//         });
//     }
//     if (
//       diagnosis_id === null ||
//       (diagnosis_id === undefined && diagnosis_name)
//     ) {
//       const [clinicInsertQuery] = await db.query(
//         `INSERT INTO clinic_diagnosis_type(clinic_id,diagnosis_name,created_by,delete_status) VALUES(?,?,1,1)`,
//         [derivedBranchId, diagnosis_name]
//       );
//       diagnosis_id = clinicInsertQuery.insertId;
//     }

//     if (id) {
//       // UPDATE existing examination
//       const [result] = await db.query(
//         `UPDATE user_examinations
//          SET user_id = ?, doctor_id = ?, branch_id = ?, tooth_id = ?, medical_history_id = ?, diagnosis_id = ?, observation = ?, appointment_id =?, examination_name = ?, complaint_id = ?, updated_at = ?
//          WHERE id = ?`,
//         [
//           user_id,
//           doctor_id,
//           derivedBranchId,
//           toothIdsJson,
//           medical_history_id,
//           diagnosis_id,
//           observation,
//           appointment_id,
//           examination_name,
//           complaintsId,
//           now,
//           id,
//         ]
//       );

//       if (result.affectedRows === 0) {
//         return res
//           .status(404)
//           .json({ message: "Examination record not found." });
//       }

//       return res.status(200).json({
//         success: true,
//         message: "Examination record updated successfully.",
//       });
//     } else {
//       // CREATE new examination
//       const examination_id = await generateExaminationId(branch_id);

//       await db.query(
//         `INSERT INTO user_examinations
//          (user_id, examination_id, doctor_id, branch_id, tooth_id, medical_history_id, complaint_id, status, delete_status, diagnosis_id, observation, appointment_id, examination_name, created_at, updated_at)
//          VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`,
//         [
//           user_id,
//           examination_id,
//           doctor_id,
//           derivedBranchId,
//           toothIdsJson,
//           medical_history_id,
//           complaintsId,
//           diagnosis_id,
//           observation,
//           appointment_id,
//           examination_name,
//           now,
//           now,
//         ]
//       );

//       return res.status(201).json({
//         success: true,
//         message: "Examination record added successfully.",
//         examination_id,
//       });
//     }
//   } catch (error) {
//     console.error("Error in addUserExamination:", error);
//    // return res.status(500).json({ message: "Internal server error." });
// error.module = "examinations";
      //next(error);
//   }
// };

const addUserExamination = async (req, res,next) => {
  try {
    const {
      id,
      user_id,
      doctor_id,
      diagnosis_name,
      observation,
      tooth_id,
      examination_name,
      medical_history_id,
      appointment_id,
      complaint_id,
      mappings,
      selection_type
    } = req.body;

    let branch_id = req.body?.branch_id ?? req.user?.branch_id ?? null;
    let numericAppointmentId = null;
    let aptDoctorId = null;

    if (appointment_id) {
      if (typeof appointment_id === "number" || /^\d+$/.test(String(appointment_id))) {
        numericAppointmentId = Number(appointment_id);
      }
      const [[apt]] = await db.query(
        `SELECT id, branch_id, doctor_id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );
      if (apt) {
        numericAppointmentId = apt.id;
        if (!branch_id && apt.branch_id) {
          branch_id = apt.branch_id;
        }
        if (apt.doctor_id) {
          aptDoctorId = apt.doctor_id;
        }
      }
    }

    const finalBranchId = branch_id ? Number(branch_id) : null;
    const finalDoctorId = doctor_id ? Number(doctor_id) : aptDoctorId;
    const now = new Date();
    const complaintsId = JSON.stringify(complaint_id || []); // store array as JSON string

    if (id) {
      // UPDATE existing examination
      const [result] = await db.query(
        `UPDATE user_examinations
         SET user_id = ?, doctor_id = ?, branch_id = ?, medical_history_id = ?, observation = ?,
          appointment_id =?, examination_name = ?, complaint_id = ?, updated_at = ?, selection_type=?
         WHERE id = ?`,
        [
          user_id ? Number(user_id) : null,
          finalDoctorId,
          finalBranchId,
          medical_history_id ? Number(medical_history_id) : null,
          observation || "",
          numericAppointmentId,
          examination_name || null,
          complaintsId,
          now,
          selection_type || null,
          id,
        ]
      );

      if (result.affectedRows === 0) {
        return res
          .status(404)
          .json({ message: "Examination record not found." });
      }
      await db.query(`DELETE FROM examination_diagnosis WHERE examination_id=?`,[id]);
      const diagnosisCache = {};
     if (Array.isArray(mappings)) {
  for (const map of mappings) {
    let diagIds = map.diagnosis_id || [];

    if ((!diagIds || diagIds.length === 0) && map.diagnosis_name) {
      const diagnosisNameKey = map.diagnosis_name.trim().toLowerCase();

      if (diagnosisCache[diagnosisNameKey]) {
        diagIds = [diagnosisCache[diagnosisNameKey]];
      } else {
        const [[existingDiagnosis]] = await db.query(
          `SELECT id 
           FROM clinic_diagnosis_type 
           WHERE clinic_id = ? 
             AND LOWER(diagnosis_name) = ?
             AND delete_status = 1
           LIMIT 1`,
          [finalBranchId, diagnosisNameKey]
        );

        let diagnosisId;

        if (existingDiagnosis) {
          diagnosisId = existingDiagnosis.id;
        } else {
          const [insertResult] = await db.query(
            `INSERT INTO clinic_diagnosis_type 
             (clinic_id, diagnosis_name, created_by, delete_status)
             VALUES (?, ?, 1, 1)`,
            [finalBranchId, map.diagnosis_name]
          );
          diagnosisId = insertResult.insertId;
        }

        diagnosisCache[diagnosisNameKey] = diagnosisId;
        diagIds = [diagnosisId];
      }
    }
    if (!diagIds || diagIds.length === 0) {
      continue;
    }

    await db.query(
      `INSERT INTO examination_diagnosis (examination_id, tooth_id, diagnosis_id)
       VALUES (?, ?, ?)`,
      [
        id,
        JSON.stringify(map.tooth_id || []),
        JSON.stringify(diagIds)
      ]
    );
  }
}

      return res.status(200).json({
        success: true,
        message: "Examination record updated successfully.",
      });
    } else {
      // CREATE new examination
      const examination_id = await generateExaminationId(finalBranchId);

      const [addexam] = await db.query(
        `INSERT INTO user_examinations
         (user_id, examination_id, doctor_id, branch_id, medical_history_id, complaint_id, status, delete_status, observation, appointment_id, examination_name, created_at, updated_at, selection_type)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?)`,
        [
          user_id ? Number(user_id) : null,
          examination_id,
          finalDoctorId,
          finalBranchId,
          medical_history_id ? Number(medical_history_id) : null,
          complaintsId,
          observation || "",
          numericAppointmentId,
          examination_name || null,
          now,
          now,
          selection_type || null
        ]
      );
      const diagnosisCache = {};
       if (Array.isArray(mappings)) {
  for (const map of mappings) {
    // let diagIds = map.diagnosis_id || [];

    // // if no diagnosis_id provided but diagnosis_name exists, insert new type
    // if ((!diagIds || diagIds.length === 0) && map.diagnosis_name) {
    //   const [insertResult] = await db.query(
    //     `INSERT INTO clinic_diagnosis_type (clinic_id, diagnosis_name, created_by, delete_status)
    //      VALUES (?, ?, 1, 1)`,
    //     [derivedBranchId, map.diagnosis_name]
    //   );
    //   diagIds = [insertResult.insertId]; // replace with newly inserted id
    // }
    let diagIds = map.diagnosis_id || [];

if ((!diagIds || diagIds.length === 0) && map.diagnosis_name) {
  const diagnosisNameKey = map.diagnosis_name.trim().toLowerCase();

  //    Check in local cache first
  if (diagnosisCache[diagnosisNameKey]) {
    diagIds = [diagnosisCache[diagnosisNameKey]];
  } else {
    //   Check DB if diagnosis already exists for this clinic
    const [[existingDiagnosis]] = await db.query(
      `SELECT id 
       FROM clinic_diagnosis_type 
       WHERE clinic_id = ? 
         AND LOWER(diagnosis_name) = ?
         AND delete_status = 1
       LIMIT 1`,
      [finalBranchId, diagnosisNameKey]
    );

    let diagnosisId;

    if (existingDiagnosis) {
      diagnosisId = existingDiagnosis.id;
    } else {
      //     Insert only if NOT found anywhere
      const [insertResult] = await db.query(
        `INSERT INTO clinic_diagnosis_type 
         (clinic_id, diagnosis_name, created_by, delete_status)
         VALUES (?, ?, 1, 1)`,
        [finalBranchId, map.diagnosis_name]
      );
      diagnosisId = insertResult.insertId;
    }

    //   Store in cache for reuse in this request
    diagnosisCache[diagnosisNameKey] = diagnosisId;
    diagIds = [diagnosisId];
  }
}

    // if still no diagnosis_id, skip
    if (!diagIds || diagIds.length === 0) {
      continue;
    }

    await db.query(
      `INSERT INTO examination_diagnosis (examination_id, tooth_id, diagnosis_id)
       VALUES (?, ?, ?)`,
      [
        addexam.insertId,
        JSON.stringify(map.tooth_id || []),
        JSON.stringify(diagIds)
      ]
    );
  }
}
      return res.status(201).json({
        success: true,
        message: "Examination record added successfully.",
        examination_id,
      });
    }
  } catch (error) {
    console.error("Error in addUserExamination:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "examinations";
    next(error);
  }
};

const getComplaints = async (req, res, next) => {
  const { appointment_id, branch_id: bodyBranchId, clinic_id: bodyClinicId } = req.body;
  let clinic_id = req.user?.branch_id || bodyBranchId || bodyClinicId || null;
  let formatted = [];

  try {
    if (appointment_id) {
      const [complaintRows] = await db.query(
        `SELECT id, branch_id, chief_complaints FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );

      if (complaintRows.length > 0) {
        if (!clinic_id && complaintRows[0].branch_id) {
          clinic_id = complaintRows[0].branch_id;
        }

        let chiefComplaints = complaintRows[0].chief_complaints;
        if (typeof chiefComplaints === 'string') {
          try {
            chiefComplaints = JSON.parse(chiefComplaints);
          } catch {
            chiefComplaints = chiefComplaints.split(',').map(s => s.trim()).filter(Boolean);
          }
        }

        if (Array.isArray(chiefComplaints) && chiefComplaints.length > 0) {
          const complaintDetails = await Promise.all(
            chiefComplaints.map(async (id) => {
              const [[row]] = await db.query(
                `SELECT id, chief_name FROM clinic_chief_complaints WHERE id = ?`,
                [id]
              );
              return row;
            })
          );

          formatted = complaintDetails
            .filter(Boolean)
            .map(({ id, chief_name }) => ({
              id,
              chief_name,
              type: "apt",
            }));
        }
      }
    }

    let getmeds = [];
    if (clinic_id) {
      const [rows] = await db.query(
        `SELECT id, chief_name FROM clinic_chief_complaints WHERE clinic_id = ? AND delete_status = 0 AND status = 0 ORDER BY chief_name ASC`,
        [clinic_id]
      );
      getmeds = rows;
    }

    // Fallback to master chief_complaints if no clinic-specific complaints found
    if (!getmeds || getmeds.length === 0) {
      const [masterRows] = await db.query(
        `SELECT id, chief_name FROM chief_complaints WHERE delete_status = 0 AND status = 0 ORDER BY chief_name ASC`
      );
      getmeds = masterRows || [];
    }

    function removeMatching(arr1, arr2, keys) {
      return arr1.filter(
        (item1) =>
          !arr2.some((item2) => keys.every((key) => item1[key] === item2[key]))
      );
    }
    let result = removeMatching(getmeds, formatted, ["id", "chief_name"]);

    const merged = [...formatted, ...result];
    return res.status(200).json({
      success: true,
      message: "complaints fetched successfully",
      chief_complaints: merged,
    });
  } catch (error) {
    console.error("Error in getComplaints:", error);
    error.module = "chief_complaints";
    next(error);
  }
};

const examinatiostatus = async (req, res,next) => {
  try {
    const { id, status } = req.body;

    if (!id) {
      return res.status(400).json({ message: "id is required." });
    }

    const [result] = await db.query(
      `UPDATE user_examinations SET status = ? WHERE id = ?`,
      [status, id]
    );

    if (result.affectedRows === 0) {
      return res
        .status(404)
        .json({ message: "Record not found or already updated." });
    }

    return res
      .status(200)
      .json({ success: true, message: "Status changed successfully." });
  } catch (error) {
    console.error("Error in deleteUserMedicalHistory:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "examinations";
    next(error);
  }
};

const deleteexaminatiostatus = async (req, res,next) => {
  try {
    const { id } = req.body;

    if (!id) {
      return res.status(400).json({ message: "id is required." });
    }
    const [getex] = await db.query(
      `SELECT id FROM user_treatments WHERE examination_id=? AND delete_status=0`,
      [id]
    );
    if (getex.length === 0) {
      const [result] = await db.query(
        `UPDATE user_examinations SET delete_status = 1 WHERE id = ?`,
        [id]
      );

      if (result.affectedRows === 0) {
        return res
          .status(404)
          .json({ message: "Record not found or already deleted." });
      }

      return res
        .status(200)
        .json({ success: true, message: "Record deleted successfully." });
    } else {
      return res
        .status(200)
        .json({ success: true, message: "Examination Used cannot delete" });
    }
  } catch (error) {
    console.error("Error in deleteUserExaminations:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "examinations";
    next(error);
  }
};
const generateTreatmentId = async () => {
  const [rows] = await db.query(
    `SELECT COUNT(*) AS count FROM user_treatments`
  );
  const count = rows[0].count + 1;
  return "TT" + count.toString().padStart(3, "0"); // e.g., TT001
};

const addUserTreatments1 = async (req, res,next) => {
  let clinic_id = req.user.branch_id;
  try {
    const {
      id,
      user_id,
      examination_id,
      doctor_id,
      treatment_name,
      other_treatment_name,
      amount =null,
      discount,
      appointment_id,
      discount_type,
      tooth_id,
      extra_tooth_id,
    } = req.body;
    let treatment_type = req.body.treatment_type
      ? req.body.treatment_type
      : null;
    const now = new Date();
    const authUser = req.user;
    let toothIdsJson;
    let extraToothIdsJson;
    if (tooth_id) {
      toothIdsJson = JSON.stringify(tooth_id);
    }
    if (extra_tooth_id) {
      extraToothIdsJson = JSON.stringify(extra_tooth_id);
    }
    let derivedBranchId = authUser.branch_id || req.body.branch_id || req.body.clinic_id;
    if (!derivedBranchId && appointment_id) {
      const [[apt]] = await db.query(`SELECT branch_id FROM appointments WHERE id = ? OR appointment_id = ?`, [appointment_id, appointment_id]);
      if (apt?.branch_id) derivedBranchId = apt.branch_id;
    }
    if (!clinic_id) clinic_id = derivedBranchId;
    if (treatment_type === null || treatment_type === undefined) {
      if (!other_treatment_name) {
        return res
          .status(400)
          .json({
            success: false,
            message: "missing other_treatment_type parameter",
          });
      }
      const [clinicInsertQuery] = await db.query(
        `INSERT INTO clinic_treatment_types(clinic_id,treatment_name,created_by,delete_status) VALUES(?,?,1,1)`,
        [clinic_id, other_treatment_name]
      );
      treatment_type = clinicInsertQuery.insertId;

      // console.log("tr",treatment_type);
    }
    let price = amount;
     if (!other_treatment_name) {
      const [[getprice]] = await db.query(`SELECT id,price FROM clinic_treatment_types WHERE id=?`,[treatment_type]);
      if(getprice){
        price=getprice.price;
      }
     }
    if (id) {
      // Update existing treatment
      const [result] = await db.query(
        `UPDATE user_treatments 
         SET user_id = ?,tooth_id=?,extra_tooth_id=?, examination_id = ?, branch_id = ?, treatment_type = ?,treatment_name=?, amount = ?, discount = ?, discount_type = ?, updated_at = ?
         WHERE id = ?`,
        [
          user_id,
          toothIdsJson,
          extraToothIdsJson,
          examination_id,
          derivedBranchId,
          treatment_type,
          treatment_name,
          price,
          discount,
          discount_type,
          now,
          id,
        ]
      );

      if (result.affectedRows === 0) {
        return res
          .status(200)
          .json({ success: true, message: "Treatment record not found." });
      }

      return res.status(200).json({
        success: true,
        message: "Treatment record updated successfully.",
      });
    } else {
      // Insert new treatment
      const newTreatmentId = await generateTreatmentId();

      await db.query(
        `INSERT INTO user_treatments
         (user_id,tooth_id,extra_tooth_id, examination_id, branch_id, treatment_id,treatment_name, amount, discount, discount_type, delete_status, doctor_id, treatment_type, type, appointment_id, created_at, updated_at)
         VALUES (?,?, ?, ?,?, ?, ?, ?,?, ?, 0, ?, ?, 0, ?, ?, ?)`,
        [
          user_id,
          toothIdsJson,
          extraToothIdsJson,
          examination_id,
          derivedBranchId,
          newTreatmentId,
          treatment_name,
          price,
          discount,
          discount_type,
          doctor_id,
          treatment_type,
          appointment_id,
          now,
          now,
        ]
      );

      return res.status(201).json({
        success: true,
        message: "Treatment record added successfully.",
        treatment_id: newTreatmentId,
      });
    }
  } catch (error) {
    console.error("Error in addUserTreatments:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};

/* =========================================================================
 * ADD USER TREATMENTS
 * Saves treatment entries with diagnosis, tooth, and pricing into user_treatments.
 * ========================================================================= */
const addUserTreatments = async (req, res,next) => {
  let clinic_id = req.user.branch_id;
  const authUser = req.user;
  const now = new Date();

  try {
    const {
      id,
      user_id,
      examination_id,
      doctor_id,
      appointment_id,
      treatments = [],
      extra_tooth_id,
    } = req.body;

    let extraToothIdsJson = extra_tooth_id ? JSON.stringify(extra_tooth_id) : null;
    let derivedBranchId = authUser.branch_id || req.body.branch_id || req.body.clinic_id;
    let resolvedAppointmentId = appointment_id;
    if (appointment_id) {
      const [[apt]] = await db.query(
        `SELECT id, branch_id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );
      if (apt) {
        resolvedAppointmentId = apt.id;
        if (!derivedBranchId) derivedBranchId = apt.branch_id;
      }
    }
    if (!clinic_id) clinic_id = derivedBranchId;
	console.log("user_id",user_id);
	console.log("doctor_id",doctor_id);
	console.log("examination_id",examination_id);
	console.log("appointment_id",appointment_id);
  	console.log("treatments.length",treatments.length);
    if (!user_id || !doctor_id || !examination_id || treatments.length === 0) {
      return res.status(400).json({
        success: false,
        message: "Missing required fields (user_id, doctor_id, examination_id, treatments).",
      });
    }
console.log("id",id);
    //   Update case (only updates first treatment entry, since id is unique)
    if (id) {
      const treatment = treatments[0];
      let { tooth_id,diagnosis_id, treatment_type, other_treatment_name, amount, discount, discount_type } =
        treatment;

      let toothIdsJson = tooth_id ? JSON.stringify(tooth_id) : null;
      let diagIds = diagnosis_id ? JSON.stringify(diagnosis_id) : [];
      let price = amount || null;
console.log("other_treatment_name----1",other_treatment_name);
      if (other_treatment_name) {
        const [clinicInsertQuery] = await db.query(
          `INSERT INTO clinic_treatment_types (clinic_id, treatment_name, created_by, delete_status) VALUES (?, ?, 1, 1)`,
          [clinic_id, other_treatment_name]
        );
        treatment_type = clinicInsertQuery.insertId;
        price = amount; // take from body
      } else if (treatment_type && treatment_type.length > 0) {
        let [[getprice]] = await db.query(
          `SELECT price, min_price, max_price, treatment_name FROM clinic_treatment_types WHERE id=?`,
          [treatment_type[0]]
        );
        if (!getprice && clinic_id) {
          const [[clinicByMain]] = await db.query(
            `SELECT id, price, min_price, max_price, treatment_name FROM clinic_treatment_types WHERE main_catalog_id=? AND clinic_id=? AND delete_status=0 LIMIT 1`,
            [treatment_type[0], clinic_id]
          );
          if (clinicByMain) {
            getprice = clinicByMain;
            treatment_type[0] = clinicByMain.id;
          }
        }
        if (!getprice) {
          const [[masterType]] = await db.query(
            `SELECT id, price, min_price, max_price, treatment_name FROM treatment_types WHERE id=?`,
            [treatment_type[0]]
          );
          if (masterType) {
            getprice = masterType;
          }
        }
        if (getprice) {
          price = amount !== undefined && amount !== null && amount !== "" ? amount : getprice.price;
          const minAllowed = getprice.min_price !== null && getprice.min_price !== undefined ? Number(getprice.min_price) : Number(getprice.price || 0);
          const maxAllowed = getprice.max_price !== null && getprice.max_price !== undefined ? Number(getprice.max_price) : Number(getprice.price || 0);
          if (price !== null && price !== undefined && price !== "") {
            const numPrice = Number(price);
            if (!isNaN(numPrice) && minAllowed > 0 && maxAllowed > 0 && (numPrice < minAllowed || numPrice > maxAllowed)) {
              return res.status(400).json({
                success: false,
                message: `Treatment price for "${getprice.treatment_name}" must be between ₹${minAllowed} and ₹${maxAllowed}.`
              });
            }
          }
        }
      }

      const [result] = await db.query(
        `UPDATE user_treatments 
         SET user_id=?, tooth_id=?,diagnosis_id=?, extra_tooth_id=?, examination_id=?, branch_id=?, treatment_type=?, treatment_name=?, amount=?, discount=?, discount_type=?, updated_at=? 
         WHERE id=?`,
        [
          user_id,
          toothIdsJson,
          diagIds,
          extraToothIdsJson,
          examination_id,
          derivedBranchId,
          Array.isArray(treatment_type) ? treatment_type[0] : treatment_type,
          other_treatment_name || null,
          price,
          discount || null,
          discount_type || null,
          now,
          id,
        ]
      );
	  console.log("result.affectedRows", result.affectedRows);	

      if (result.affectedRows === 0) {
        return res.status(404).json({ success: false, message: "Treatment record not found." });
      }

      return res.status(200).json({
        success: true,
        message: "Treatment record updated successfully.",
      });
    }

    //   Insert case → loop treatments, then loop treatment_type array
    for (const treatment of treatments) {
      let {
        tooth_id,
        treatment_type,
        other_treatment_name,
        amount,
        discount,
        discount_type,
        diagnosis_id,
      } = treatment;

      let toothIdsJson = tooth_id ? JSON.stringify(tooth_id) : null;
      let diagIds = diagnosis_id || [];    
console.log("other_treatment_name",other_treatment_name);
      // If other_treatment_name exists → one custom record
      if (other_treatment_name) {
        const [clinicInsertQuery] = await db.query(
          `INSERT INTO clinic_treatment_types (clinic_id, treatment_name, created_by, delete_status) VALUES (?, ?, 1, 1)`,
          [clinic_id, other_treatment_name]
        );
        const finalTreatmentType = clinicInsertQuery.insertId;
        const finalTreatmentName = other_treatment_name;
        const price = amount; 

        const newTreatmentId = await generateTreatmentId();

        await db.query(
          `INSERT INTO user_treatments
           (user_id, tooth_id, diagnosis_id, extra_tooth_id, examination_id, branch_id, treatment_id, treatment_name, status, amount, discount, discount_type, delete_status, doctor_id, treatment_type, type, appointment_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planning', ?, ?, ?, 0, ?, ?, 0, ?, ?, ?)`,
          [
            user_id,
            toothIdsJson,
            JSON.stringify(diagIds),
            extraToothIdsJson,
            examination_id,
            derivedBranchId,
            newTreatmentId,
            finalTreatmentName,
            price,
            discount || null,
            discount_type || null,
            doctor_id,
            finalTreatmentType,
            resolvedAppointmentId,
            now,
            now,
          ]
        );
      }
	  console.log("treatment_type",treatment_type?.length);	
      // If treatment_type array exists → multiple records
      if (treatment_type && treatment_type.length > 0) {
        for (const tType of treatment_type) {
          let [[getprice]] = await db.query(
            `SELECT id, price, min_price, max_price, treatment_name FROM clinic_treatment_types WHERE id=?`,
            [tType]
          );

          let finalTreatmentType = tType;
          let finalTreatmentName = getprice ? getprice.treatment_name : null;
          let price = amount;

          // Fallback 1: Check by main_catalog_id in clinic_treatment_types
          if (!getprice && clinic_id) {
            const [[clinicByMain]] = await db.query(
              `SELECT id, price, min_price, max_price, treatment_name FROM clinic_treatment_types WHERE main_catalog_id=? AND clinic_id=? AND delete_status=0 LIMIT 1`,
              [tType, clinic_id]
            );
            if (clinicByMain) {
              getprice = clinicByMain;
              finalTreatmentType = clinicByMain.id;
              finalTreatmentName = clinicByMain.treatment_name;
              if (price === null || price === undefined || price === "") price = clinicByMain.price;
            }
          }

          // Fallback 2: Check master treatment_types table
          if (!getprice) {
            const [[masterType]] = await db.query(
              `SELECT id, price, min_price, max_price, treatment_name FROM treatment_types WHERE id=?`,
              [tType]
            );
            if (masterType) {
              if (clinic_id) {
                const [[existingClinicType]] = await db.query(
                  `SELECT id, price, min_price, max_price, treatment_name FROM clinic_treatment_types WHERE main_catalog_id=? AND clinic_id=? LIMIT 1`,
                  [masterType.id, clinic_id]
                );
                if (existingClinicType) {
                  finalTreatmentType = existingClinicType.id;
                  finalTreatmentName = existingClinicType.treatment_name;
                  if (price === null || price === undefined || price === "") price = existingClinicType.price;
                  getprice = existingClinicType;
                } else {
                  const insMin = masterType.min_price || masterType.price || 0;
                  const insMax = masterType.max_price || masterType.price || 0;
                  const [ins] = await db.query(
                    `INSERT INTO clinic_treatment_types (main_catalog_id, clinic_id, treatment_name, price, min_price, max_price, created_by, delete_status, status)
                     VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0)`,
                    [masterType.id, clinic_id, masterType.treatment_name, amount || masterType.price || 0, insMin, insMax]
                  );
                  finalTreatmentType = ins.insertId;
                  finalTreatmentName = masterType.treatment_name;
                  if (price === null || price === undefined || price === "") price = masterType.price;
                  getprice = masterType;
                }
              } else {
                finalTreatmentType = masterType.id;
                finalTreatmentName = masterType.treatment_name;
                if (price === null || price === undefined || price === "") price = masterType.price;
                getprice = masterType;
              }
            }
          }

          // Price range boundary validation
          if (getprice) {
            const minAllowed = getprice.min_price !== null && getprice.min_price !== undefined ? Number(getprice.min_price) : Number(getprice.price || 0);
            const maxAllowed = getprice.max_price !== null && getprice.max_price !== undefined ? Number(getprice.max_price) : Number(getprice.price || 0);
            if (price !== null && price !== undefined && price !== "") {
              const numPrice = Number(price);
              if (!isNaN(numPrice) && minAllowed > 0 && maxAllowed > 0 && (numPrice < minAllowed || numPrice > maxAllowed)) {
                return res.status(400).json({
                  success: false,
                  message: `Treatment price for "${finalTreatmentName}" must be between ₹${minAllowed} and ₹${maxAllowed}.`
                });
              }
            }
          }

          if (getprice) {
            if (price === null || price === undefined || price === "") price = getprice.price;
            if (!finalTreatmentName) finalTreatmentName = getprice.treatment_name;
            const status = "planning";
            const newTreatmentId = await generateTreatmentId();

            await db.query(
              `INSERT INTO user_treatments
               (user_id, tooth_id, diagnosis_id, extra_tooth_id, examination_id, branch_id, 
				treatment_id, treatment_name, status, amount, discount, discount_type, 
				delete_status, doctor_id, treatment_type, type, appointment_id, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 0, ?, ?, ?)`,
              [
                user_id,
                toothIdsJson,
                JSON.stringify(diagIds),
                extraToothIdsJson,
                examination_id,
                derivedBranchId,
                newTreatmentId,
                finalTreatmentName,
                status,
                price,
                discount || null,
                discount_type || null,
                doctor_id,
                finalTreatmentType,
                resolvedAppointmentId,
                now,
                now,
              ]
            );
          }
        }
      }
    }

    return res.status(201).json({
      success: true,
      message: "Treatment record(s) added successfully.",
    });
  } catch (error) {
	console.error("Error in addUserTreatments:", error);
    // return res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};

const addTocurrentTreatment = async (req, res,next) => {
  try {
    const { id, status } = req.body;

    if (!id || (status !== 0 && status !== 1)) {
      return res.status(400).json({ message: "id and status are required." });
    }
    const [[checkstatus]] = await db.query(
      `SELECT status FROM user_treatments WHERE id = ?`,
      [id]
    );
    if (!checkstatus) {
      return res.status(400).json({ message: " treatment not found" });
    }
    if (
      (checkstatus.status === "inprogress" ||
        checkstatus.status === "completed") &&
      status === 0
    ) {
      return res.status(400).json({
        success: false,
        message: " Cannot move to advised treatments",
      });
    }

    const [result] = await db.query(
      `UPDATE user_treatments SET type = ? WHERE id = ?`,
      [status, id]
    );

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: true,
        message: "Record not found or already updated.",
      });
    }

    return res.status(200).json({
      success: true,
      message: `Treatment added successfully in ${
        status === 0 ? "Advised" : "Current"
      } treatment.`,
    });
  } catch (error) {
    console.error("Error in add to current treatment:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};
const addExtraTooth = async (req, res,next) => {
  try {
    const { id, extra_tooth_id } = req.body;
    if (!id || !extra_tooth_id) {
      return res
        .status(400)
        .json({ success: false, message: "Required feilds missing" });
    }
    let extraToothIdsJson;
    if (extra_tooth_id) {
      extraToothIdsJson = JSON.stringify(extra_tooth_id);
    }
    // Update existing treatment
    await db.query(
      `UPDATE user_treatments 
         SET extra_tooth_id=?
         WHERE id = ?`,
      [extraToothIdsJson, id]
    );

    return res.status(200).json({
      success: true,
      message: "extra tooth added successfully.",
    });
  } catch (error) {
    console.error("Error in adding extra tooth:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};
const deleteusertreatment = async (req, res, next) => {
  const { id } = req.body;
  if (!id) {
    return res.status(400).json({ success: false, message: "id is required." });
  }

  const conn = await db.getConnection();
  try {
    const [treatmentRows] = await conn.query(
      `SELECT id, bill_generated_status FROM user_treatments WHERE id = ? AND delete_status = 0`,
      [id]
    );
    if (treatmentRows.length === 0) {
      conn.release();
      return res.status(200).json({
        success: true,
        message: "Record not found or already deleted.",
      });
    }

    // Check if attached to any bill
    const [billedItems] = await conn.query(
      `SELECT bi.id AS bill_item_id, bi.bill_id, bi.paid_amount AS item_paid_amount,
              b.paid_amount AS bill_paid_amount, b.discount, b.discount_type, b.commission_percent
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
        WHERE bi.item_id = ? AND bi.item_type = 'treatment'`,
      [id]
    );

    if (billedItems.length > 0) {
      const hasPayment = billedItems.some(
        item => Number(item.bill_paid_amount || 0) > 0 || Number(item.item_paid_amount || 0) > 0
      );

      if (hasPayment) {
        conn.release();
        return res.status(400).json({
          success: false,
          message: "This treatment is part of an already paid or partially paid bill and cannot be deleted. Please contact reception to process a refund or credit adjustment."
        });
      }

      // Bill is unpaid: safely remove the item and recalculate or delete bill
      await conn.beginTransaction();

      for (const item of billedItems) {
        const targetBillId = item.bill_id;
        await conn.query(`DELETE FROM bill_items WHERE id = ?`, [item.bill_item_id]);

        const [[remainingCountRow]] = await conn.query(
          `SELECT COUNT(*) AS total_items, COALESCE(SUM(amount), 0) AS total_sum 
             FROM bill_items 
            WHERE bill_id = ?`,
          [targetBillId]
        );

        const totalRemainingItems = Number(remainingCountRow?.total_items || 0);
        const computedTotalAmount = Number(remainingCountRow?.total_sum || 0);

        if (totalRemainingItems === 0) {
          await conn.query(`DELETE FROM bills WHERE id = ?`, [targetBillId]);
        } else {
          const discVal = Number(item.discount || 0);
          const discType = item.discount_type;
          let computedAfterDiscount = computedTotalAmount;

          if (discType === "amount") {
            computedAfterDiscount = Math.max(0, computedTotalAmount - discVal);
          } else if (discType === "percentage") {
            computedAfterDiscount = Math.max(0, computedTotalAmount - ((computedTotalAmount / 100) * discVal));
          }

          const commissionPercent = Number(item.commission_percent || 0);
          const superAdminShare = (computedAfterDiscount * commissionPercent) / 100;
          const clinicShare = computedAfterDiscount - superAdminShare;

          await conn.query(
            `UPDATE bills 
                SET total_amount = ?,
                    amount = ?,
                    super_admin_share = ?,
                    clinic_share = ?
              WHERE id = ?`,
            [computedTotalAmount, computedAfterDiscount, superAdminShare, clinicShare, targetBillId]
          );
        }
      }

      await conn.query(`UPDATE user_treatments SET delete_status = 1, bill_generated_status = 0 WHERE id = ?`, [id]);
      await conn.commit();
      conn.release();

      return res.status(200).json({
        success: true,
        message: "Record deleted successfully and removed from unpaid bill."
      });
    }

    await conn.query(`UPDATE user_treatments SET delete_status = 1 WHERE id = ?`, [id]);
    conn.release();

    return res.status(200).json({ success: true, message: "Record deleted successfully." });
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (rbErr) {}
      conn.release();
    }
    console.error("Error in delete user treatment:", error);
    error.module = "treatments";
    next(error);
  }
};
const addTreatmentMedications1 = async (req, res,next) => {
  const { treatment_id, appointment_id, notes, medications } = req.body;

  if (
    !treatment_id ||
    !appointment_id ||
    !Array.isArray(medications) ||
    medications.length === 0
  ) {
    return res.status(400).json({
      success: false,
      message: "Missing treatment_id, appointment_id or medications",
    });
  }

  let connection;
  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection addtreatmentmedications");
    await connection.beginTransaction();

    for (const med of medications) {
      const {
        medication_name,
        medication_id,
        dosage_intake_timing,
        frequency,
        dosage_quantity,
        days,
        price,
      } = med;

      // Validate required fields
      if (
        !medication_name ||
        !dosage_intake_timing ||
        !frequency ||
        !dosage_quantity ||
        days === undefined
      ) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Missing required fields in one of the medications",
        });
      }

      const columns = [
        "treatment_id",
        "appointment_id",
        "medication_name",
        "medication_id",
        "dosage_intake_timing",
        "frequency",
        "dosage_quantity",
        "days",
      ];
      const values = [
        treatment_id,
        appointment_id,
        medication_name,
        medication_id,
        JSON.stringify(dosage_intake_timing),
        frequency,
        dosage_quantity,
        days,
      ];

      if (price !== undefined && price !== null) {
        columns.push("price");
        values.push(price);
      }

      if (notes && notes.trim() !== "") {
        columns.push("notes");
        values.push(notes.trim());
      }

      const placeholders = columns.map(() => "?").join(", ");
      const sql = `INSERT INTO treatment_medications (${columns.join(
        ", "
      )}) VALUES (${placeholders})`;

      await connection.query(sql, values);
    }

    await connection.commit();
    res
      .status(201)
      .json({ success: true, message: "Medications added successfully" });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Add treatment_medications error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
const addTreatmentMedications = async (req, res,next) => {
  const { treatment_id, appointment_id, notes,medication_billing_status, medications,type=null, template_name=null } = req.body;
   const created_by=req.user.id;
  if (!Array.isArray(medications) || medications.length === 0) {
    return res.status(400).json({
      success: false,
      message: "Medications array is required",
    });
  }
  let clinic_id = req.user?.branch_id || req.body?.clinic_id || req.body?.branch_id;
  let connection;
  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection addTreatmentMedications");

    await connection.beginTransaction();
    const insertedMedIds = [];
    const allMedIds = [];
    let user_id = req.body?.user_id;
    if (appointment_id) {
      const [[user]] = await connection.query(`SELECT user_id, branch_id FROM appointments WHERE id=?`,[appointment_id]);
      if (user) {
        if (!user_id) user_id = user.user_id;
        if (!clinic_id) clinic_id = user.branch_id;
      }
    }
    for (const med of medications) {
      const {
        id,
        medication_name,
        medication_id,
        dosage_intake_timing,
        frequency,
        dosage_quantity,
        days,
      } = med;
      let price = 0;
      //   If no id → ADD
      if (!id) {
        if (!appointment_id) {
          await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Missing appointment_id",
          });
        }

        if (
          !medication_name ||
          !frequency ||
          !days 
        ) {
          await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Missing required fields in one of the medications",
          });
        }

        const validTiming = Array.isArray(dosage_intake_timing) && dosage_intake_timing.length > 0
          ? dosage_intake_timing
          : (dosage_intake_timing ? [dosage_intake_timing] : ["morning"]);

        const columns = [
          "treatment_id",
          "appointment_id",
          "medication_name",
          "medication_id",
          "dosage_intake_timing",
          "frequency",
          "dosage_quantity",
          "days",
          "medication_billing_status"
        ];
        const values = [
          treatment_id || 0,
          appointment_id,
          medication_name,
          medication_id || 0,
          JSON.stringify(validTiming),
          frequency,
          dosage_quantity || "1 tablet",
          Number(days) || 1,
          medication_billing_status || 0
        ];
        if (template_name && template_name.trim() !== "") {
          columns.push("template_name");
          values.push(template_name.trim());
        }
        if (med.price !== undefined && med.price !== null && !isNaN(Number(med.price)) && Number(med.price) > 0) {
          price = Number(med.price);
        } else if (medication_id) {
          const [[medRecord]] = await connection.query(`SELECT price FROM clinic_medications WHERE id=?`,[medication_id]);
          price = medRecord?.price || 0;
        }
        columns.push("price");
        const sum = frequency.split("-").map(Number).reduce((a, b) => a + b, 0);
        values.push(price * days * (sum > 0 ? sum : 1));
        
        if (notes && notes.trim() !== "") {
          columns.push("notes");
          values.push(notes.trim());
        }

        const placeholders = columns.map(() => "?").join(", ");
        const sql = `INSERT INTO treatment_medications (${columns.join(
          ", "
        )}) VALUES (${placeholders})`;
        
        const[result] =await connection.query(sql, values);
        insertedMedIds.push(result.insertId);
        allMedIds.push(result.insertId);
      } else {
        //   If id exists → UPDATE
        const updateColumns = [];
        const updateValues = [];
        const [[billed]] = await connection.query( `SELECT medication_billing_status FROM treatment_medications WHERE id=?`,[id]);
        if(billed && billed.medication_billing_status===1){
          return res.status(200).json({success:false,message:"Bill already generated cannot update"})
        }
        if (medication_name) {
          updateColumns.push("medication_name = ?");
          updateValues.push(medication_name);
        }
        if (med.price !== undefined && med.price !== null && !isNaN(Number(med.price)) && Number(med.price) > 0) {
          price = Number(med.price);
        } else if (medication_id) {
          const [[medRecord]] = await connection.query(`SELECT price FROM clinic_medications WHERE id=?`,[medication_id]);
          price = medRecord?.price || 0;
          updateColumns.push("medication_id = ?");
          updateValues.push(medication_id);
        }
        if (dosage_intake_timing) {
          updateColumns.push("dosage_intake_timing = ?");
          updateValues.push(JSON.stringify(dosage_intake_timing));
        }
        if (frequency) {
          updateColumns.push("frequency = ?");
          updateValues.push(frequency);
        }
        if (dosage_quantity !== undefined) {
          updateColumns.push("dosage_quantity = ?");
          updateValues.push(dosage_quantity || null);
        }
        if (days !== undefined) {
          updateColumns.push("days = ?");
          updateValues.push(days);
        }
        
        updateColumns.push("price=?");
        const sum = frequency.split("-").map(Number).reduce((a, b) => a + b, 0);
        updateValues.push(price * days * (sum > 0 ? sum : 1));
        if (notes && notes.trim() !== "") {
          updateColumns.push("notes = ?");
          updateValues.push(notes.trim());
        }

        if (updateColumns.length > 0) {
          const sql = `UPDATE treatment_medications 
                       SET ${updateColumns.join(", ")} 
                       WHERE id = ?`;
          updateValues.push(id);

          await connection.query(sql, updateValues);
        }
        allMedIds.push(id);
      }

    }
    if (allMedIds.length > 0 && type==="generate") {
      const billResult = await createMedicationBill({
        user_id,
        created_by,
        appointment_id,
        clinic_id,
        medication_ids: allMedIds,
        bill_id: req.body.bill_id,
        connection: connection, // use same DB connection/transaction
      });

      if (!billResult.success) {
        await connection.rollback();
       return res.status(200).json({
      success: false,
      message: billResult.message,
    });
      }

        // throw new Error(billResult.message);
    }

    await connection.commit();
    res.status(201).json({
      success: true,
      message: "Medications saved successfully",
    });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Add treatment_medications error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
async function generateUniqueBillId(db) {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const numbers = '0123456789';

  function randomString() {
    let result = '';
    // 2 letters
    for (let i = 0; i < 2; i++) {
      result += letters[Math.floor(Math.random() * letters.length)];
    }
    // 1 digit
      result += numbers[Math.floor(Math.random() * numbers.length)];
    // 1 Letter
      result += letters[Math.floor(Math.random() * letters.length)];
    // 1 digit
      result += numbers[Math.floor(Math.random() * numbers.length)];
    // 2 letters
    for (let i = 0; i < 2; i++) {
      result += letters[Math.floor(Math.random() * letters.length)];
    }
    return result;
  }

  let result;
  let isUnique = false;

  while (!isUnique) {
    result = randomString();
    const [rows] = await db.query(
      `SELECT id FROM bills WHERE bill_id = ?`,
      [result]
    );
    if (rows.length === 0) {
      isUnique = true; // unique bill_id
    }
  }

  return 'BILLID-'+result;
}
const createMedicationBill = async ({
  user_id,
  created_by,
  appointment_id,
  clinic_id,
  medication_ids,
  discount = 0,
  discount_type = "amount",
  bill_id = null,
  connection, 
}) => {
  const conn = connection || (await db.getConnection());
  const externalConn = !!connection;

  try {
    if (!user_id || !appointment_id || !clinic_id)
      throw new Error("user_id, appointment_id, and clinic_id are required");

    if (!Array.isArray(medication_ids) || medication_ids.length === 0)
      throw new Error("medication_ids[] are required");

    //   Fetch user
    const [[user]] = await conn.query(
      `SELECT full_name FROM users WHERE id=?`,
      [user_id]
    );
    if (!user) throw new Error("User not found");

    //   Check billing status
    const [[clinic]] = await conn.query(
      `SELECT medication_billing_status FROM clinics WHERE id=?`,
      [clinic_id]
    );
    if (!clinic || clinic.medication_billing_status === 0)
      throw new Error("Medication billing is disabled for this clinic");

    //   Get meds
    const [medications] = await conn.query(
      `SELECT id, medication_name, price AS amount
         FROM treatment_medications
        WHERE id IN (?) AND status = 0`,
      [medication_ids]
    );

    if (medications.length !== medication_ids.length)
      throw new Error("Some medications not found or already billed");

    //   Calculate total
    const totalAmount = medications.reduce(
      (sum, m) => sum + Number(m.amount || 0),
      0
    );
    let afterDiscount = totalAmount;
    if (discount_type === "amount")
      afterDiscount -= discount;
    else if (discount_type === "percentage")
      afterDiscount -= (afterDiscount * discount) / 100;

    let targetBillId;
    let generatedBillId;

    if (bill_id) {
      // Update existing direct medication bill
      const [[existingBill]] = await conn.query(
        `SELECT id, bill_id, amount, total_amount, paid_amount, status, item_type FROM bills WHERE id=?`,
        [bill_id]
      );
      if (!existingBill) {
        throw new Error("Direct medication bill not found");
      }
      if (existingBill.item_type !== "medication") {
        throw new Error("Target bill is not a medication bill");
      }

      const existingBillAmount = Number(existingBill.total_amount || existingBill.amount || 0);
      if (Math.abs(totalAmount - existingBillAmount) > 0.01) {
        throw new Error(
          `Prescribed medications total (₹${totalAmount}) must match the direct bill amount (₹${existingBillAmount}) exactly.`
        );
      }

      targetBillId = existingBill.id;
      generatedBillId = existingBill.bill_id;

      // Clean any existing placeholder items
      await conn.query(`DELETE FROM bill_items WHERE bill_id=?`, [targetBillId]);

      // Update the bill record
      await conn.query(
        `UPDATE bills SET user_id=?, created_by=?, appointment_id=?, clinic_id=?, amount=?, discount=?, discount_type=?, total_amount=?, item_type='medication', patient_name=? WHERE id=?`,
        [user_id, created_by, appointment_id, clinic_id, totalAmount, discount, discount_type, afterDiscount, user.full_name, targetBillId]
      );
    } else {
      // Insert new medication bill
      const [billResult] = await conn.query(
        `INSERT INTO bills 
          (user_id,created_by, appointment_id, clinic_id, amount, discount, discount_type, total_amount, paid_amount, status, item_type, patient_name)
         VALUES (?,?, ?, ?, ?, ?, ?, ?, 0, 'unpaid', 'medication', ?)`,
        [
          user_id,
          created_by,
          appointment_id,
          clinic_id,
          totalAmount,
          discount,
          discount_type,
          afterDiscount,
          user.full_name,
        ]
      );
      targetBillId = billResult.insertId;
      generatedBillId = await generateUniqueBillId(conn, 7);
      await conn.query(`UPDATE bills SET bill_id=? WHERE id=?`, [
        generatedBillId,
        targetBillId,
      ]);
    }

    //   Insert bill_items
    const billItems = medications.map((m) => [
      "medication",
      targetBillId,
      m.id,
      m.medication_name,
      Number(m.amount || 0),
      0,
      "unpaid",
    ]);
    await conn.query(
      `INSERT INTO bill_items 
        (item_type, bill_id, item_id, item_name, amount, paid_amount, status)
       VALUES ?`,
      [billItems]
    );

    //   Mark medications as billed
    await conn.query(
      `UPDATE treatment_medications SET medication_billing_status = 1, status = 1 WHERE id IN (?)`,
      [medication_ids]
    );

    return {
      success: true,
      bill_id: generatedBillId,
      total_amount: afterDiscount,
      total_items: medications.length,
    };
  } catch (error) {
    console.error(" createMedicationBill error:", error.message);
    return { success: false, message: error.message };
  } finally {
    if (!externalConn && conn) conn.release();
  }
};

const generateMedicationBillDirect = async (req, res, next) => {
  let { user_id, appointment_id, medication_ids, discount, discount_type } = req.body;
  let clinic_id = req.body.clinic_id || req.user?.branch_id;
  const created_by = req.user?.id;

  try {
    if (!medication_ids || !Array.isArray(medication_ids) || medication_ids.length === 0) {
      return res.status(400).json({ success: false, message: "Please select at least one medication to bill" });
    }

    if (!user_id && appointment_id) {
      const [[apt]] = await db.query(`SELECT user_id, branch_id FROM appointments WHERE id=?`, [appointment_id]);
      if (apt) {
        user_id = apt.user_id;
        if (!clinic_id) clinic_id = apt.branch_id;
      }
    }

    if (!user_id && medication_ids.length > 0) {
      const [[med]] = await db.query(
        `SELECT ut.user_id, ut.branch_id FROM treatment_medications tm JOIN user_treatments ut ON tm.treatment_id = ut.id WHERE tm.id=?`,
        [medication_ids[0]]
      );
      if (med) {
        user_id = med.user_id;
        if (!clinic_id) clinic_id = med.branch_id;
      }
    }

    const billResult = await createMedicationBill({
      user_id: Number(user_id),
      created_by: Number(created_by),
      appointment_id: Number(appointment_id),
      clinic_id: Number(clinic_id),
      medication_ids: medication_ids.map(Number),
      discount: Number(discount || 0),
      discount_type: discount_type || "amount",
    });

    if (!billResult.success) {
      return res.status(200).json({ success: false, message: billResult.message });
    }

    return res.status(200).json({
      success: true,
      message: "Medication bill generated successfully",
      bill_id: billResult.bill_id,
      total_amount: billResult.total_amount,
    });
  } catch (error) {
    console.error("generateMedicationBillDirect error:", error);
    next(error);
  }
};

const updateTreatmentMedication = async (req, res,next) => {
  const {
    id,
    dosage_intake_timing,
    frequency,
    dosage_quantity,
    days,
    price,
    notes,
  } = req.body;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Medication ID is required" });
  }

  const updateFields = {};
  if (dosage_intake_timing !== undefined)
    updateFields.dosage_intake_timing = JSON.stringify(dosage_intake_timing);
  if (frequency !== undefined) updateFields.frequency = frequency;
  if (dosage_quantity !== undefined)
    updateFields.dosage_quantity = dosage_quantity;
  if (days !== undefined) updateFields.days = days;
  if (price !== undefined) updateFields.price = price;
  if (notes !== undefined && notes.trim() !== "") {
    updateFields.notes = notes.trim();
  }

  if (Object.keys(updateFields).length === 0) {
    return res
      .status(400)
      .json({ success: false, message: "No fields to update" });
  }

  let connection;
  try {
    connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection updatetreatmentmedication");
    const [existing] = await connection.query(
      `SELECT id FROM treatment_medications WHERE id = ?`,
      [id]
    );
    if (existing.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Medication not found" });
    }

    await connection.query(`UPDATE treatment_medications SET ? WHERE id = ?`, [
      updateFields,
      id,
    ]);

    res
      .status(200)
      .json({ success: true, message: "Medication updated successfully" });
  } catch (error) {
    console.error("Error updating medication:", error);
    //res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
const getMedicationById = async (req, res,next) => {
  const { id } = req.body;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Medication ID is required" });
  }

  try {
    const [rows] = await db.query(
      `SELECT *
       FROM treatment_medications 
       WHERE id = ?`,
      [id]
    );

    if (rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Medication not found" });
    }

    const med = rows[0];
    try {
      if (med.dosage_intake_timing) {
        med.dosage_intake_timing = JSON.parse(med.dosage_intake_timing);
      }
    } catch (_) {}

    res.status(200).json({ success: true, medication: med });
  } catch (error) {
    console.error("Get medication error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  }
};
const getMedicationsByTreatmentId1 = async (req, res,next) => {
  const { treatment_id, appointment_id } = req.body;
  const currentUser = req.user;
  let user_id = req.body.user_id || null;

  if (currentUser.role_id === 7) {
    user_id = currentUser.id;
  }
  const branch_id = req.user.branch_id ? req.user.branch_id : null;
  try {
    let medications = [];

    // If user_id is present, filter medications by user's treatments
    if (user_id) {
      let treatmentQuery = `SELECT id FROM user_treatments WHERE user_id = ?`;
      const treatmentParams = [user_id];

      if (treatment_id) {
        treatmentQuery += ` AND id = ?`;
        treatmentParams.push(treatment_id);
      }

      // if (appointment_id) {
      //   treatmentQuery += ` AND appointment_id = ?`;
      //   treatmentParams.push(appointment_id);
      // }
      if (appointment_id) {
      
      const[[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`,[appointment_id])
      if(isafollowup && isafollowup.follow_up_status ===2) {
        let inprogressQuery=`SELECT id FROM user_treatments WHERE delete_status=0 AND user_id=? `;
        let inprogressParams=[user_id];
        if(branch_id){
          inprogressQuery+=` AND branch_id=?`;
          inprogressParams.push(branch_id);
        }
        const [inprogresstreatments]= await db.query(inprogressQuery,inprogressParams);
       // console.log("tefgasdf",inprogresstreatments);
        if(inprogresstreatments.length>0){
        const trIds = inprogresstreatments.map(t=>t.id);
       // console.log("tids",trIds);
          const placeholders = trIds.map(() => "?").join(", ");
          treatmentQuery += ` AND (id IN (${placeholders}) OR appointment_id = ?)`;
          treatmentParams.push(...trIds,appointment_id);
      }else{
        treatmentQuery += ` AND appointment_id = ?`;
       treatmentParams.push(appointment_id);
      }
    }
    else{
       treatmentQuery += ` AND appointment_id = ?`;
       treatmentParams.push(appointment_id);
    }
  }
      // if (branch_id) {
      //   treatmentQuery += ` AND branch_id = ?`;
      //   treatmentParams.push(branch_id);
      // }

      const [userTreatments] = await db.query(treatmentQuery, treatmentParams);
      const treatmentIds = userTreatments.map((t) => t.id);

      const [medicationRows] = await db.query(
        `SELECT t.*, COALESCE(ct.treatment_name, ut.treatment_name, CONCAT('Appointment #', IFNULL(a.appointment_id, a.id))) AS treatment_name,
                a.appointment_id AS apt_id, c.clinic_name, c.branch_name
         FROM treatment_medications t
          LEFT JOIN user_treatments ut ON t.treatment_id = ut.id
          LEFT JOIN clinic_treatment_types ct ON ut.treatment_type = ct.id
          LEFT JOIN appointments a ON t.appointment_id=a.id
          LEFT JOIN clinics c ON a.branch_id=c.id
        WHERE (${appointment_id ? "t.appointment_id = ? OR " : ""} ${treatmentIds.length > 0 ? "t.treatment_id IN (?)" : "1=0"}) 
        ORDER BY t.id DESC`,
        appointment_id ? (treatmentIds.length > 0 ? [appointment_id, treatmentIds] : [appointment_id]) : [treatmentIds]
      );

      medications = medicationRows.map((row) => {
        try {
          if (row.dosage_intake_timing) {
            row.dosage_intake_timing = JSON.parse(row.dosage_intake_timing);
          }
          row.created_at = formatLocalDate(row.created_at);
        } catch (_) {}
        return row;
      });
    } else {
      // fallback query if no user_id filtering
      let query = `SELECT t.*,ct.treatment_name,a.appointment_id AS apt_id,c.clinic_name,c.branch_name
       FROM treatment_medications t
      LEFT JOIN clinic_treatment_types ct ON t.treatment_id = ct.id
      LEFT JOIN appointments a ON t.appointment_id=a.id
      LEFT JOIN clinics c ON a.branch_id=c.id
      WHERE 1=1`;
      const queryParams = [];

      if (treatment_id) {
        query += ` AND t.treatment_id = ?`;
        queryParams.push(treatment_id);
      }

      // if (appointment_id) {
      //   query += ` AND t.appointment_id = ?`;
      //   queryParams.push(appointment_id);
      // }
      if (appointment_id) {
      
      const[[isafollowup]] = await db.query(`SELECT user_id,follow_up_status FROM appointments WHERE id = ?`,[appointment_id])
      if(isafollowup && isafollowup.follow_up_status ===2) {
        let inprogressQuery=`SELECT id FROM user_treatments WHERE  delete_status=0 AND user_id=? `;
        let inprogressParams=[isafollowup.user_id];
        if(branch_id){
          inprogressQuery+=` AND branch_id=?`;
          inprogressParams.push(branch_id);
        }
        const [inprogresstreatments]= await db.query(inprogressQuery,inprogressParams);
       // console.log("tefgasdf",inprogresstreatments);
        if(inprogresstreatments.length>0){
        const trIds = inprogresstreatments.map(t=>t.id);
       // console.log("tids",trIds);
          const placeholders = trIds.map(() => "?").join(", ");
          query += ` AND (t.treatment_id IN (${placeholders}) OR t.appointment_id = ?)`;
          queryParams.push(...trIds,appointment_id);
      }else{
        query += ` AND t.appointment_id = ?`;
       queryParams.push(appointment_id);
      }
    }
    else{
       query += ` AND t.appointment_id = ?`;
       queryParams.push(appointment_id);
    }
  }
      query += ` ORDER BY t.id DESC`;
      //console.log("query", query, queryParams);
      const [rows] = await db.query(query, queryParams);

      medications = rows.map((row) => {
        try {
          if (row.dosage_intake_timing) {
            row.dosage_intake_timing = JSON.parse(row.dosage_intake_timing);
          }
          row.created_at = formatLocalDate(row.created_at);
        } catch (_) {}
        return row;
      });
    }

    return res.status(200).json({ success: true, medications });
  } catch (error) {
    console.error("Get medications error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  }
};
const getMedicationsByTreatmentId = async (req, res,next) => {
  const { treatment_id, appointment_id } = req.body;
  const currentUser = req.user;
  let user_id = req.body.user_id || null;

  if (currentUser.role_id === 7) {
    user_id = currentUser.id;
  }
  const branch_id = req.user.branch_id ? req.user.branch_id : null;
  try {
    let medications = [];
    let rows=[]
   let medication_billing_status;
   if(branch_id){
    const [[getstatus]] = await db.query(`SELECT medication_billing_status FROM clinics WHERE id=?`,[branch_id]);
    console.log(getstatus)
    if(getstatus){
    medication_billing_status=getstatus.medication_billing_status;
    }
   }
    let query = `
      SELECT t.*, 
             COALESCE(
               ut.treatment_name, 
               ct.treatment_name, 
               t.template_name,
               (SELECT mt.title FROM medication_templates mt WHERE mt.medication_id = t.medication_id LIMIT 1),
               'Custom Prescription'
             ) AS treatment_name,
             a.appointment_id AS apt_id, 
             c.clinic_name, 
             c.branch_name
      FROM treatment_medications t
      LEFT JOIN user_treatments ut ON t.treatment_id = ut.id
      LEFT JOIN clinic_treatment_types ct ON t.treatment_id = ct.id
      LEFT JOIN appointments a ON t.appointment_id = a.id
      LEFT JOIN clinics c ON a.branch_id = c.id
      WHERE 1=1
    `;
    const queryParams = [];

    if (appointment_id) {
      query += ` AND t.appointment_id = ?`;
      queryParams.push(appointment_id);
    } else if (user_id) {
      query += ` AND (t.appointment_id IN (SELECT id FROM appointments WHERE user_id = ?) OR t.treatment_id IN (SELECT id FROM user_treatments WHERE user_id = ?))`;
      queryParams.push(user_id, user_id);
    }

    if (treatment_id) {
      query += ` AND t.treatment_id = ?`;
      queryParams.push(treatment_id);
    }

    query += ` ORDER BY t.id DESC`;
    [rows] = await db.query(query, queryParams);
      const grouped = {};
    for (const row of rows) {
      if (row.dosage_intake_timing && typeof row.dosage_intake_timing === "string") {
        try {
          row.dosage_intake_timing = JSON.parse(row.dosage_intake_timing);
        } catch {
          row.dosage_intake_timing = [];
        }
      }
      row.created_at = formatLocalDate(row.created_at);

    const key = `${row.treatment_id}_${row.template_name || row.treatment_name}_${row.created_at}_${row.medication_billing_status || row.status || 0}`;
if (!grouped[key]) {
  grouped[key] = {
    treatment_id: row.treatment_id,
    treatment_name: row.treatment_name,
    clinic_name: row.clinic_name,
    branch_name: row.branch_name,
    created_at: row.created_at,
    bill_generated: row.medication_billing_status === 1 || row.status === 1,
    apt_id: row.apt_id,
    medications: [],
  };
}
grouped[key].medications.push({
  id: row.id,
  appointment_id: row.appointment_id,
  medication_id: row.medication_id,
  medication_name: row.medication_name,
  dosage_quantity: row.dosage_quantity,
  dosage_intake_timing: row.dosage_intake_timing,
  frequency: row.frequency,
  days: row.days,
  price: row.price,
  notes: row.notes,
  status: row.status !== undefined ? row.status : (row.medication_billing_status || 0),
  created_at: row.created_at,
  apt_id: row.apt_id,
  medication_billing_status: row.medication_billing_status !== undefined ? row.medication_billing_status : (row.status || 0),
});
    }

    return res
      .status(200)
      .json({ success: true,medication_billing_status, medications: Object.values(grouped) });
    
  } catch (error) {
    console.error("Get medications error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  }
};

const deleteMedicationById = async (req, res,next) => {
  const { id } = req.body;

  if (!id) {
    return res
      .status(400)
      .json({ success: false, message: "Medication ID is required" });
  }

  try {
    const [result] = await db.query(
      `DELETE FROM treatment_medications WHERE id = ?`,
      [id]
    );

    if (result.affectedRows === 0) {
      return res.status(200).json({
        success: true,
        message: "Medication not found or already deleted",
      });
    }

    res
      .status(200)
      .json({ success: true, message: "Medication deleted successfully" });
  } catch (error) {
    console.error("Delete medication error:", error);
    // res.status(500).json({ success: false, message: "Internal server error" });
    error.module = "medications";
    next(error);
  }
};

const enrichWithDoctorAndBranch = async (records) => {
  return Promise.all(
    records.map(async (record) => {
      const [[doctor]] = await db.query(
        `SELECT 
         u.full_name AS name,
         u.email,
         u.phone_number,
         u.profile,
         d.doctor_id,
         d.designation,
         d.reg_no,
         d.bio
       FROM users u
       LEFT JOIN doctors d ON u.id = d.user_id
       WHERE u.id = ?`,
        [record.doctor_id]
      );

      const [[branch]] = await db.query(
        `SELECT 
         id AS clinic_id,
         clinic_name,
         clinic_logo,
         clinic_city,
         clinic_state,
         clinic_country,
         email AS clinic_email,
         mobile_number AS clinic_phone_number,
         person_name
       FROM clinics
       WHERE id = ?`,
        [record.branch_id]
      );

      return {
        ...record,
        doctor_data: doctor || null,
        branch_data: branch || null,
      };
    })
  );
};

const getuserreportsdata = async (req, res,next) => {
  const {
    user_id: bodyUserId,
    appointment_id,
    branch_id: bodyBranchId,
  } = req.body;
  const authUser = req.user;
  const derivedBranchId = authUser.branch_id;
  const branch_id = bodyBranchId || derivedBranchId;
  //  console.log("branch_id", branch_id);

  let user_id = bodyUserId;
  let appointment_data = null;

  try {
    
    if (appointment_id) {
      const [appointmentRows] = await db.query(
        `SELECT a.*, 
            u.full_name AS patient_name, 
            u.email AS patient_email, 
            u.phone_number AS patient_phone
     FROM appointments a
     LEFT JOIN users u ON a.user_id = u.id
     WHERE a.id = ?`,
        [appointment_id]
      );

      if (appointmentRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: "Appointment not found." });
      }

      appointment_data = appointmentRows[0];
      user_id = appointment_data.user_id;

      //   Branch mismatch check
      const appointmentBranchId = appointment_data.branch_id;
      if (appointmentBranchId !== branch_id) {
        return res.status(403).json({
          success: false,
          message: "Appointment does not belong to this branch.",
        });
      }
    }

    if (!user_id) {
      return res
        .status(400)
        .json({ success: false, message: "User ID is required." });
    }

   
    const [userdata] = await db.query(
      `SELECT * FROM users WHERE id = ? AND role_id = 7`,
      [user_id]
    );
    if (userdata.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

  
    let examQuery = `
      SELECT ue.*, mho.name AS medical_history_name
      FROM user_examinations ue
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      WHERE ue.user_id = ? AND ue.branch_id = ?
    `;
    const examParams = [user_id, branch_id];

    if (appointment_id) {
      examQuery += ` AND ue.appointment_id = ?`;
      examParams.push(appointment_id);
    }

    const [rawExaminations] = await db.query(examQuery, examParams);
    const enrichedExaminations = await enrichWithDoctorAndBranch(
      rawExaminations
    );

    const examinationMap = {};
    for (const exam of enrichedExaminations) {
      examinationMap[exam.id] = exam;
    }

 
    const getEnrichedTreatmentsByType = async (type) => {
      let treatmentQuery = `
        SELECT 
          ut.*, ue.medical_history_id, mho.name AS medical_history_name
        FROM user_treatments ut
        LEFT JOIN user_examinations ue ON ut.examination_id = ue.id
        LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
        WHERE ut.user_id = ? AND ut.branch_id = ? AND ut.treatment_type = ?
      `;
      const treatmentParams = [user_id, branch_id, type];

      if (appointment_id) {
        treatmentQuery += ` AND ut.appointment_id = ?`;
        treatmentParams.push(appointment_id);
      }

      treatmentQuery += ` ORDER BY ut.id DESC`;
      const [treatments] = await db.query(treatmentQuery, treatmentParams);

      const enriched = await Promise.all(
        treatments.map(async (treatment) => {
          const [[doctor]] = await db.query(
            `SELECT 
             u.full_name AS name,
             u.email,
             u.phone_number,
             u.profile,
             d.doctor_id,
             d.designation,
             d.reg_no,
             d.bio
           FROM users u
           LEFT JOIN doctors d ON u.id = d.user_id
           WHERE u.id = ?`,
            [treatment.doctor_id]
          );

          const [[branch]] = await db.query(
            `SELECT 
             id AS clinic_id,
             clinic_name,
             clinic_logo,
             clinic_city,
             clinic_state,
             clinic_country,
             email AS clinic_email,
             mobile_number AS clinic_phone_number,
             person_name
           FROM clinics
           WHERE id = ?`,
            [treatment.branch_id]
          );

          return {
            ...treatment,
            doctor_data: doctor || null,
            branch_data: branch || null,
            examination_data: examinationMap[treatment.examination_id] || null,
          };
        })
      );

      return enriched;
    };

   
    const advised_treatments = await getEnrichedTreatmentsByType(0);
    const current_treatments = await getEnrichedTreatmentsByType(1);

   
    const [medicalhistoryData] = await db.query(
      `SELECT umh.*, mho.name AS medical_history_name
       FROM user_medicalhistory umh
       LEFT JOIN medical_history_options mho ON umh.medical_history = mho.id
       WHERE umh.user_id = ?`,
      [user_id]
    );

    return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      data: {
        ...userdata[0],
        appointment_data,
        medical_history: medicalhistoryData,
        user_examinations: enrichedExaminations,
        advised_treatments,
        current_treatments,
      },
    });
  } catch (error) {
    console.error("Error in getuserreportsdata:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "reports";
    next(error);
  }
};

// const getUserExaminations = async (req, res,next) => {
//   const { user_id, appointment_id, branch_id: bodyBranchId } = req.body;
//   const authUser = req.user;
//   const branch_id = bodyBranchId || authUser.branch_id;

//   try {
//     const [userRows] = await db.query(
//       `SELECT * FROM users WHERE id = ? AND role_id = 7`,
//       [user_id]
//     );
//     if (userRows.length === 0)
//       return res
//         .status(404)
//         .json({ success: false, message: "User not found." });

//     let examQuery = `
//       SELECT ue.*, mho.name AS medical_history_name,dt.diagnosis_name
//       FROM user_examinations ue
//       LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
//       LEFT JOIN clinic_diagnosis_type dt on ue.diagnosis_id = dt.id
//       WHERE ue.user_id = ? 
//     `;
//     const params = [user_id];
//     if (branch_id) {
//       examQuery += ` AND ue.branch_id = ? `;
//       params.push(branch_id);
//     }
//     if (appointment_id) {
//       examQuery += ` AND ue.appointment_id = ?`;
//       params.push(appointment_id);
//     }
//     examQuery += ` ORDER BY ue.created_at DESC`;
//     const [rawExaminations] = await db.query(examQuery, params);
//     const enriched = await Promise.all(
//       rawExaminations.map(async (exam) => {
//         const [[doctor]] = await db.query(
//           `
//     SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
//     FROM users u 
//     LEFT JOIN doctors d ON u.id = d.user_id 
//     WHERE d.id = ?`,
//           [exam.doctor_id]
//         );

//         const [[branch]] = await db.query(
//           `
//     SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
//            email AS clinic_email, mobile_number AS clinic_phone_number, person_name
//     FROM clinics WHERE id = ?`,
//           [exam.branch_id]
//         );

//         // Handle complaint_id array (example: "[6,5,7]")
//         let complaintData = [];
//         try {
//           const complaintIds = JSON.parse(exam.complaint_id || "[]"); // Ensure it's an array
//           if (Array.isArray(complaintIds) && complaintIds.length > 0) {
//             const placeholders = complaintIds.map(() => "?").join(", ");
//             const [complaints] = await db.query(
//               `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
//               complaintIds
//             );
//             complaintData = complaints;
//           }
//         } catch (err) {
//           console.error("Invalid complaint_id format:", exam.complaint_id);
//         }

//         return {
//           // ...exam,
//           id: exam.id,
//           user_id: exam.user_id,
//           examination_id: exam.examination_id,
//           doctor_id: exam.doctor_id,
//           appointment_id: exam.appointment_id,
//           diagnosis_id: exam.diagnosis_id,
//           branch_id: exam.branch_id,
//           tooth_id: exam.tooth_id,
//           medical_history_id: exam.medical_history_id,
//           complaint_id: exam.complaint_id,
//           observation: exam.observation,
//           status: exam.status,
//           delete_status: exam.delete_status,
//           created_at: formatLocalDate(exam.created_at),
//           updated_at: exam.updated_at,
//           examination_name: exam.examination_name,
//           medical_history_name: exam.medical_history_name,
//           diagnosis_name: exam.diagnosis_name,

//           doctor_data: doctor || null,
//           branch_data: branch || null,
//           complaint_data: complaintData,
//         };
//       })
//     );

//     res.status(200).json({
//       success: true,
//       message: "data fetched successfully",
//       user: userRows[0],
//       user_examinations: enriched,
//     });
//   } catch (error) {
//     console.error("getUserExaminations error:", error);
//   //  res.status(500).json({ success: false, message: "Internal server error." });
     //error.module = "examinations";
  //next(error);
//   }
// };

const getUserExaminations = async (req, res,next) => {
  const { user_id, appointment_id, branch_id: bodyBranchId } = req.body;
  const authUser = req.user;
  const branch_id = bodyBranchId || authUser.branch_id;

  try {
    const [userRows] = await db.query(
      `SELECT * FROM users WHERE id = ? AND role_id = 7`,
      [user_id]
    );
    if (userRows.length === 0)
      return res
        .status(404)
        .json({ success: false, message: "User not found." });

    let numericAppointmentId = null;
    if (appointment_id) {
      if (typeof appointment_id === "number" || /^\d+$/.test(String(appointment_id))) {
        numericAppointmentId = Number(appointment_id);
      }
      const [[apt]] = await db.query(
        `SELECT id FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );
      if (apt) {
        numericAppointmentId = apt.id;
      }
    }

    let examQuery = `
      SELECT ue.*, mho.name AS medical_history_name,a.appointment_id AS apt_id
      FROM user_examinations ue
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      LEFT JOIN appointments a ON ue.appointment_id=a.id
      WHERE ue.user_id = ? AND ue.delete_status=0 
    `;
    const params = [user_id];
    let useddiagids =[];
    if (numericAppointmentId) {
      const [[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`, [numericAppointmentId]);
      if (isafollowup && isafollowup.follow_up_status === 2) {
        let inprogressQuery = `SELECT id,examination_id FROM user_treatments WHERE delete_status=0 AND user_id=?`;
        let inprogressParams = [user_id];
        if (branch_id) {
          inprogressQuery += ` AND branch_id=?`;
          inprogressParams.push(branch_id);
        }
        const [inprogresstreatments] = await db.query(inprogressQuery, inprogressParams);
        if (inprogresstreatments.length > 0) {
          const examIds = inprogresstreatments.map(t => t.examination_id);
          if (examIds.length > 0) {
            const placeholders = examIds.map(() => "?").join(", ");
            examQuery += ` AND (ue.id IN (${placeholders}) OR ue.appointment_id = ?)`;
            params.push(...examIds, numericAppointmentId);
          }
        } else {
          examQuery += ` AND ue.appointment_id = ?`;
          params.push(numericAppointmentId);
        }
      } else {
        examQuery += ` AND ue.appointment_id = ?`;
        params.push(numericAppointmentId);
      }
      const [treatmentIds] = await db.query(
        `SELECT id,examination_id,diagnosis_id FROM user_treatments WHERE appointment_id=? AND delete_status=0`,
        [numericAppointmentId]
      );
      
      if (treatmentIds.length > 0) {
        treatmentIds.forEach(d => {
          if (d.diagnosis_id !== null && d.diagnosis_id.length > 0)
            useddiagids.push(...d.diagnosis_id);
        });
      }
    }
    examQuery += ` ORDER BY ue.created_at DESC`;
    const [rawExaminations] = await db.query(examQuery, params);

    const enriched = await Promise.all(
      rawExaminations.map(async (exam) => {
        // doctor info
        const [[doctor]] = await db.query(
          `
          SELECT u.full_name, u.email, u.phone_number, u.profile,
                 d.designation, d.reg_no, d.bio
          FROM users u
          LEFT JOIN doctors d ON u.id = d.user_id
          WHERE d.id = ?`,
          [exam.doctor_id]
        );

        // branch info
        const [[branch]] = await db.query(
          `
          SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
                 email AS clinic_email, mobile_number AS clinic_phone_number, person_name
          FROM clinics WHERE id = ?`,
          [exam.branch_id]
        );

        // complaint info
        let complaintData = [];
        try {
          const complaintIds = typeof exam.complaint_id === "string" ? JSON.parse(exam.complaint_id || "[]") : (exam.complaint_id || []);
          if (Array.isArray(complaintIds) && complaintIds.length > 0) {
            const placeholders = complaintIds.map(() => "?").join(", ");
            const [complaints] = await db.query(
              `SELECT id, chief_name
               FROM clinic_chief_complaints
               WHERE id IN (${placeholders})`,
              complaintIds
            );
            complaintData = complaints;
          }
        } catch (err) {
          console.error("Invalid complaint_id format:", exam.complaint_id);
        }

        // mappings (tooth_id + diagnosis_id)
        const [mappingRows] = await db.query(
          `SELECT tooth_id, diagnosis_id, id
           FROM examination_diagnosis
           WHERE examination_id = ?`,
          [exam.id]
        );

        const mappings = [];
        for (const row of mappingRows) {
          let diagIds = [];
          try {
            if (row.diagnosis_id) {
              if (typeof row.diagnosis_id === "string") {
                diagIds = JSON.parse(row.diagnosis_id);
              } else if (Array.isArray(row.diagnosis_id)) {
                diagIds = row.diagnosis_id;
              } else {
                diagIds = [row.diagnosis_id];
              }
            }
          } catch {
            diagIds = [];
          }
          let toothIds = [];
          try {
            if (row.tooth_id) {
              if (typeof row.tooth_id === "string") {
                toothIds = JSON.parse(row.tooth_id);
              } else if (Array.isArray(row.tooth_id)) {
                toothIds = row.tooth_id;
              } else {
                toothIds = [row.tooth_id];
              }
            }
          } catch {
            toothIds = [];
          }
          // fetch diagnosis names
          let diagnosisData = [];
          if (diagIds && diagIds.length > 0) {
            const placeholders = diagIds.map(() => "?").join(", ");
            let diagRows = [];
            if (exam.branch_id) {
              const [clinicRows] = await db.query(
                `SELECT id, main_catalog_id, diagnosis_name
                 FROM clinic_diagnosis_type
                 WHERE clinic_id = ? AND (id IN (${placeholders}) OR main_catalog_id IN (${placeholders}))`,
                [exam.branch_id, ...diagIds, ...diagIds]
              );
              diagRows = clinicRows;
            }
            if (diagRows.length === 0) {
              const [masterRows] = await db.query(
                `SELECT id, diagnosis_name FROM diagnosis_type WHERE id IN (${placeholders})`,
                diagIds
              );
              diagRows = masterRows;
            }
            const finalDiagnosisData = diagIds.map(dId => {
              const matched = diagRows.find(r => Number(r.id) === Number(dId) || Number(r.main_catalog_id) === Number(dId)) || diagRows[0];
              return {
                id: dId,
                diagnosis_name: matched ? matched.diagnosis_name : `Diagnosis #${dId}`,
                status: (numericAppointmentId && useddiagids.includes(dId)) ? 1 : 0
              };
            });
            diagnosisData = finalDiagnosisData;
          }

          mappings.push({
            tooth_id: toothIds,
            diagnosis_id: diagIds,
            diagnosis_data: diagnosisData
          });
        }
        let can_delete=0;
        const [getex] = await db.query(
      `SELECT id FROM user_treatments WHERE examination_id=? AND delete_status=0`,
      [exam.id]
    );
    if (getex.length > 0) {
      can_delete=1;
    }
        return {
          id: exam.id,
          user_id: exam.user_id,
          examination_id: exam.examination_id,
          doctor_id: exam.doctor_id,
          appointment_id: exam.appointment_id,
          apt_id:exam.apt_id,
          branch_id: exam.branch_id,
          medical_history_id: exam.medical_history_id,
          complaint_id: exam.complaint_id,
          observation: exam.observation,
          status: exam.status,
          selection_type:exam.selection_type,
          delete_status: exam.delete_status,
          can_delete:can_delete,
          created_at: formatLocalDate(exam.created_at),
          updated_at: exam.updated_at,
          examination_name: exam.examination_name,
          medical_history_name: exam.medical_history_name,

          doctor_data: doctor || null,
          branch_data: branch || null,
          complaint_data: complaintData,
          diagnosis_data:mappings
        };
      })
    );

    res.status(200).json({
      success: true,
      message: "data fetched successfully",
      user: userRows[0],
      user_examinations: enriched,
    });
  } catch (error) {
    console.error("getUserExaminations error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "examinations";
    next(error);
  }
};

const getUserExaminationById = async (req, res,next) => {
  const { id } = req.body;
  const authUser = req.user;
  if(!id){
    return res.status(400).json({ success: false, message: "Invalid examination ID." });
  }
  try {
    let examQuery = `
      SELECT ue.*, mho.name AS medical_history_name,dt.diagnosis_name
      FROM user_examinations ue
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      LEFT JOIN diagnosis_type dt on ue.diagnosis_id = dt.id
      WHERE ue.id = ? 
    `;
    const params = [id];
 let useddiagids =[];
    const [rawExaminations] = await db.query(examQuery, params);
    const enriched = await Promise.all(
      rawExaminations.map(async (exam) => {
        const [[doctor]] = await db.query(
          `
    SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
    FROM users u 
    LEFT JOIN doctors d ON u.id = d.user_id 
    WHERE d.id = ?`,
          [exam.doctor_id]
        );

        const [[branch]] = await db.query(
          `
    SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
           email AS clinic_email, mobile_number AS clinic_phone_number, person_name
    FROM clinics WHERE id = ?`,
          [exam.branch_id]
        );
        const [[userRows]] = await db.query(
          `SELECT id, role_id, full_name, email, dob, gender, phone_number, relation,
                alternate_phone_number, alternate_phone_number_country_code, occupation,
                origin_country, country, state, address, profile, status,delete_status,
                created_at, updated_at,
                TIMESTAMPDIFF(
                    YEAR,
                    STR_TO_DATE(CONCAT('01/', dob), '%d/%m/%Y'),
                    CURDATE()
                  ) - 
                  (DATE_FORMAT(CURDATE(), '%m') < DATE_FORMAT(STR_TO_DATE(CONCAT('01/', dob), '%d/%m/%Y'), '%m'))
                  AS age
       FROM users
       WHERE id=?`,
          [exam.user_id]
        );

        // Handle complaint_id array (example: "[6,5,7]")
        let complaintData = [];
        try {
          const complaintIds = JSON.parse(exam.complaint_id || "[]"); // Ensure it's an array
          if (Array.isArray(complaintIds) && complaintIds.length > 0) {
            const placeholders = complaintIds.map(() => "?").join(", ");
            const [complaints] = await db.query(
              `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
              complaintIds
            );
            complaintData = complaints;
          }
        } catch (err) {
          console.error("Invalid complaint_id format:", exam.complaint_id);
        }
         // mappings (tooth_id + diagnosis_id)
        const [mappingRows] = await db.query(
          `SELECT tooth_id, diagnosis_id, id
           FROM examination_diagnosis
           WHERE examination_id = ?`,
          [exam.id]
        );

        const mappings = [];
        for (const row of mappingRows) {
          let diagIds = [];
try {
  if (row.diagnosis_id) {
    if (row.diagnosis_id) {
      diagIds = row.diagnosis_id; // JSON array
    }
  }
} catch {
  diagIds = [];
}
          let toothIds = [];
          try {
            if(row.tooth_id){
            toothIds = row.tooth_id;
            }
          } catch {}
          // fetch diagnosis names
          let diagnosisData = [];
if (diagIds.length > 0) {
  const placeholders = diagIds.map(() => "?").join(", ");
  const [diagRows] = await db.query(
    `SELECT id, diagnosis_name
     FROM clinic_diagnosis_type
     WHERE id IN (${placeholders})`,
    diagIds
  );
  if( useddiagids.length>0){
  diagRows.forEach(d => {
    if(useddiagids.includes(d.id)){
      d.status=1
    }
    else{
      d.status=0
    }
  });
}
  diagnosisData = diagRows;
}

          mappings.push({
            tooth_id: toothIds,
            diagnosis_id: diagIds,
            diagnosis_data: diagnosisData
          });
        }
        return {
          ...exam,
          user: userRows || null,
          doctor_data: doctor || null,
          branch_data: branch || null,
          complaint_data: complaintData,
          diagnosis_data:mappings
        };
      })
    );
    res.status(200).json({
      success: true,
      message: "data fetched successfully",
      user: enriched[0].user,
      user_examinations: enriched,
    });
  } catch (error) {
    console.error("getUserExaminations error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "examinations";
    next(error);
  }
};
// const getUserTreatments = async (req, res,next) => {
//   const { user_id, appointment_id, branch_id: bodyBranchId } = req.body;
//   const authUser = req.user;
//   const branch_id = bodyBranchId || authUser.branch_id;

//   try {
//     const [userRows] = await db.query(
//       `SELECT * FROM users WHERE id = ? AND role_id = 7`,
//       [user_id]
//     );
//     if (userRows.length === 0) {
//       return res
//         .status(404)
//         .json({ success: false, message: "User not found." });
//     }

//     const getExaminationData = async (examination_id) => {
//       if (!examination_id) return null;
//       let  rowsquery=
//         `
//         SELECT ue.*, mho.name AS medical_history_name,dt.diagnosis_name
//         FROM user_examinations ue
//         LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
//         LEFT JOIN clinic_diagnosis_type dt ON ue.diagnosis_id = dt.id
//         WHERE ue.id = ? AND ue.delete_status = 0
//       `;
//       let rowsparams = [examination_id];
//       if(branch_id){
//         rowsquery+=` AND ue.branch_id=? `
//         rowsparams.push(branch_id);
//       }
//       const [rows] = await db.query(rowsquery,
//         rowsparams
//       );
//       let complaintData = [];
//       if (rows.length === 0) return null;
//       try {
//         const complaintIds = JSON.parse(rows[0].complaint_id || "[]");
//         if (Array.isArray(complaintIds) && complaintIds.length > 0) {
//           const placeholders = complaintIds.map(() => "?").join(", ");
//           const [complaints] = await db.query(
//             `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
//             complaintIds
//           );
//           complaintData = complaints;
//         }
//       } catch (err) {
//         console.error("Invalid complaint_id format:", exam.complaint_id);
//       }

//       const exam = rows[0];

//       const [[doctor]] = await db.query(
//         `
//         SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
//         FROM users u LEFT JOIN doctors d ON u.id = d.user_id
//         WHERE u.id = ?
//       `,
//         [exam.doctor_id]
//       );

//       const [[branch]] = await db.query(
//         `
//         SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
//                email AS clinic_email, mobile_number AS clinic_phone_number, person_name
//         FROM clinics WHERE id = ?
//       `,
//         [exam.branch_id]
//       );

//       return {
//         ...exam,
//         complaint_data: complaintData || null,
//         doctor_data: doctor || null,
//         branch_data: branch || null,
//       };
//     };

//     const getTreatments = async (type) => {
//       let query = `
//           SELECT ut.*,
//                 ue.medical_history_id,
//                 mho.name AS medical_history_name,
//                 tt.id AS treatment_type_id,
//                 tt.treatment_name AS treatment_type_name
//           FROM user_treatments ut
//           LEFT JOIN user_examinations ue ON ut.examination_id = ue.id
//           LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
//           LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
//           WHERE ut.user_id = ?
//             AND ut.type = ?
//             AND ut.delete_status = 0
//         `;

//       const params = [user_id, type];

//      if (appointment_id) {
//       //  query += ` AND ut.appointment_id = ?`;
//       //  params.push(appointment_id);
//         const[[getapt]] = await db.query(`SELECT id,follow_up_status FROM appointments WHERE id=?`,[appointment_id]);
//         if(getapt && getapt.follow_up_status===2){
//         // const [getfollowups] = await db.query(`SELECT ut.appointment_id treatment_visits tv
//         //                                   LEFT JOIN user_treatments ut ON ut.id=tv.treatment_id
//         //                                    WHERE tv.appointment_id=?`,[appointment_id]);
//         query += `
//       AND (
//           ut.appointment_id = ?
//           OR ut.id IN (
//               SELECT treatment_id
//               FROM treatment_visits tv
//               WHERE tv.appointment_id = ?
//           )
//       )
//     `;
//     params.push(appointment_id, appointment_id);
//         }
//         else{
//            query += ` AND ut.appointment_id = ?`;
//        params.push(appointment_id);
//         }
//      }
//       if(branch_id){
//         query+=` AND ut.branch_id = ? `;
//         params.push(branch_id);
//       }

//       const [treatments] = await db.query(query, params);
//       return await Promise.all(
//         treatments.map(async (t) => {
//           const [[doctor]] = await db.query(
//             `
//           SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
//           FROM users u LEFT JOIN doctors d ON u.id = d.user_id
//           WHERE d.id = ?
//         `,
//             [t.doctor_id]
//           );

//           const [[branch]] = await db.query(
//             `
//           SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
//                  email AS clinic_email, mobile_number AS clinic_phone_number, person_name
//           FROM clinics WHERE id = ?
//         `,
//             [t.branch_id]
//           );

//           const examination_data = await getExaminationData(t.examination_id);
//           let follow_up_count = null;
//           let next_followup_date = null;
//           let remaining_follow_ups = null;
//           let visitdates = [];
//           let completedDates;
//           let id = null;
//           if (t.follow_ups !== null && type != 0) {
//             follow_up_count = t.follow_ups;
//             const [[followups]] = await db.query(
//               `SELECT * FROM treatment_visits WHERE status=0 AND treatment_id=?`,
//               [t.id]
//             );
//             if (!followups) {
//               next_followup_date = null;
//             } else {
//               next_followup_date = formatLocalDate(followups.visit_date);
//               id = followups.id;
//             }
//             const [[completedfollowups]] = await db.query(
//               `SELECT COUNT(id) AS count FROM treatment_visits WHERE status=1 AND treatment_id=?`,
//               [t.id]
//             );

//             if (!completedfollowups) {
//               remaining_follow_ups = follow_up_count;
//             } else {
//               remaining_follow_ups = follow_up_count - completedfollowups.count;
//               [completedDates] = await db.query(
//                 `SELECT id,updated_at,visit_date,status from treatment_visits WHERE status IN(0,1) AND treatment_id=?`,
//                 [t.id]
//               );
//             }
//           }
//           return {
//             ...t,

//             id: t.id,
//             user_id: t.user_id,
//             examination_id: t.examination_id,
//             doctor_id: t.doctor_id,
//             branch_id: t.branch_id,
//             treatment_id: t.treatment_id,
//             treatment_name: t.treatment_name,
//             amount: t.amount,
//             discount: t.discount,
//             discount_type: t.discount_type,
//             delete_status: t.delete_status,
//             status: t.status,
//             follow_up_status: t.follow_up_status,
//             created_at: formatLocalDate(t.created_at),
//             updated_at: t.updated_at,
//             treatment_type: t.treatment_type,
//             follow_ups: t.follow_ups,
//             appointment_id: t.appointment_id,
//             type: t.type,
//             medical_history_id: t.medical_history_id,
//             medical_history_name: t.medical_history_name,
//             treatment_type_id: t.treatment_type_id,
//             treatment_type_name: t.treatment_type_name,

//             doctor_data: doctor || null,
//             branch_data: branch || null,
//             examination_data,
//             followups:
//               t.type == 1
//                 ? {
//                     followupcount: follow_up_count,
//                     nextdate: next_followup_date,
//                     remaining_follow_ups: remaining_follow_ups,
//                     id: id,
//                   }
//                 : null,
//             followupDates: completedDates
//               ? completedDates.map((item) => ({
//                   id: item.id,
//                   [item.status === 1 ? "completed_date" : "next_visit"]:
//                     formatLocalDate(item.visit_date),
//                   status: item.status === 1 ? "completed" : "next_visit",
//                 }))
//               : null,
//           };
//         })
//       );
//     };

//     const advised = await getTreatments(0);
//     const current = await getTreatments(1);

//     res.status(200).json({
//       success: true,
//       message: "data fetched successfully",
//       user: userRows[0],
//       advised_treatments: advised,
//       current_treatments: current,
//     });
//   } catch (error) {
//     console.error("getUserTreatments error:", error);
//    // res.status(500).json({ success: false, message: "Internal server error." });
// error.module = "treatments";
   //next(error);
//   }
// };

const getUserTreatments = async (req, res,next) => {
  const { user_id, appointment_id, branch_id: bodyBranchId } = req.body;
  const authUser = req.user;
  const branch_id = bodyBranchId || authUser.branch_id;

  try {
    const [userRows] = await db.query(
      `SELECT * FROM users WHERE id = ? AND role_id = 7`,
      [user_id]
    );
    if (userRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    const getExaminationData = async (examination_id) => {
      if (!examination_id) return null;
      let rowsquery = `
        SELECT ue.*, mho.name AS medical_history_name, dt.diagnosis_name
        FROM user_examinations ue
        LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
        LEFT JOIN clinic_diagnosis_type dt ON ue.diagnosis_id = dt.id
        WHERE ue.id = ? AND ue.delete_status = 0 
      `;
      let rowsparams = [examination_id];
      const [rows] = await db.query(rowsquery, rowsparams);
      let complaintData = [];
      if (rows.length === 0) return null;
      try {
        const complaintIds = JSON.parse(rows[0].complaint_id || "[]");
        if (Array.isArray(complaintIds) && complaintIds.length > 0) {
          const placeholders = complaintIds.map(() => "?").join(", ");
          const [complaints] = await db.query(
            `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
            complaintIds
          );
          complaintData = complaints;
        }
      } catch (err) {
        console.error("Invalid complaint_id format:", rows[0]?.complaint_id);
      }
      const exam = rows[0];
      // mappings (tooth_id + diagnosis_id)
      const [mappingRows] = await db.query(
        `SELECT tooth_id, diagnosis_id, id 
           FROM examination_diagnosis 
           WHERE examination_id = ?`,
        [examination_id]
      );

      const mappings = [];
      for (const row of mappingRows) {
        let diagIds = [];
        try {
          if (row.diagnosis_id) {
            if (row.diagnosis_id) {
              diagIds = row.diagnosis_id; // JSON array
            }
          }
        } catch {
          diagIds = [];
        }
        let toothIds = [];
        try {
          if (row.tooth_id) {
            toothIds = row.tooth_id;
          }
        } catch {}
        // fetch diagnosis names
        let diagnosisData = [];
        if (diagIds.length > 0) {
          const placeholders = diagIds.map(() => "?").join(", ");
          let diagRows = [];
          if (exam.branch_id) {
            const [clinicRows] = await db.query(
              `SELECT id, main_catalog_id, diagnosis_name 
               FROM clinic_diagnosis_type 
               WHERE clinic_id = ? AND (id IN (${placeholders}) OR main_catalog_id IN (${placeholders}))`,
              [exam.branch_id, ...diagIds, ...diagIds]
            );
            diagRows = clinicRows;
          }
          if (diagRows.length === 0) {
            const [anyClinicRows] = await db.query(
              `SELECT id, main_catalog_id, diagnosis_name 
               FROM clinic_diagnosis_type 
               WHERE id IN (${placeholders}) OR main_catalog_id IN (${placeholders})`,
              [...diagIds, ...diagIds]
            );
            diagRows = anyClinicRows;
          }
          if (diagRows.length === 0) {
            const [masterRows] = await db.query(
              `SELECT id, diagnosis_name FROM diagnosis_type WHERE id IN (${placeholders})`,
              diagIds
            );
            diagRows = masterRows;
          }
          diagnosisData = diagIds.map((dId) => {
            const matched = diagRows.find(
              (r) => Number(r.id) === Number(dId) || Number(r.main_catalog_id) === Number(dId)
            );
            return {
              id: dId,
              diagnosis_name: matched ? matched.diagnosis_name : `Diagnosis #${dId}`,
            };
          });
        }
        
        mappings.push({
          tooth_id: toothIds,
          diagnosis_id: diagIds,
          diagnosis_data: diagnosisData,
        });
       // console.log(exam)
        exam.diagnosis=mappings;
      }

      

      const [[doctor]] = await db.query(
        `
        SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
        FROM users u LEFT JOIN doctors d ON u.id = d.user_id
        WHERE u.id = ?
      `,
        [exam.doctor_id]
      );

      const [[branch]] = await db.query(
        `
        SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
               email AS clinic_email, mobile_number AS clinic_phone_number, person_name
        FROM clinics WHERE id = ?
      `,
        [exam.branch_id]
      );

      return {
        ...exam,
        complaint_data: complaintData || null,
        doctor_data: doctor || null,
        branch_data: branch || null,
      };
    };
let getdetails=[];
let followupcount=[{ count: 0 }];
    const getTreatments = async (type) => {
      let query = `
          SELECT ut.*, a.appointment_id AS apt_id,
                ue.medical_history_id, 
                mho.name AS medical_history_name,
                tt.id AS treatment_type_id, 
                COALESCE(ut.treatment_name, tt.treatment_name, mt.treatment_name, 'Unknown') AS treatment_type_name,
                (
                  SELECT COALESCE(MAX(CASE WHEN b.paid_amount > 0 OR bi.paid_amount > 0 THEN 1 ELSE 0 END), 0)
                    FROM bill_items bi
                    JOIN bills b ON bi.bill_id = b.id
                   WHERE bi.item_id = ut.id AND bi.item_type = 'treatment'
                ) AS has_payment
          FROM user_treatments ut
          LEFT JOIN user_examinations ue ON ut.examination_id = ue.id
          LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
          LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
          LEFT JOIN treatment_types mt ON ut.treatment_type = mt.id
          LEFT JOIN appointments a ON ut.appointment_id= a.id
          WHERE ut.user_id = ? 
            AND ut.type = ? 
            AND ut.delete_status = 0
        `;

      const params = [user_id, type];
      if (appointment_id) {
        let resolvedAptId = appointment_id;
        const [[aptRow]] = await db.query(
          `SELECT id, follow_up_status FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
          [appointment_id, appointment_id]
        );
        if (aptRow?.id) {
          resolvedAptId = aptRow.id;
        }

        if (aptRow && aptRow.follow_up_status === 2) {
          let inprogressQuery = `SELECT id FROM user_treatments WHERE delete_status=0 AND user_id=? AND type=?`;
          let inprogressParams = [user_id, type];
          if (branch_id) {
            inprogressQuery += ` AND branch_id=?`;
            inprogressParams.push(branch_id);
          }
          const [inprogresstreatments] = await db.query(inprogressQuery, inprogressParams);
          if (inprogresstreatments.length > 0) {
            const trIds = inprogresstreatments.map((t) => t.id);
            const placeholders = trIds.map(() => "?").join(", ");
            query += ` AND (ut.id IN (${placeholders}) OR ut.appointment_id = ? OR ut.appointment_id = ? OR ut.appointment_id IS NULL)`;
            params.push(...trIds, resolvedAptId, appointment_id);
          } else {
            query += ` AND (ut.appointment_id = ? OR ut.appointment_id = ? OR ut.appointment_id IS NULL)`;
            params.push(resolvedAptId, appointment_id);
          }
        } else {
          query += ` AND (ut.appointment_id = ? OR ut.appointment_id = ? OR ut.appointment_id IS NULL)`;
          params.push(resolvedAptId, appointment_id);
        }
      }
      // if (appointment_id) {
      //   //  query += ` AND ut.appointment_id = ?`;
      //   //  params.push(appointment_id);
      //   const [[getapt]] = await db.query(
      //     `SELECT id,follow_up_status FROM appointments WHERE id=?`,
      //     [appointment_id]
      //   );
      //   if (getapt && getapt.follow_up_status === 2) {
      //     // const [getfollowups] = await db.query(`SELECT ut.appointment_id treatment_visits tv
      //     //                                   LEFT JOIN user_treatments ut ON ut.id=tv.treatment_id
      //     //                                    WHERE tv.appointment_id=?`,[appointment_id]);
      //     query += `
      //     AND (
      //     ut.appointment_id = ? 
      //     OR ut.id IN (
      //         SELECT treatment_id 
      //         FROM treatment_visits tv
      //         WHERE tv.appointment_id = ?
      //     ))`;
      //     params.push(appointment_id, appointment_id);
      //   } else {
      //     query += ` AND ut.appointment_id = ?`;
      //     params.push(appointment_id);
      //   }
      // }

      // if (branch_id) {
      //   query += ` AND ut.branch_id = ? `;
      //   params.push(branch_id);
      // }

      query += ` ORDER BY ut.id DESC`;
      const [treatments] = await db.query(query, params);
      //console.log(query, params);
     // console.log(treatments);
      return await Promise.all(
        treatments.map(async (t) => {
          const [[doctor]] = await db.query(
            `
          SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
          FROM users u LEFT JOIN doctors d ON u.id = d.user_id
          WHERE d.id = ?
        `,
            [t.doctor_id]
          );

          const [[branch]] = await db.query(
            `
          SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
                 email AS clinic_email, mobile_number AS clinic_phone_number, person_name
          FROM clinics WHERE id = ?
        `,
            [t.branch_id]
          );
          let diagnosisData = [];
          let parsedDiagIds = [];
          if (t.diagnosis_id) {
            try {
              parsedDiagIds = typeof t.diagnosis_id === 'string' ? JSON.parse(t.diagnosis_id) : t.diagnosis_id;
              if (!Array.isArray(parsedDiagIds)) parsedDiagIds = [parsedDiagIds];
            } catch {
              parsedDiagIds = [];
            }
          }
          if (parsedDiagIds.length > 0) {
            const placeholders = parsedDiagIds.map(() => "?").join(", ");
            let diagRows = [];
            if (t.branch_id) {
              const [clinicRows] = await db.query(
                `SELECT id, main_catalog_id, diagnosis_name
                 FROM clinic_diagnosis_type
                 WHERE clinic_id = ? AND (id IN (${placeholders}) OR main_catalog_id IN (${placeholders}))`,
                [t.branch_id, ...parsedDiagIds, ...parsedDiagIds]
              );
              diagRows = clinicRows;
            }
            if (diagRows.length === 0) {
              const [anyClinicRows] = await db.query(
                `SELECT id, main_catalog_id, diagnosis_name
                 FROM clinic_diagnosis_type
                 WHERE id IN (${placeholders}) OR main_catalog_id IN (${placeholders})`,
                [...parsedDiagIds, ...parsedDiagIds]
              );
              diagRows = anyClinicRows;
            }
            if (diagRows.length === 0) {
              const [masterRows] = await db.query(
                `SELECT id, diagnosis_name FROM diagnosis_type WHERE id IN (${placeholders})`,
                parsedDiagIds
              );
              diagRows = masterRows;
            }
            diagnosisData = parsedDiagIds.map((dId) => {
              const matched = diagRows.find(
                (r) => Number(r.id) === Number(dId) || Number(r.main_catalog_id) === Number(dId)
              );
              return {
                id: dId,
                diagnosis_name: matched ? matched.diagnosis_name : `Diagnosis #${dId}`,
              };
            });
          }
          const examination_data = await getExaminationData(t.examination_id);
          // let follow_up_count = null;
          // let next_followup_date = null;
          // let remaining_follow_ups = null;
          // let visitdates = [];
          // let completedDates;
          // let id = null;
          // if (t.follow_ups !== null && type != 0) {
          //   follow_up_count = t.follow_ups;
          //   const [[followups]] = await db.query(
          //     `SELECT * FROM treatment_visits WHERE status=0 AND treatment_id=?`,
          //     [t.id]
          //   );
          //   if (!followups) {
          //     next_followup_date = null;
          //   } else {
          //     next_followup_date = formatLocalDate(followups.visit_date);
          //     id = followups.id;
          //   }
          //   const [[completedfollowups]] = await db.query(
          //     `SELECT COUNT(id) AS count FROM treatment_visits WHERE status=1 AND treatment_id=?`,
          //     [t.id]
          //   );

          //   if (!completedfollowups) {
          //     remaining_follow_ups = follow_up_count;
          //   } else {
          //     remaining_follow_ups = follow_up_count - completedfollowups.count;
          //     [completedDates] = await db.query(
          //       `SELECT id,appointment_time_slot,updated_at,visit_date,status from treatment_visits WHERE status IN(0,1) AND treatment_id=?`,
          //       [t.id]
          //     );
          //   }
          // }
          return {
            ...t,

            id: t.id,
            user_id: t.user_id,
            examination_id: t.examination_id,
            doctor_id: t.doctor_id,
            branch_id: t.branch_id,
            treatment_id: t.treatment_id,
            treatment_name: t.treatment_name,
            amount: t.amount,
            discount: t.discount,
            discount_type: t.discount_type,
            delete_status: t.delete_status,
            status: t.status,
            follow_up_status: t.follow_up_status,
            created_at: formatLocalDate(t.created_at),
            updated_at: t.updated_at,
            treatment_type: t.treatment_type,
            follow_ups: t.follow_ups,
            appointment_id: t.appointment_id,
            type: t.type,
            medical_history_id: t.medical_history_id,
            medical_history_name: t.medical_history_name,
            treatment_type_id: t.treatment_type_id,
            treatment_type_name: t.treatment_type_name,
            diagnosis_data:diagnosisData,
            doctor_data: doctor || null,
            branch_data: branch || null,
            examination_data,
            has_payment: Boolean(t.has_payment),
            // followups:
            //   t.type == 1
            //     ? {
            //         followupcount: follow_up_count,
            //         nextdate: next_followup_date,
            //         remaining_follow_ups: remaining_follow_ups,
            //         id: id,
            //       }
            //     : null,
            // followupDates: completedDates
            //   ? completedDates.map((item) => ({
            //       id: item.id,
            //       [item.status === 1 ? "completed_date" : "next_visit"]:
            //         formatLocalDate(item.visit_date),
            //       status: item.status === 1 ? "completed" : "next_visit",
            //       time_slot:item.appointment_time_slot,
            //     }))
            //   : null,
          };
        })
      );
    };

    const advised = await getTreatments(0);
    const current = await getTreatments(1);
    followups =[];
    if (appointment_id) {
      const [[isafollowup]] = await db.query(
        `SELECT id, follow_up_status FROM appointments WHERE id = ? OR appointment_id = ? LIMIT 1`,
        [appointment_id, appointment_id]
      );
      const targetAptId = isafollowup?.id || appointment_id;

      if (isafollowup && (isafollowup.follow_up_status === 2 || isafollowup.follow_up_status === 1)) {
        if(isafollowup.follow_up_status===1){
          console.log(appointment_id)
          const [detailsRows] = await db.query(`SELECT a.follow_up_count,a.remaining_followup_count ,f.appointment_status,
            IFNULL(ar.rescheduled_date,f.follow_up_appointment_date) AS follow_up_appointment_date,
            IFNULL(ar.rescheduled_time_slot,f.slot) AS slot
            FROM  followup f
            LEFT JOIN appointments a ON f.main_appointment_id = a.id
            LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id
            WHERE f.appointment_status IN (0,4) AND (f.main_appointment_id=? OR f.appointment_id=?)  `,[appointment_id,appointment_id]);
            getdetails = detailsRows;
           [followupcount] = await db.query(`SELECT COUNT(f.id) AS count
            FROM  followup f
            JOIN appointments a ON f.appointment_id = a.id
            WHERE (f.main_appointment_id=? OR f.appointment_id=?) AND f.appointment_status IN (0,4) AND a.status IN (0,2)`,[appointment_id,appointment_id]);                         
        }
        if(isafollowup.follow_up_status===2){
         const [detailsRows] = await db.query(`SELECT a.follow_up_count,a.remaining_followup_count ,
          IFNULL(ar.rescheduled_date,f.follow_up_appointment_date) AS follow_up_appointment_date,
          IFNULL(ar.rescheduled_time_slot,f.slot) AS slot
          ,f.appointment_status
            FROM  followup f
            LEFT JOIN appointments a ON f.main_appointment_id = a.id
            LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id
            WHERE f.main_appointment_id=(SELECT main_appointment_id 
                                         FROM followup 
                                         WHERE 
                                         appointment_id=?
                                        )  AND f.id>(SELECT id 
                                         FROM followup 
                                         WHERE 
                                         appointment_id=? LIMIT 1) AND  f.appointment_status IN (0,4)`,[appointment_id,appointment_id]);
            // console.log(getdetails)
            getdetails = detailsRows;
            [followupcount] = await db.query(`SELECT COUNT(a.id) AS count
            FROM  followup f
            JOIN appointments a ON f.appointment_id = a.id
            WHERE f.main_appointment_id=(SELECT main_appointment_id 
                                         FROM followup 
                                         WHERE 
                                         appointment_id=?
                                        )  AND f.id>(SELECT id 
                                         FROM followup 
                                         WHERE 
                                         appointment_id=? LIMIT 1) AND f.appointment_status IN (0,4) AND a.status IN (0,2)`,[appointment_id,appointment_id]);  
        }
      }
    }
if (appointment_id && Array.isArray(getdetails) && getdetails.length > 0) {
  const totalCount = followupcount?.[0]?.count ?? 0;
  getdetails[0].remaining_followup_count = totalCount;
}
    res.status(200).json({
      success: true,
      message: "data fetched successfully",
      user: userRows[0],
      follow_ups:appointment_id?getdetails:null,
      advised_treatments: advised,
      current_treatments: current,
    });
  } catch (error) {
    console.error("getUserTreatments error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};

const updateTreatmentStatus = async (req, res, next) => {
  const { status, treatment_id } = req.body;
  if (!status || !treatment_id) {
    return res.status(400).json({ success: false, message: "missing required fields" });
  }

  const conn = await db.getConnection();
  try {
    const [treatmentRows] = await conn.query(
      `SELECT id, status, bill_generated_status 
         FROM user_treatments 
        WHERE id = ? AND delete_status = 0`,
      [treatment_id]
    );
    if (treatmentRows.length === 0) {
      conn.release();
      return res.status(400).json({ success: false, message: "Treatment not found" });
    }

    const currentTreatment = treatmentRows[0];
    const targetStatus = status.toLowerCase();

    // Check if treatment is attached to any bill
    const [billedItems] = await conn.query(
      `SELECT bi.id AS bill_item_id, bi.bill_id, bi.amount AS item_amount, bi.paid_amount AS item_paid_amount,
              b.status AS bill_status, b.paid_amount AS bill_paid_amount, b.total_amount, b.amount AS bill_amount,
              b.discount, b.discount_type, b.commission_percent, b.clinic_id
         FROM bill_items bi
         JOIN bills b ON bi.bill_id = b.id
        WHERE bi.item_id = ? AND bi.item_type = 'treatment'`,
      [treatment_id]
    );

    // If marking as discontinued, check if treatment is attached to any bill
    if (targetStatus === 'discontinued') {
      if (billedItems.length > 0) {
        // Option C: Check if any payment was made towards this bill or this line item
        const hasPayment = billedItems.some(
          item => Number(item.bill_paid_amount || 0) > 0 || Number(item.item_paid_amount || 0) > 0
        );

        if (hasPayment) {
          conn.release();
          return res.status(400).json({
            success: false,
            message: "This treatment is part of an already paid or partially paid bill. Please contact reception to process a refund or credit adjustment before discontinuing."
          });
        }

        // Bill is completely unpaid (paid_amount == 0): keep the bill and line items, but deduct amount & show discontinued
        await conn.beginTransaction();

        for (const item of billedItems) {
          const targetBillId = item.bill_id;

          // Check all treatment items on this bill and their active statuses
          const [allBillItems] = await conn.query(
            `SELECT bi.id, bi.item_id, bi.amount, ut.status AS ut_status 
               FROM bill_items bi
               LEFT JOIN user_treatments ut ON bi.item_type = 'treatment' AND bi.item_id = ut.id
              WHERE bi.bill_id = ?`,
            [targetBillId]
          );

          // Sum amounts of items that are NOT discontinued (excluding the one being discontinued now)
          const activeItems = allBillItems.filter(
            bi => Number(bi.item_id) !== Number(treatment_id) && bi.ut_status !== 'discontinued'
          );

          const computedTotalAmount = activeItems.reduce((sum, bi) => sum + Number(bi.amount || 0), 0);
          const discVal = Number(item.discount || 0);
          const discType = item.discount_type;
          let computedAfterDiscount = computedTotalAmount;

          if (computedTotalAmount > 0) {
            if (discType === "amount") {
              computedAfterDiscount = Math.max(0, computedTotalAmount - discVal);
            } else if (discType === "percentage") {
              computedAfterDiscount = Math.max(0, computedTotalAmount - ((computedTotalAmount / 100) * discVal));
            }
          } else {
            computedAfterDiscount = 0;
          }

          const commissionPercent = Number(item.commission_percent || 0);
          const superAdminShare = (computedAfterDiscount * commissionPercent) / 100;
          const clinicShare = computedAfterDiscount - superAdminShare;

          // Note: bills.status in DB is ENUM('unpaid','partially_paid','paid').
          // Keeping 'unpaid' with total_amount=0 prevents MySQL ENUM data truncation errors,
          // while billsController dynamically displays it as 'discontinued'.
          const newBillStatus = 'unpaid';
          await conn.query(
            `UPDATE bills 
                SET total_amount = ?,
                    amount = ?,
                    super_admin_share = ?,
                    clinic_share = ?,
                    status = ?
              WHERE id = ?`,
            [computedTotalAmount, computedAfterDiscount, superAdminShare, clinicShare, newBillStatus, targetBillId]
          );
        }

        // Update treatment status to discontinued in user_treatments.
        // Keep bill_generated_status = 1 so it remains mapped to this existing bill.
        await conn.query(
          `UPDATE user_treatments 
              SET status = 'discontinued', bill_generated_status = 1 
            WHERE id = ?`,
          [treatment_id]
        );

        await conn.commit();
        conn.release();
        return res.status(200).json({
          success: true,
          message: "Treatment discontinued and bill updated successfully."
        });
      }
    } else if (currentTreatment.status === 'discontinued' && billedItems.length > 0) {
      // Treatment was previously discontinued and had an existing bill: restore its amount on that bill!
      await conn.beginTransaction();

      for (const item of billedItems) {
        const targetBillId = item.bill_id;

        const [allBillItems] = await conn.query(
          `SELECT bi.id, bi.item_id, bi.amount, ut.status AS ut_status 
             FROM bill_items bi
             LEFT JOIN user_treatments ut ON bi.item_type = 'treatment' AND bi.item_id = ut.id
            WHERE bi.bill_id = ?`,
          [targetBillId]
        );

        // Include this treatment (now being reactivated) and all other non-discontinued items
        const activeItems = allBillItems.filter(
          bi => Number(bi.item_id) === Number(treatment_id) || bi.ut_status !== 'discontinued'
        );

        const computedTotalAmount = activeItems.reduce((sum, bi) => sum + Number(bi.amount || 0), 0);
        const discVal = Number(item.discount || 0);
        const discType = item.discount_type;
        let computedAfterDiscount = computedTotalAmount;

        if (computedTotalAmount > 0) {
          if (discType === "amount") {
            computedAfterDiscount = Math.max(0, computedTotalAmount - discVal);
          } else if (discType === "percentage") {
            computedAfterDiscount = Math.max(0, computedTotalAmount - ((computedTotalAmount / 100) * discVal));
          }
        } else {
          computedAfterDiscount = 0;
        }

        const commissionPercent = Number(item.commission_percent || 0);
        const superAdminShare = (computedAfterDiscount * commissionPercent) / 100;
        const clinicShare = computedAfterDiscount - superAdminShare;

        // Check payments already recorded on this bill to maintain correct status
        const currentPaid = Number(item.bill_paid_amount || 0);
        let newBillStatus = 'unpaid';
        if (currentPaid >= computedAfterDiscount && computedAfterDiscount > 0) {
          newBillStatus = 'paid';
        } else if (currentPaid > 0) {
          newBillStatus = 'partially_paid';
        }

        await conn.query(
          `UPDATE bills 
              SET total_amount = ?,
                  amount = ?,
                  super_admin_share = ?,
                  clinic_share = ?,
                  status = ?
            WHERE id = ?`,
          [computedTotalAmount, computedAfterDiscount, superAdminShare, clinicShare, newBillStatus, targetBillId]
        );
      }

      // Keep bill_generated_status = 1 because it reuses the existing bill
      await conn.query(
        `UPDATE user_treatments 
            SET status = ?, bill_generated_status = 1 
          WHERE id = ?`,
        [targetStatus, treatment_id]
      );

      await conn.commit();
      conn.release();
      return res.status(200).json({
        success: true,
        message: "Treatment continued and existing bill restored successfully."
      });
    }

    // Standard status update for treatments that were never billed
    await conn.query(
      `UPDATE user_treatments SET status = ? WHERE id = ?`,
      [targetStatus, treatment_id]
    );

    conn.release();
    return res.status(200).json({ success: true, message: "Status successfully Updated" });
  } catch (error) {
    if (conn) {
      try { await conn.rollback(); } catch (rbErr) {}
      conn.release();
    }
    console.error("Error updating Status:", error);
    error.module = "treatments";
    next(error);
  }
};
const addfollowupvisits2 = async (req, res,next) => {

  //appointmentStatus = 0  pending_booking
 //                   = 1 completed
   //                 =3  no_show       
   //                 =4 booked           
  const { appointment_id,user_id, treatment_id, doctor_id, follow_ups, date, id,time_slot } = req.body;

  if (!treatment_id ) {
    return res
      .status(400)
      .json({ success: false, message: "treatment_id is required." });
  }
  if (follow_ups == 0) {
    return res.status(400).json({
      success: false,
      message: "follow ups must be greater than zero",
    });
  }
  try {

    const [treatmentRows] = await db.query(
      `SELECT id, follow_ups FROM user_treatments WHERE id = ?`,
      [treatment_id]
    );

    if (treatmentRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Treatment not found." });
    }

    const currentFollowUps = treatmentRows[0].follow_ups;

    
    const [visitRows] = await db.query(
      `SELECT COUNT(*) AS visit_count FROM treatment_visits WHERE treatment_id = ?`,
      [treatment_id]
    );
    const visitCount = visitRows[0].visit_count;
    if (id && follow_ups <= visitCount) {
      return res.status(404).json({
        success: false,
        message: "cannot update followups as followups less than visited count",
      });
    }
    if (id) {
      await db.query(`UPDATE user_treatments SET follow_ups = ? WHERE id = ?`, [
        follow_ups,
        treatment_id,
      ]);
      await db.query(
        `UPDATE treatment_visits SET treatment_id = ?,doctor_id = ?, visit_date = ?, created_at = NOW(), updated_at = NOW() WHERE id=?`,
        [treatment_id, doctor_id, date, id]
      );
      return res.status(200).json({
        success: true,
        message: "Follow-up visit updated successfully.",
      });
    } 
    else {
      let connection;
      try{
       connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection addtreatmentmedications");
    await connection.beginTransaction();
      const [[visitRowss]] = await connection.query(
        `SELECT COUNT(*) AS visit_count FROM treatment_visits WHERE treatment_id = ? AND status=0`,
        [treatment_id]
      );
      // console.log(visitRowss);
      if (visitRowss.visit_count > 0) {
        return res.status(400).json({
          success: false,
          message: "Existing actives folowups,cannot add new follow ups",
        });
      }
      await db.query(`UPDATE user_treatments SET follow_ups = ? WHERE id = ?`, [
        follow_ups,
        treatment_id,
      ]);

      const  [newvisit] =  await connection.query(
        `INSERT INTO treatment_visits (treatment_id, user_id, doctor_id, visit_date, created_at, updated_at)
       VALUES (?, ?, ?, ?, NOW(), NOW())`,
        [treatment_id, user_id, doctor_id, date]
      );
      const result = await bookAppointment({
  appointment_id: appointment_id, 
  appointment_date: date, 
  appointment_time_slot:time_slot,
  follow_up_id:newvisit.insertId,
  connection:connection
});
console.log(result);
      return res.status(200).json({
        success: true,
        message: "Follow-up visit added successfully.",
      });
    }catch (error) {
    console.error("Error in addfollowupvisits:", error);
     if (connection) await connection.rollback();
    return res
      .status(500)
      .json({ success: false, message: "Internal server error." });
  }finally{
    if(connection){
       await connection.release();
    }
  }
  }

 } catch (error) {
    console.error("Error in addfollowupvisits:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};
const addfollowupvisits1 = async (req, res,next) => {
  const {
    user_id,
    treatment_id,
    doctor_id,
    follow_ups,
    date,
    id,
    appointment_id,
  } = req.body;

  if (!treatment_id) {
    return res
      .status(400)
      .json({ success: false, message: "treatment_id is required." });
  }
  if (follow_ups == 0) {
    return res.status(400).json({
      success: false,
      message: "follow ups must be greater than zero",
    });
  }
  try {
    
    const [treatmentRows] = await db.query(
      `SELECT id, follow_ups FROM user_treatments WHERE id = ?`,
      [treatment_id]
    );

    if (treatmentRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "Treatment not found." });
    }

    const currentFollowUps = treatmentRows[0].follow_ups;


    const [visitRows] = await db.query(
      `SELECT COUNT(*) AS visit_count FROM treatment_visits WHERE treatment_id = ?`,
      [treatment_id]
    );
    const visitCount = visitRows[0].visit_count;
    if (id && follow_ups <= visitCount) {
      return res.status(404).json({
        success: false,
        message: "cannot update followups as followups less than visited count",
      });
    }
    if (id) {
      await db.query(`UPDATE user_treatments SET follow_ups = ? WHERE id = ?`, [
        follow_ups,
        treatment_id,
      ]);
      await db.query(
        `UPDATE treatment_visits SET treatment_id = ?,doctor_id = ?, visit_date = ?, created_at = NOW(), updated_at = NOW() WHERE id=?`,
        [treatment_id, doctor_id, date, id]
      );
      return res.status(200).json({
        success: true,
        message: "Follow-up visit updated successfully.",
      });
    } else {
      const [[visitRowss]] = await db.query(
        `SELECT COUNT(*) AS visit_count FROM treatment_visits WHERE treatment_id = ? AND status=0`,
        [treatment_id]
      );
      // console.log(visitRowss);
      if (visitRowss.visit_count > 0) {
        return res.status(400).json({
          success: true,
          message: "Existing actives folowups,cannot add new follow ups",
        });
      }
      await db.query(`UPDATE user_treatments SET follow_ups = ? WHERE id = ?`, [
        follow_ups,
        treatment_id,
      ]);

      await db.query(
        `INSERT INTO treatment_visits (treatment_id, user_id, doctor_id, visit_date,main_appointment_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, NOW(), NOW())`,
        [treatment_id, user_id, doctor_id, date]
      );

      return res.status(200).json({
        success: true,
        message: "Follow-up visit added successfully.",
      });
    }
  } catch (error) {
    console.error("Error in addfollowupvisits:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};
const addfollowupvisits = async (req, res,next) => {

  //appointmentStatus = 0  pending_booking
 //                   = 1 completed
   //                 =3  no_show       
   //                 =4 booked           
  const { appointment_id,user_id, doctor_id, date, id,time_slot } = req.body;

  if (!appointment_id || !doctor_id  || !date || !time_slot) {
    return res
      .status(400)
      .json({ success: false, message: "appointment_id,doctor_id, follow_ups, date,time_slot is required." });
  }
  
 let connection;
      try{
       connection = await db.getConnection();
    if (!connection)
      throw new Error("Failed to get DB connection addtreatmentmedications");
    await connection.beginTransaction();
    const [getappointments] = await connection.query(
        `SELECT 
        a.id,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id,a.doctor_id) AS doctor_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(0,1,2,4) AND ar.status IN(0,1) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      JOIN clinics c ON a.branch_id=c.id
      WHERE IFNULL(ar.rescheduled_date, a.appointment_date) = ?
             AND a.user_id=(SELECT user_id FROM appointments WHERE id=?) AND a.branch_id=? AND a.status IN(0,1,2,4)`,
        [date,appointment_id,req.user.branch_id]
      );
      console.log(getappointments);
      if(getappointments.length >=1){
        if (connection) await connection.rollback();
        return res.status(200).json({success:false,message:`Cannot book new appointment.Active appointment found for the user on ${date}`})
      }
        const [[getapt]] = await connection.query(`SELECT follow_up_status
                                 FROM appointments where id=?`,[appointment_id]);
         if(getapt.follow_up_status===2){
             const [[getmainaptid]] =await connection.query(`SELECT main_appointment_id 
              FROM followup WHERE appointment_id=? `,[appointment_id]);
            //  const [[getmainapt]] = await connection.query(`SELECT follow_up_status,remaining_followup_count,follow_up_count
            //                      FROM appointments where id=?`,[getmainaptid.main_appointment_id]);
                                //  if(getmainapt.remaining_followup_count ===0){
                                //   return res.status(200).json({success:false,message:"cannot add new followup,total available followups completed"});
                                //  }
                                //   await connection.query(`UPDATE appointments 
                                //               SET remaining_followup_count = ?,
                                //               follow_up_count=?
                                //               WHERE id = ?;`,
                                //   [follow_ups,
                                //     getmainapt.follow_up_count-getmainapt.remaining_followup_count+follow_ups,
                                //     getmainaptid.main_appointment_id]
                                // );
                                 
              const [newvisit]=await connection.query(`INSERT INTO followup 
                     (main_appointment_id,doctor_id,follow_up_appointment_date,slot)
                     VALUES(?,?,?,?)
                     `,[getmainaptid?getmainaptid.main_appointment_id:appointment_id,doctor_id,date,time_slot]);
                     
       const result = await bookAppointment({
            appointment_id: appointment_id, 
            appointment_date: date, 
            appointment_time_slot:time_slot,
            follow_up_id:newvisit.insertId,
            follow_up_status:2,
            connection:connection
          });
               // await db.query(`UPDATE followup SET appointment_id=?,appointment_status=4 WHERE id=?`,[newvisit.insertId]);
                              
         } else{
              
                 await connection.query(`UPDATE appointments 
                  SET follow_up_status=?
                  WHERE id=?`,[1,appointment_id]);
                  const [newvisit]=await connection.query(`INSERT INTO followup 
                     (main_appointment_id,doctor_id,follow_up_appointment_date,slot)
                     VALUES(?,?,?,?)
                     `,[appointment_id,doctor_id,date,time_slot]);
       const result = await bookAppointment({
            appointment_id: appointment_id, 
            appointment_date: date, 
            appointment_time_slot:time_slot,
            follow_up_id:newvisit.insertId,
            follow_up_status:2,
            connection:connection
          });
               // await db.query(`UPDATE followup SET appointment_id=?,appointment_status=4 WHERE id=?`,[newvisit.insertId]);
              
         }   
         await connection.commit();
         return res.status(200).json({success:true,message:"follow_up appointment booked successfully"});
    }catch (error) {
    console.error("Error in addfollowupvisits:", error);
     if (connection) await connection.rollback();
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }finally{
    if(connection){
       await connection.release();
    }
  }
};

// const upload = configureUpload([
//   { name: "file", folder: "reports", maxFileSizeMB: 10 },
// ]);
// Visibility  0:Visiible to all hospitals
//             1:Visible only to this Hospital
const adduserreports1 = async (req, res,next) => {
  upload(req, res, async function (err) {
    if (err) {
      if (err instanceof multer.MulterError) {
        return res
          .status(400)
          .json({ message: "Multer error: " + err.message });
      } else {
        return res
          .status(400)
          .json({ message: "File upload error: " + err.message });
      }
    }

    try {
      const authUser = req.user;
      let user_id = "";
      const {
        file_type,
        id,
        doctor_id,
        title = null,
        appointment_id,
      } = req.body;
      authUser.role_id === 7
        ? (user_id = authUser.id)
        : (user_id = req.body.user_id);
      const uploadedFiles = req.files?.file;
      if (!uploadedFiles || uploadedFiles.length === 0) {
        return res.status(400).json({ message: "File is required." });
      }
      const fileSizeInBytes = uploadedFiles[0].size;
      const fileSizeInMB = (fileSizeInBytes / (1024 * 1024)).toFixed(2);
      if (!user_id) {
        return res.status(400).json({ message: "user_id is required." });
      }
      const file_path = `/uploads/reports/${uploadedFiles[0].filename}`;
      
      const passedBranchId = req.body.branch_id || authUser.branch_id;
      let branch_id = null;
      let clinic_id = null;

      if (passedBranchId) {
        const [clinicRows] = await db.query(
          `SELECT id, clinic_id, branch_id FROM clinics WHERE id = ?`,
          [passedBranchId]
        );

        if (clinicRows.length > 0) {
          // If it matches an entry in clinics.id, use it as both
          clinic_id = clinicRows[0].id;
          branch_id = clinicRows[0].id;
        } else {
          const [clinicRel] = await db.query(
            `SELECT clinic_id, branch_id FROM clinics WHERE branch_id = ?`,
            [passedBranchId]
          );

          if (clinicRel.length > 0) {
            clinic_id = clinicRel[0].id;
            branch_id = clinicRel[0].id;
          } else {
            return res
              .status(400)
              .json({ message: "Invalid branch or clinic ID." });
          }
        }
      }

      if (!user_id || !file_type) {
        return res.status(400).json({
          success: false,
          message: "user_id and file_type are required.",
        });
      }
      if (id) {
        const [check] = await db.query(
          `SELECT * FROM user_reports WHERE id = ?`,
          [id]
        );
        if (!check.length) {
          return res
            .status(404)
            .json({ message: "Report not found for update." });
        }

        let updatefields = [];
        let updateparams = [];

        if (title) {
          updatefields.push("title = ?");
          updateparams.push(title);
        }
        if (branch_id) {
          updatefields.push("branch_id = ?");
          updateparams.push(branch_id);
        }
        if (doctor_id) {
          updatefields.push("doctor_id = ?");
          updateparams.push(doctor_id);
        }
        if (appointment_id) {
          updatefields.push("appointment_id = ?");
          updateparams.push(appointment_id);
        }
        if (file_path) {
          updatefields.push("file_path = ?");
          updateparams.push(file_path);
        }
        if (file_type) {
          updatefields.push("file_type = ?");
          updateparams.push(file_type);
        }
        if (fileSizeInMB) {
          updatefields.push("file_size = ?");
          updateparams.push(fileSizeInMB);
        }
        // Always update timestamp
        updatefields.push("updated_at = NOW()");

        if (updatefields.length === 0) {
          return res
            .status(200)
            .json({ success: false, message: "No fields to update" });
        }

        const updatequery = `UPDATE user_reports SET ${updatefields.join(
          ", "
        )} WHERE id = ?`;
        updateparams.push(id);

        await db.query(updatequery, updateparams);

        return res
          .status(200)
          .json({ success: true, message: "Report updated successfully." });
      } else {
        let query = `INSERT INTO user_reports (uploaded_by,uploaded_by_role_id,title,user_id,file_type,file_path,file_size,delete_status,`;
        let values = ` ) VALUES(?,?,?,?,?,?,?,0,`;
        let params = [
          authUser.id,
          authUser.role_id,
          title,
          user_id,
          file_type,
          file_path,
          fileSizeInMB,
        ];

        if (branch_id) {
          query += `branch_id,`;
          values += `?,`;
          params.push(branch_id);
        }
        if (clinic_id) {
          query += `clinic_id,`;
          values += `?,`;
          params.push(clinic_id);
        }
        if (doctor_id) {
          query += `doctor_id,`;
          values += `?,`;
          params.push(doctor_id);
        }
        if (appointment_id) {
          query += `appointment_id,`;
          values += `?,`;
          params.push(appointment_id);
        }
        query += `created_at`;
        values += `NOW())`;
        query += values;
        await db.query(query, params);
        return res
          .status(201)
          .json({ success: true, message: "Report added successfully." });
      }
    } catch (error) {
      console.error("Error in adduserreports:", error);
      // return res.status(500).json({ message: "Internal server error." });
      error.module = "reports";
      next(error);
    }
  });
};
const adduserreports = async (req, res,next) => {
  upload(req, res, async function (err) {
    if (err) {
      const message =
        err instanceof multer.MulterError
          ? "Multer error: " + err.message
          : "File upload error: " + err.message;
      return res.status(400).json({ message });
    }

    let uploadedS3Keys = []; // store keys to delete if error

    try {
      const authUser = req.user;
      let user_id = authUser.role_id === 7 ? authUser.id : req.body.user_id;
      const {
        file_type,
        id,
        doctor_id,
        title = null,
        appointment_id,
      } = req.body;

      const uploadedFiles = req.files?.file;
      if (!uploadedFiles || uploadedFiles.length === 0) {
        return res.status(400).json({ message: "File is required." });
      }

      const file = uploadedFiles[0];
      const fileSizeInMB = (file.size / (1024 * 1024)).toFixed(2);
      
      if (!user_id) {
        return res.status(400).json({ message: "user_id is required." });
      }
      if (fileSizeInMB > 25) {
        // Clear buffer from memory
        file.buffer = null;
        return res.status(400).json({
          success: false,
          message: `File too large. Max allowed size is 10MB.`,
        });
      }
      // === Upload to S3 ===
      const uploaded = await uploadToS3NoResize(
        file.buffer,
        "atidi-files/reports",
        file.originalname,
        file.mimetype
      );
      const file_path = uploaded.file_key; // store only key (not full URL)\
      uploadedS3Keys.push(file_path);

      // === Doctor & Appointment safe numeric parsing ===
      const rawDoctorId = parseInt(doctor_id, 10);
      const safeDoctorId = !isNaN(rawDoctorId) && rawDoctorId > 0 ? rawDoctorId : null;

      const rawAppointmentId = parseInt(appointment_id, 10);
      const safeAppointmentId = !isNaN(rawAppointmentId) && rawAppointmentId > 0 ? rawAppointmentId : null;

      // === Branch & clinic check ===
      const rawBranchId = req.body.branch_id || authUser.branch_id;
      let branch_id = parseInt(rawBranchId, 10);
      if (isNaN(branch_id) || branch_id <= 0) {
        branch_id = null;
      }
      let clinic_id = null;

      if (rawBranchId) {
        let getmainclinic = null;
        if (branch_id) {
          const [[byNumericId]] = await db.query(
            `SELECT id, clinic_id, branch_id FROM clinics WHERE id=?`,
            [branch_id]
          );
          getmainclinic = byNumericId;
        }
        if (!getmainclinic) {
          const [[byBranchIdStr]] = await db.query(
            `SELECT id, clinic_id, branch_id FROM clinics WHERE branch_id=? OR clinic_id=? LIMIT 1`,
            [String(rawBranchId), String(rawBranchId)]
          );
          getmainclinic = byBranchIdStr;
        }

        if (getmainclinic && getmainclinic.clinic_id) {
          branch_id = getmainclinic.id;
          const [[main_clinic_id]] = await db.query(
            `SELECT id,clinic_id FROM clinics WHERE branch_id=?`,
            [getmainclinic.clinic_id]
          );
          clinic_id = main_clinic_id ? main_clinic_id.id : getmainclinic.id;
        } else if (getmainclinic) {
          branch_id = getmainclinic.id;
          clinic_id = getmainclinic.id;
        }
      }

      if (!user_id || !file_type) {
        for (const key of uploadedS3Keys) await deleteFileFromS3(key);
        return res.status(400).json({
          success: false,
          message: "user_id and file_type are required.",
        });
      }
      let newPath;
      if (authUser.role_id === 7) {
        newPath = `atidi-files/patients/${user_id}/files/${path.basename(
          file_path
        )}`;
      } else {
        const branchFolder = branch_id || clinic_id || "general";
        newPath = `atidi-files/clinics/${branchFolder}/files/${user_id}/${path.basename(
          file_path
        )}`;
      }

      const cleanOldKey = file_path.replace(/^\/+/, "");
      const cleanNewKey = newPath.replace(/^\/+/, "");
      let file_Url = await moveFileOnS3(cleanOldKey, cleanNewKey);

      file_Url = cleanNewKey; // store new key in DB

      uploadedS3Keys.push(cleanNewKey);

      // === UPDATE REPORT ===
      if (id) {
        const [check] = await db.query(
          `SELECT * FROM user_reports WHERE id = ?`,
          [id]
        );
        if (!check.length) {
          for (const key of uploadedS3Keys) await deleteFileFromS3(key);
          return res
            .status(404)
            .json({ message: "Report not found for update." });
        }

        const updatefields = [];
        const updateparams = [];

        if (title) {
          updatefields.push("title = ?");
          updateparams.push(title);
        }
        if (branch_id) {
          updatefields.push("branch_id = ?");
          updateparams.push(branch_id);
        }
        if (safeDoctorId) {
          updatefields.push("doctor_id = ?");
          updateparams.push(safeDoctorId);
        }
        if (safeAppointmentId) {
          updatefields.push("appointment_id = ?");
          updateparams.push(safeAppointmentId);
        }
        if (file_path) {
          updatefields.push("file_path = ?");
          updateparams.push("/" + file_Url);
        }
        if (file_type) {
          updatefields.push("file_type = ?");
          updateparams.push(file_type);
        }
        if (fileSizeInMB) {
          updatefields.push("file_size = ?");
          updateparams.push(fileSizeInMB);
        }
        updatefields.push("updated_at = NOW()");

        const updatequery = `UPDATE user_reports SET ${updatefields.join(
          ", "
        )} WHERE id = ?`;
        updateparams.push(id);
        await db.query(updatequery, updateparams);

        return res
          .status(200)
          .json({ success: true, message: "Report updated successfully." });
      }

      // === INSERT REPORT ===
      let query = `INSERT INTO user_reports (uploaded_by, uploaded_by_role_id, title, user_id, file_type, file_path, file_size, delete_status,`;
      let values = ` ) VALUES(?,?,?,?,?,?,?,0,`;
      const params = [
        authUser.id,
        authUser.role_id,
        title,
        user_id,
        file_type,
        "/" + file_Url,
        fileSizeInMB,
      ];

      if (branch_id) {
        query += `branch_id,`;
        values += `?,`;
        params.push(branch_id);
      }
      if (clinic_id) {
        query += `clinic_id,`;
        values += `?,`;
        params.push(clinic_id);
      }
      if (safeDoctorId) {
        query += `doctor_id,`;
        values += `?,`;
        params.push(safeDoctorId);
      }
      if (safeAppointmentId) {
        query += `appointment_id,`;
        values += `?,`;
        params.push(safeAppointmentId);
      }
      query += `created_at`;
      values += `NOW())`;
      query += values;

      const [addreport] = await db.query(query, params);
      const report_id = addreport.insertId;
      if (clinic_id && branch_id && report_id) {
        await db.query(
          `INSERT INTO reports_access(report_id,clinic_id,branch_id) VALUES(?,?,?)`,
          [report_id, clinic_id, branch_id]
        );
      }
      if (uploadedFiles)
        deleteFileIfExists(`reports/${uploadedFiles[0].filename}`);
      return res
        .status(201)
        .json({ success: true, message: "Report added successfully." });
    } catch (error) {
      console.error("Error in adduserreports:", error);
      // rollback uploaded files
      for (const key of uploadedS3Keys) {
        // await deleteFileFromS3(key);
        await deleteFileFromS3(cleanNewKey);
      }
      // return res.status(500).json({ message: "Internal server error." });
      error.module = "reports";
      next(error);
    }
  });
};

const deleteUserReport = async (req, res,next) => {
  const role_id = req.user.role_id;
  try {
    const { id } = req.body;

    if (!id) {
      return res.status(400).json({ message: "Report ID is required." });
    }

    // Check if the report exists
    const [reportRows] = await db.query(
      `SELECT id, uploaded_by_role_id, file_type, created_at, (DATE(created_at) = CURDATE()) AS is_today FROM user_reports WHERE id = ?`,
      [id]
    );

    if (!reportRows.length) {
      return res.status(404).json({ message: "Report not found." });
    }
    if (
      (reportRows[0].uploaded_by_role_id === 7 && role_id !== 7) ||
      (reportRows[0].uploaded_by_role_id !== 7 && role_id === 7)
    ) {
      return res.status(400).json({ message: "Unauthorised to delete file" });
    }

    // Bills can only be deleted within the same day they were uploaded/generated
    const fileType = String(reportRows[0].file_type || "").toLowerCase();
    if (fileType === "bill" || fileType === "bills") {
      let isUploadedToday = Boolean(Number(reportRows[0].is_today) === 1);

      if (!isUploadedToday && reportRows[0].created_at) {
        const todayIST = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Asia/Kolkata",
        }).format(new Date());

        let createdDay = "";
        if (typeof reportRows[0].created_at === "string") {
          createdDay = reportRows[0].created_at.substring(0, 10);
        } else if (reportRows[0].created_at instanceof Date) {
          createdDay = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
          }).format(reportRows[0].created_at);
        }
        if (createdDay === todayIST) {
          isUploadedToday = true;
        }
      }

      if (!isUploadedToday) {
        return res.status(400).json({
          success: false,
          message: "Bills can only be deleted on the day they were uploaded.",
        });
      }
    }

    // Perform soft delete
    await db.query(
      `UPDATE user_reports SET delete_status = 1, updated_at = NOW() WHERE id = ?`,
      [id]
    );

    return res
      .status(200)
      .json({ success: true, message: "Report soft deleted successfully." });
  } catch (error) {
    console.error("Error in deleteUserReport:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "reports";
    next(error);
  }
};
const getUserReports = async (req, res,next) => {
  try {
    const authUser = req.user;
    const user_id = req.body.user_id || authUser.id;
    let passedBranchId;
    if (authUser.role_id !== 7) {
      passedBranchId = req.body.branch_id || authUser.branch_id;
    }
    const type = req.body.type || null;
    const appointment_id = req.body.appointment_id || null;
    const offset = parseInt(req.body.offset || 0);
    const limit = parseInt(req.body.limit) || 10;

    if (!user_id) {
      return res.status(400).json({ message: "user_id is required." });
    }

    let branch_id = null;
    let clinic_id = null;

    if (
      passedBranchId !== null &&
      passedBranchId !== undefined &&
      passedBranchId > 0
    ) {
      // console.log("passedBranchId", passedBranchId);
      const [clinicRows] = await db.query(
        `SELECT id, clinic_id, branch_id FROM clinics WHERE id = ?`,
        [passedBranchId]
      );

      if (clinicRows.length > 0) {
        clinic_id = clinicRows[0].id;
        branch_id = clinicRows[0].id;
      } else {
        const [clinicRel] = await db.query(
          `SELECT id, clinic_id, branch_id FROM clinics WHERE branch_id = ?`,
          [passedBranchId]
        );
        if (clinicRel.length > 0) {
          clinic_id = clinicRel[0].clinic_id;
          branch_id = clinicRel[0].branch_id;
        } else {
          return res
            .status(400)
            .json({ message: "Invalid branch or clinic ID." });
        }
      }
    }
   const today = new Date();
const istToday = new Date(today.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
const todayformat = istToday.toISOString().split("T")[0];
    let reportsQuery = `SELECT u.*,a.appointment_id AS apt_id, UNIX_TIMESTAMP(u.created_at) AS created_at_epoch
       FROM user_reports u LEFT JOIN appointments a ON a.id = u.appointment_id
       WHERE u.delete_status = 0 AND u.user_id = ?`;
    let params = [user_id];
    if (appointment_id) {
      reportsQuery += ` AND u.appointment_id=?`;
      params.push(appointment_id);
    }
    if (branch_id && clinic_id) {
      const [viewaccess]= await db.query(`SELECT id FROM patient_data_access WHERE user_id=? AND branch_id=? AND date >=?`,
                  [user_id, branch_id, String(todayformat)]);
                  if(viewaccess.length===0){
                    reportsQuery += ` AND (u.branch_id = ? OR u.branch_id IS NULL)`;
                    params.push(branch_id);
                  }
    }
    if (type) {
      reportsQuery += ` AND u.file_type = ? `;
      params.push(type);
    }
    reportsQuery += ` ORDER BY created_at DESC
       LIMIT ? OFFSET ?`;
    params.push(limit);
    params.push(offset);
    const [reports] = await db.query(reportsQuery, params);

    if (!reports.length) {
      return res.status(200).json({ success:true,message: "No reports found.", data: [] });
    }
    const clinicIds = [
      ...new Set(reports.map((r) => r.branch_id).filter(Boolean)),
    ];

    const [clinics] = clinicIds.length
      ? await db.query(`SELECT * FROM clinics WHERE id IN (?)`, [clinicIds])
      : [[]];

    const doctorIds = [
      ...new Set(reports.map((r) => r.doctor_id).filter(Boolean)),
    ];
    const [userDetails] = await db.query(`SELECT * FROM users WHERE id = ?`, [
      user_id,
    ]);

    const [doctors] = doctorIds.length
      ? await db.query(`SELECT * FROM doctors WHERE id IN (?)`, [doctorIds])
      : [[]];

    const doctorUserIds = doctors.map((d) => d.user_id).filter(Boolean);
    const [doctorUsers] = doctorUserIds.length
      ? await db.query(`SELECT * FROM users WHERE id IN (?)`, [doctorUserIds])
      : [[]];
    let access = [];
    const enriched = await Promise.all(
      reports.map(async (report) => {
        const user = userDetails[0] || null;
        const clinic = clinics.find((c) => c.id === report.branch_id) || null;

        const doctor = doctors.find((d) => d.id === report.doctor_id) || null;

        const doctorUser = doctor
          ? doctorUsers.find((u) => u.id === doctor.user_id)
          : null;
        if (clinic_id) {
          // console.log(clinic_id);
          [access] = await db.query(
            `SELECT report_id, status 
       FROM reports_access 
       WHERE clinic_id = ? 
         AND report_id = ?`,
            [clinic_id, report.id]
          );
          //  console.log(access);
        }
        let canDelete = true;
        let isToday = true;
        const fileTypeLower = String(report.file_type || "").toLowerCase();
        if (fileTypeLower === "bill" || fileTypeLower === "bills") {
          const todayIST = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
          }).format(new Date());

          let createdDay = "";
          if (typeof report.created_at === "string") {
            createdDay = report.created_at.substring(0, 10);
          } else if (report.created_at instanceof Date) {
            createdDay = new Intl.DateTimeFormat("en-CA", {
              timeZone: "Asia/Kolkata",
            }).format(report.created_at);
          }
          isToday = (createdDay === todayIST);
          canDelete = isToday;
        }

        return {
          id: report.id,
          uploaded_by: report.uploaded_by,
          uploaded_by_role_id: report.uploaded_by_role_id,
          user_id: report.user_id,
          clinic_id: report.clinic_id,
          branch_id: report.branch_id,
          file_type: report.file_type,
          file_path: report.file_path,
          delete_status: report.delete_status,
          visibility: report.visibility,
          created_at: formatReportDateIST(report.created_at_epoch),
          raw_created_at: report.created_at,
          can_delete: canDelete,
          is_today: isToday,
          updated_at: report.updated_at,
          doctor_id: report.doctor_id,
          title: report.title,
          file_size: report.file_size,
          appointment_id: report.appointment_id,
          apt_id: report.apt_id,
          view_status: clinic_id
            ? access.length > 0
              ? access.report_id !== null
                ? 0
                : 1
              : 1
            : 0,
          user,
          clinic,
          doctor: doctor
            ? {
                ...doctor,
                user: doctorUser || null,
              }
            : null,
        };
      })
    );

    return res.status(200).json({
      success: true,
      message: "Reports fetched successfully.",
      data: enriched,
    });
  } catch (error) {
    console.error("Error in getUserReports:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "reports";
    next(error);
  }
};
const getUserTreatmentsSimplified = async (req, res,next) => {
  const { user_id, appointment_id, branch_id: bodyBranchId } = req.body;
  const authUser = req.user;
  const branch_id = bodyBranchId || authUser.branch_id;
  
  try {
    const [userRows] = await db.query(
      `SELECT * FROM users WHERE id = ? AND role_id = 7`,
      [user_id]
    );
    if (userRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found." });
    }

    const getExaminationData = async (examination_id) => {
      if (!examination_id) return null;

      const [rows] = await db.query(
        `
        SELECT ue.*, mho.name AS medical_history_name
        FROM user_examinations ue
        LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
        WHERE ue.id = ? AND ue.delete_status = 0
      `,
        [examination_id]
      );

      if (rows.length === 0) return null;

      const exam = rows[0];

      const [[doctor]] = await db.query(
        `
        SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
        FROM users u LEFT JOIN doctors d ON u.id = d.user_id
        WHERE u.id = ?
      `,
        [exam.doctor_id]
      );

      const [[branch]] = await db.query(
        `
        SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
               email AS clinic_email, mobile_number AS clinic_phone_number, person_name
        FROM clinics WHERE id = ?
      `,
        [exam.branch_id]
      );

      return {
        ...exam,
        doctor_data: doctor || null,
        branch_data: branch || null,
      };
    };

    const getTreatments = async (type) => {
      let query = `
  SELECT ut.*, 
         ue.medical_history_id, 
         mho.name AS medical_history_name,
         tt.id AS treatment_type_id, 
         tt.treatment_name AS treatment_type_name
  FROM user_treatments ut
  LEFT JOIN user_examinations ue ON ut.examination_id = ue.id
  LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
  LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
  WHERE ut.user_id = ? 
    AND ut.branch_id = ? 
    AND ut.type = ? 
    AND ut.delete_status = 0
`;
      const params = [user_id, branch_id, type];

      // if (appointment_id) {
      //   query += ` AND ut.appointment_id = ?`;
      //   params.push(appointment_id);
      // }
       if (appointment_id) {
      
      const[[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`,[appointment_id])
      if(isafollowup && isafollowup.follow_up_status ===2) {
        let inprogressQuery=`SELECT id FROM user_treatments WHERE  delete_status=0 AND user_id=? AND type=?
                             AND status IN ('inprogress','completed','planning')`;
        let inprogressParams=[user_id,type];
        if(branch_id){
          inprogressQuery+=` AND branch_id=?`;
          inprogressParams.push(branch_id);
        }
        const [inprogresstreatments]= await db.query(inprogressQuery,inprogressParams);
       // console.log("tefgasdf",inprogresstreatments);
        if(inprogresstreatments.length>0){
        const trIds = inprogresstreatments.map(t=>t.id);
       // console.log("tids",trIds);
          const placeholders = trIds.map(() => "?").join(", ");
          query += ` AND (ut.id IN (${placeholders}) OR ut.appointment_id = ?)`;
          params.push(...trIds,appointment_id);
      }else{
        query += ` AND ut.appointment_id = ?`;
       params.push(appointment_id);
      }
    }
    else{
       query += ` AND ut.appointment_id = ?`;
       params.push(appointment_id);
    }
  }

      const [treatments] = await db.query(query, params);
      return await Promise.all(
        treatments.map(async (t) => {
          const [[doctor]] = await db.query(
            `
          SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
          FROM users u LEFT JOIN doctors d ON u.id = d.user_id
          WHERE u.id = ?
        `,
            [treatments.doctor_id]
          );

          const [[branch]] = await db.query(
            `
          SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
                 email AS clinic_email, mobile_number AS clinic_phone_number, person_name
          FROM clinics WHERE id = ?
        `,
            [t.branch_id]
          );

          const examination_data = await getExaminationData(t.examination_id);
          let follow_up_count = null;
          let next_followup_date = null;
          let remaining_follow_ups = null;
          let visitdates = [];
          let completedDates;
          let id = null;
          if (t.follow_ups !== null && type != 0) {
            follow_up_count = t.follow_ups;
            const [[followups]] = await db.query(
              `SELECT * FROM treatment_visits WHERE status=0 AND treatment_id=?`,
              [t.id]
            );
            if (!followups) {
              next_followup_date = null;
            } else {
              next_followup_date = formatLocalDate(followups.visit_date);
              id = followups.id;
            }
          }

          return {
            ...t,
            doctor_data: doctor || null,
            branch_data: branch || null,
            examination_data,
            followups: {
              followupcount: follow_up_count,
              nextdate: next_followup_date,
              id: id,
            },
          };
        })
      );
    };
    const current = await getTreatments(1);
    const advised = await getTreatments(0);

    const combinedMap = new Map();
    [...current, ...advised].forEach((t) => {
      if (t && t.id && !combinedMap.has(t.id)) {
        combinedMap.set(t.id, {
          id: t.id,
          treatment_id: t.treatment_id || t.id,
          treatment_type_name: t.treatment_type_name || t.treatment_name || "General Treatment",
        });
      }
    });

    // Fallback: check all past user_treatments for this patient
    if (combinedMap.size === 0) {
      const [pastTreatments] = await db.query(
        `SELECT ut.id, ut.treatment_name, tt.treatment_name AS treatment_type_name
         FROM user_treatments ut
         LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
         WHERE ut.user_id = ? AND ut.delete_status = 0
         ORDER BY ut.id DESC`,
        [user_id]
      );
      pastTreatments.forEach((t) => {
        if (!combinedMap.has(t.id)) {
          combinedMap.set(t.id, {
            id: t.id,
            treatment_id: t.id,
            treatment_type_name: t.treatment_type_name || t.treatment_name || "General Treatment",
          });
        }
      });
    }



    let apt_id = null;
    if (appointment_id) {
      const [[aptData]] = await db.query(`SELECT appointment_id FROM appointments WHERE id=?`, [appointment_id]);
      if (aptData && aptData.appointment_id) {
        apt_id = aptData.appointment_id;
      }
    }

    res.status(200).json({
      success: true,
      apt_id,
      appointment_id: apt_id,
      treatments: Array.from(combinedMap.values()),
    });
  } catch (error) {
    console.error("getUserTreatments error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "treatments";
    next(error);
  }
};
const addviewaccess = async (req, res,next) => {
  const { report_id } = req.body;
  if (!report_id) {
    return res.status(400).json({ message: "report_id is required." });
  }
  try {
    const branch_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
    if (!branch_id) {
      return res.status(400).json({ message: "branch_id is required." });
    }
    const [[getmainclinic]] = await db.query(
      `SELECT id,clinic_id FROM clinics WHERE id=?`,
      [branch_id]
    );
    const [[main_clinic_id]] = await db.query(
      `SELECT id,clinic_id FROM clinics WHERE branch_id=?`,
      [getmainclinic.clinic_id]
    );
    const clinic_id = main_clinic_id.id;
    //  console.log(clinic_id);
    await db.query(
      `INSERT INTO reports_access(report_id,clinic_id,branch_id) VALUES(?,?,?)`,
      [report_id, clinic_id, branch_id]
    );
    return res
      .status(200)
      .json({ success: true, message: "Report accessed successfully" });
  } catch (error) {
    console.error("add access to report error", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    error.module = "reports";
    next(error);
  }
};
const deleteFileIfExists = (relativePath) => {
  if (!relativePath) return;
  const cleanPath = relativePath.replace(/^\/?uploads\/?/, "");
  const fullPath = path.join(__dirname, "..", "..", "uploads", cleanPath);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, (err) => {
      if (err && err.code !== "ENOENT") {
        console.error("Error deleting file:", err);
      }
    });
  }
};
const uploadSingleImage = [
  // Parameters: folder name, field name, max file size (MB)
  ...singleImageUpload("atidi-files/profile-imagess", "profile_photo", 10),

  // Custom controller logic after upload
  (req, res) => {
    // The first middleware already uploads & processes the image
    // and sends response with file info.
    // If you want to override response and handle DB saving:
    if (!req.fileData)
      return res.status(400).json({ error: "File processing failed" });

    // Example: Save file info to DB or modify response
    res.json({
      success: true,
      file_path: req.fileData.file_path,
      file_name: req.fileData.file_name,
    });
  },
];

const deleteProfileImage = async (req, res,next) => {
  try {
    const { path } = req.body; // e.g. "profile-images/16234567-xxxx.jpg"
    if (!path) return res.status(400).json({ error: "File key required" });

    await deleteFileFromS3(path);

    res.json({ success: true, message: "File deleted successfully" });
  } catch (error) {
    // res.status(500).json({ error: error.message });
    error.module = "profile";
    next(error);
  }
};

async function getPatientData(user_id, appointment_id, branch_id) {
  const [user] = await db.query(
    `SELECT id, full_name, email, phone_number, dob, gender, address 
     FROM users WHERE id = ? AND role_id = 7`, [user_id]
  );

  let medicalHistory = [];
  if (appointment_id) {
    if (Array.isArray(appointment_id) && appointment_id.length > 0) {
      const placeholders = appointment_id.map(() => "?").join(", ");
      [medicalHistory] = await db.query(
        `SELECT DISTINCT mho.id, umh.id AS umh_id, mho.name, mho.severity_status
         FROM appointment_medicalhistory umh
         JOIN medical_history_options mho ON umh.medical_history = mho.id
         WHERE umh.appointment_id IN (${placeholders})`,
        appointment_id
      );
    } else if (!Array.isArray(appointment_id)) {
      [medicalHistory] = await db.query(
        `SELECT mho.id, umh.id AS umh_id, mho.name, mho.severity_status
         FROM appointment_medicalhistory umh
         JOIN medical_history_options mho ON umh.medical_history = mho.id
         WHERE umh.appointment_id = ?`,
        [appointment_id]
      );
    }
  } else {
    [medicalHistory] = await db.query(
      `SELECT mho.id, umh.id AS umh_id, mho.name, mho.severity_status
       FROM user_medicalhistory umh
       JOIN medical_history_options mho ON umh.medical_history = mho.id
       WHERE umh.user_id = ? AND umh.delete_status = 0`,
      [user_id]
    );
  }

  const [[balance]] = await db.query(
    `SELECT 
      SUM(total_amount) AS total_amount,
      SUM(paid_amount) AS paid_amount,
      SUM(due_amount) AS due_amount
     FROM bills 
     WHERE user_id = ? AND clinic_id = ?`,
    [user_id, branch_id]
  );

  return {
    user: user[0] || null,
    medical_history: medicalHistory,
    total_amount: balance?.total_amount || 0,
    paid: balance?.paid_amount || 0,
    balance_amount: balance?.due_amount || 0
  };
}


async function getUserExaminationsData(user_id, appointment_id, branch_id) {
  const [userRows] = await db.query(
    `SELECT * FROM users WHERE id = ? AND role_id = 7`, [user_id]
  );

  let examQuery = `
    SELECT ue.*, mho.name AS medical_history_name, a.appointment_id AS apt_id
    FROM user_examinations ue
    LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
    LEFT JOIN appointments a ON ue.appointment_id = a.id
    WHERE ue.user_id = ? AND ue.delete_status = 0 
  `;
  const params = [user_id];

  let useddiagids = [];
  if (appointment_id) {
    if (Array.isArray(appointment_id) && appointment_id.length > 0) {
      const placeholders = appointment_id.map(() => "?").join(", ");
      examQuery += ` AND ue.appointment_id IN (${placeholders})`;
      params.push(...appointment_id);

      const [treatmentIds] = await db.query(
        `SELECT id, examination_id, diagnosis_id FROM user_treatments WHERE appointment_id IN (${placeholders}) AND delete_status = 0`,
        appointment_id
      );
      if (treatmentIds.length > 0) {
        treatmentIds.forEach(d => {
          if (d.diagnosis_id !== null && d.diagnosis_id.length > 0) {
            useddiagids.push(...d.diagnosis_id);
          }
        });
      }
    } else if (!Array.isArray(appointment_id)) {
      const [[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`, [appointment_id]);
    if (isafollowup && isafollowup.follow_up_status === 2) {
      let inprogressQuery = `SELECT id, examination_id FROM user_treatments WHERE delete_status = 0 AND user_id = ?`;
      let inprogressParams = [user_id];
      if (branch_id) {
        inprogressQuery += ` AND branch_id = ?`;
        inprogressParams.push(branch_id);
      }
      const [inprogresstreatments] = await db.query(inprogressQuery, inprogressParams);
      if (inprogresstreatments.length > 0) {
        const examIds = inprogresstreatments.map(t => t.examination_id);
        if (examIds.length > 0 && examIds.filter(Boolean).length > 0) {
          const validExamIds = examIds.filter(id => id != null);
          const placeholders = validExamIds.map(() => "?").join(", ");
          examQuery += ` AND ue.id IN (${placeholders})`;
          params.push(...validExamIds);
          examQuery += ` OR ue.appointment_id = ?`;
          params.push(appointment_id);
        }
      } else {
        examQuery += ` AND ue.appointment_id = ?`;
        params.push(appointment_id);
      }
    } else {
      examQuery += ` AND ue.appointment_id = ?`;
      params.push(appointment_id);
    }

    const [treatmentIds] = await db.query(
      `SELECT id, examination_id, diagnosis_id FROM user_treatments WHERE appointment_id = ? AND delete_status = 0`,
      [appointment_id]
    );
    
    if (treatmentIds.length > 0) {
      treatmentIds.forEach(d => {
        if (d.diagnosis_id !== null && d.diagnosis_id.length > 0) {
          useddiagids.push(...d.diagnosis_id);
        }
      });
    }
    }
  }

  examQuery += ` ORDER BY ue.created_at DESC`;
  const [rawExaminations] = await db.query(examQuery, params);

  const enriched = await Promise.all(
    rawExaminations.map(async (exam) => {
      const [[doctor]] = await db.query(
        `SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
         FROM users u LEFT JOIN doctors d ON u.id = d.user_id WHERE d.id = ?`,
        [exam.doctor_id]
      );

      const [[branch]] = await db.query(
        `SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
                email AS clinic_email, mobile_number AS clinic_phone_number, person_name
         FROM clinics WHERE id = ?`,
        [exam.branch_id]
      );

      let complaintData = [];
      try {
        const complaintIds = JSON.parse(exam.complaint_id || "[]");
        if (Array.isArray(complaintIds) && complaintIds.length > 0) {
          const placeholders = complaintIds.map(() => "?").join(", ");
          const [complaints] = await db.query(
            `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
            complaintIds
          );
          complaintData = complaints;
        }
      } catch (err) {
        console.error("Invalid complaint_id format:", exam.complaint_id);
      }

      const [mappingRows] = await db.query(
        `SELECT tooth_id, diagnosis_id, id FROM examination_diagnosis WHERE examination_id = ?`,
        [exam.id]
      );

      const mappings = [];
      for (const row of mappingRows) {
        let diagIds = [];
        try {
          if (row.diagnosis_id) diagIds = row.diagnosis_id;
        } catch { diagIds = []; }

        let toothIds = [];
        try {
          if (row.tooth_id) toothIds = row.tooth_id;
        } catch {}

        let diagnosisData = [];
        if (diagIds.length > 0) {
          const placeholders = diagIds.map(() => "?").join(", ");
          const [diagRows] = await db.query(
            `SELECT id, diagnosis_name FROM clinic_diagnosis_type WHERE id IN (${placeholders})`,
            diagIds
          );
          if (appointment_id && useddiagids.length > 0) {
            diagRows.forEach(d => {
              d.status = useddiagids.includes(d.id) ? 1 : 0;
            });
          }
          diagnosisData = diagRows;
        }

        mappings.push({
          tooth_id: toothIds,
          diagnosis_id: diagIds,
          diagnosis_data: diagnosisData
        });
      }

      let can_delete = 0;
      const [getex] = await db.query(
        `SELECT id FROM user_treatments WHERE examination_id = ? AND delete_status = 0`,
        [exam.id]
      );
      if (getex.length > 0) can_delete = 1;

      return {
        id: exam.id,
        user_id: exam.user_id,
        examination_id: exam.examination_id,
        doctor_id: exam.doctor_id,
        appointment_id: exam.appointment_id,
        apt_id: exam.apt_id,
        branch_id: exam.branch_id,
        medical_history_id: exam.medical_history_id,
        complaint_id: exam.complaint_id,
        observation: exam.observation,
        selection_type:exam.selection_type,
        status: exam.status,
        delete_status: exam.delete_status,
        can_delete,
        created_at: formatLocalDate(exam.created_at),
        updated_at: exam.updated_at,
        examination_name: exam.examination_name,
        medical_history_name: exam.medical_history_name,
        doctor_data: doctor || null,
        branch_data: branch || null,
        complaint_data: complaintData,
        diagnosis_data: mappings
      };
    })
  );

  return {
    user: userRows[0] || null,
    user_examinations: enriched
  };
}


async function getUserTreatmentsData(user_id, appointment_id, branch_id) {
  const [userRows] = await db.query(
    `SELECT * FROM users WHERE id = ? AND role_id = 7`, [user_id]
  );

  const getExaminationData = async (examination_id) => {
    if (!examination_id) return null;
    let rowsquery = `
      SELECT ue.*, mho.name AS medical_history_name, dt.diagnosis_name
      FROM user_examinations ue
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      LEFT JOIN clinic_diagnosis_type dt ON ue.diagnosis_id = dt.id
      WHERE ue.id = ? AND ue.delete_status = 0 
    `;
    let rowsparams = [examination_id];
    if (branch_id) {
      rowsquery += ` AND ue.branch_id = ?`;
      rowsparams.push(branch_id);
    }
    const [rows] = await db.query(rowsquery, rowsparams);

    if (rows.length === 0) return null;

    const exam = rows[0];
    let complaintData = [];
    try {
      const complaintIds = JSON.parse(exam.complaint_id || "[]");
      if (Array.isArray(complaintIds) && complaintIds.length > 0) {
        const placeholders = complaintIds.map(() => "?").join(", ");
        const [complaints] = await db.query(
          `SELECT id, chief_name FROM clinic_chief_complaints WHERE id IN (${placeholders})`,
          complaintIds
        );
        complaintData = complaints;
      }
    } catch (err) {}

    const [mappingRows] = await db.query(
      `SELECT tooth_id, diagnosis_id, id FROM examination_diagnosis WHERE examination_id = ?`,
      [examination_id]
    );

    const mappings = [];
    for (const row of mappingRows) {
      let diagIds = [];
      try { if (row.diagnosis_id) diagIds = row.diagnosis_id; } catch {}
      let toothIds = [];
      try { if (row.tooth_id) toothIds = row.tooth_id; } catch {}

      let diagnosisData = [];
      if (diagIds.length > 0) {
        const placeholders = diagIds.map(() => "?").join(", ");
        const [diagRows] = await db.query(
          `SELECT id, diagnosis_name FROM clinic_diagnosis_type WHERE id IN (${placeholders})`,
          diagIds
        );
        diagnosisData = diagRows;
      }

      mappings.push({
        tooth_id: toothIds,
        diagnosis_id: diagIds,
        diagnosis_data: diagnosisData
      });
    }

    exam.diagnosis = mappings;

    const [[doctor]] = await db.query(
      `SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
       FROM users u LEFT JOIN doctors d ON u.id = d.user_id WHERE u.id = ?`,
      [exam.doctor_id]
    );

    const [[branch]] = await db.query(
      `SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
             email AS clinic_email, mobile_number AS clinic_phone_number, person_name
       FROM clinics WHERE id = ?`,
      [exam.branch_id]
    );

    return {
      ...exam,
      complaint_data: complaintData || null,
      doctor_data: doctor || null,
      branch_data: branch || null
    };
  };

  const getTreatments = async (type) => {
    let query = `
      SELECT ut.*, a.appointment_id AS apt_id, ue.medical_history_id, 
             mho.name AS medical_history_name, tt.id AS treatment_type_id, 
             tt.treatment_name AS treatment_type_name
      FROM user_treatments ut
      LEFT JOIN user_examinations ue ON ut.examination_id = ue.id
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
      LEFT JOIN appointments a ON ut.appointment_id = a.id
      WHERE ut.user_id = ? AND ut.type = ? AND ut.delete_status = 0
    `;
    const params = [user_id, type];

    if (appointment_id) {
      if (Array.isArray(appointment_id) && appointment_id.length > 0) {
        const placeholders = appointment_id.map(() => "?").join(", ");
        query += ` AND ut.appointment_id IN (${placeholders})`;
        params.push(...appointment_id);
      } else if (!Array.isArray(appointment_id)) {
        const [[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`, [appointment_id]);
      if (isafollowup && isafollowup.follow_up_status === 2) {
        let inprogressQuery = `SELECT id FROM user_treatments WHERE delete_status = 0 AND user_id = ? AND type = ?`;
        let inprogressParams = [user_id, type];
        if (branch_id) {
          inprogressQuery += ` AND branch_id = ?`;
          inprogressParams.push(branch_id);
        }
        const [inprogresstreatments] = await db.query(inprogressQuery, inprogressParams);
        if (inprogresstreatments.length > 0) {
          const trIds = inprogresstreatments.map(t => t.id);
          const placeholders = trIds.map(() => "?").join(", ");
          query += ` AND (ut.id IN (${placeholders}) OR ut.appointment_id = ?)`;
          params.push(...trIds, appointment_id);
        } else {
          query += ` AND ut.appointment_id = ?`;
          params.push(appointment_id);
        }
      } else {
        query += ` AND ut.appointment_id = ?`;
        params.push(appointment_id);
      }
      }
    }

    const [treatments] = await db.query(query, params);

    return await Promise.all(
      treatments.map(async (t) => {
        const [[doctor]] = await db.query(
          `SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
           FROM users u LEFT JOIN doctors d ON u.id = d.user_id WHERE d.id = ?`,
          [t.doctor_id]
        );

        const [[branch]] = await db.query(
          `SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
                 email AS clinic_email, mobile_number AS clinic_phone_number, person_name
           FROM clinics WHERE id = ?`,
          [t.branch_id]
        );

        let diagnosisData = [];
        if (t.diagnosis_id !== null && t.diagnosis_id.length > 0) {
          const placeholders = t.diagnosis_id.map(() => "?").join(", ");
          const [diagRows] = await db.query(
            `SELECT id, diagnosis_name FROM clinic_diagnosis_type WHERE id IN (${placeholders})`,
            t.diagnosis_id
          );
          diagnosisData = diagRows;
        }

        const examination_data = await getExaminationData(t.examination_id);

        return {
          ...t,
          id: t.id,
          user_id: t.user_id,
          examination_id: t.examination_id,
          doctor_id: t.doctor_id,
          branch_id: t.branch_id,
          treatment_id: t.treatment_id,
          treatment_name: t.treatment_name,
          amount: t.amount,
          discount: t.discount,
          discount_type: t.discount_type,
          delete_status: t.delete_status,
          status: t.status,
          follow_up_status: t.follow_up_status,
          created_at: formatLocalDate(t.created_at),
          updated_at: t.updated_at,
          treatment_type: t.treatment_type,
          follow_ups: t.follow_ups,
          appointment_id: t.appointment_id,
          type: t.type,
          medical_history_id: t.medical_history_id,
          medical_history_name: t.medical_history_name,
          treatment_type_id: t.treatment_type_id,
          treatment_type_name: t.treatment_type_name,
          diagnosis_data: diagnosisData,
          doctor_data: doctor || null,
          branch_data: branch || null,
          examination_data
        };
      })
    );
  };

  const advised = await getTreatments(0);
  const current = await getTreatments(1);

  let follow_ups = [];
  if (appointment_id) {
    const singleApptId = Array.isArray(appointment_id) ? appointment_id[0] : appointment_id;
    if (singleApptId) {
      const [[isafollowup]] = await db.query(`SELECT follow_up_status FROM appointments WHERE id = ?`, [singleApptId]);
      if (isafollowup && (isafollowup.follow_up_status === 2 || isafollowup.follow_up_status === 1)) {
        if (Array.isArray(appointment_id) && appointment_id.length > 0) {
          const aptPlaceholders = appointment_id.map(() => "?").join(", ");
          [follow_ups] = await db.query(
            `SELECT a.follow_up_count, a.remaining_followup_count, f.follow_up_appointment_date, f.slot, f.appointment_status
             FROM followup f
             LEFT JOIN appointments a ON f.main_appointment_id = a.id
             WHERE (f.main_appointment_id IN (${aptPlaceholders}) OR f.appointment_id IN (${aptPlaceholders})) AND f.appointment_status IN (0,4)`,
            [...appointment_id, ...appointment_id]
          );
        } else {
          [follow_ups] = await db.query(
            `SELECT a.follow_up_count, a.remaining_followup_count, f.follow_up_appointment_date, f.slot, f.appointment_status
             FROM followup f
             LEFT JOIN appointments a ON f.main_appointment_id = a.id
             WHERE (f.main_appointment_id = ? OR f.appointment_id = ?) AND f.appointment_status IN (0,4)`,
            [appointment_id, appointment_id]
          );
        }
      }
    }
  }

  return {
    user: userRows[0] || null,
    follow_ups,
    advised_treatments: advised,
    current_treatments: current
  };
}

async function getMedicationsData(user_id, appointment_id, branch_id) {
  let medication_billing_status = 0;
  if (branch_id) {
    const [[getstatus]] = await db.query(`SELECT medication_billing_status FROM clinics WHERE id = ?`, [branch_id]);
    if (getstatus) medication_billing_status = getstatus.medication_billing_status;
  }

  let query = `
    SELECT t.*, 
           COALESCE(ut.treatment_name, ct.treatment_name, 'General Consultation') AS treatment_name,
           a.appointment_id AS apt_id, 
           c.clinic_name, 
           c.branch_name
    FROM treatment_medications t
    LEFT JOIN user_treatments ut ON t.treatment_id = ut.id
    LEFT JOIN clinic_treatment_types ct ON t.treatment_id = ct.id
    LEFT JOIN appointments a ON t.appointment_id = a.id
    LEFT JOIN clinics c ON a.branch_id = c.id
    WHERE 1=1
  `;
  const queryParams = [];

  if (appointment_id) {
    if (Array.isArray(appointment_id) && appointment_id.length > 0) {
      const placeholders = appointment_id.map(() => "?").join(", ");
      query += ` AND t.appointment_id IN (${placeholders})`;
      queryParams.push(...appointment_id);
    } else if (!Array.isArray(appointment_id)) {
      query += ` AND t.appointment_id = ?`;
      queryParams.push(appointment_id);
    }
  } else if (user_id) {
    query += ` AND (t.appointment_id IN (SELECT id FROM appointments WHERE user_id = ?) OR t.treatment_id IN (SELECT id FROM user_treatments WHERE user_id = ?))`;
    queryParams.push(user_id, user_id);
  }

  query += ` ORDER BY t.id DESC`;
  const [rows] = await db.query(query, queryParams);

  const grouped = {};
  for (const row of rows) {
    if (row.dosage_intake_timing && typeof row.dosage_intake_timing === "string") {
      try {
        row.dosage_intake_timing = JSON.parse(row.dosage_intake_timing);
      } catch {
        row.dosage_intake_timing = [];
      }
    }
    row.created_at = formatLocalDate(row.created_at);

    const key = `${row.treatment_id}_${row.created_at}_${row.medication_billing_status || 0}`;
    if (!grouped[key]) {
      grouped[key] = {
        treatment_id: row.treatment_id,
        treatment_name: row.treatment_name,
        clinic_name: row.clinic_name,
        branch_name: row.branch_name,
        created_at: row.created_at,
        bill_generated: row.medication_billing_status === 1,
        medications: []
      };
    }
    grouped[key].medications.push({
      id: row.id,
      appointment_id: row.appointment_id,
      medication_id: row.medication_id,
      medication_name: row.medication_name,
      dosage_quantity: row.dosage_quantity,
      dosage_intake_timing: row.dosage_intake_timing,
      frequency: row.frequency,
      days: row.days,
      price: row.price,
      notes: row.notes,
      status: row.status,
      created_at: row.created_at,
      apt_id: row.apt_id,
      medication_billing_status: row.medication_billing_status
    });
  }

  return {
    medication_billing_status,
    medications: Object.values(grouped)
  };
}

async function getPatientReportClinicDetails(branch_id, appointment_id, user_id) {
  let clinic = null;
  let targetBranchId = branch_id;

  const singleAptId = Array.isArray(appointment_id) ? appointment_id[0] : appointment_id;
  if (!targetBranchId && singleAptId) {
    const [[apt]] = await db.query("SELECT branch_id FROM appointments WHERE id = ?", [singleAptId]);
    if (apt?.branch_id) targetBranchId = apt.branch_id;
  }

  if (!targetBranchId && user_id) {
    const [[apt]] = await db.query(
      "SELECT branch_id FROM appointments WHERE user_id = ? AND branch_id IS NOT NULL ORDER BY id DESC LIMIT 1",
      [user_id]
    );
    if (apt?.branch_id) targetBranchId = apt.branch_id;
  }

  if (!targetBranchId && user_id) {
    const [[exam]] = await db.query(
      "SELECT branch_id FROM user_examination WHERE user_id = ? AND branch_id IS NOT NULL ORDER BY id DESC LIMIT 1",
      [user_id]
    );
    if (exam?.branch_id) targetBranchId = exam.branch_id;
  }

  if (targetBranchId) {
    const [[cl]] = await db.query(
      "SELECT id, clinic_name, branch_name, address, clinic_city, clinic_state, clinic_country, clinic_zip_code, phone_country_code, mobile_number, email, clinic_logo FROM clinics WHERE id = ?",
      [targetBranchId]
    );
    if (cl) clinic = cl;
  }

  let atidiLogoBase64 = "";
  try {
    const logoPath = path.join(__dirname, "../../images/aditilogo.jpg");
    if (fs.existsSync(logoPath)) {
      atidiLogoBase64 = `data:image/jpeg;base64,${fs.readFileSync(logoPath).toString("base64")}`;
    }
  } catch (err) {
    console.error("Atidi logo error:", err.message);
  }

  let clinicLogoBase64 = "";
  if (clinic?.clinic_logo) {
    try {
      const cleanRelPath = String(clinic.clinic_logo).replace(/^\/?(uploads\/)?/, "");
      const localPath = path.join(__dirname, "../../uploads", cleanRelPath);
      if (fs.existsSync(localPath)) {
        const ext = path.extname(localPath).toLowerCase().replace(".", "") || "png";
        const mime = ext === "jpg" ? "jpeg" : ext;
        clinicLogoBase64 = `data:image/${mime};base64,${fs.readFileSync(localPath).toString("base64")}`;
      } else {
        const fullLogoUrl = clinic.clinic_logo.startsWith("http")
          ? clinic.clinic_logo
          : `${process.env.IMAGE_BASE_URL || ""}${clinic.clinic_logo.startsWith("/") ? "" : "/"}${clinic.clinic_logo}`;
        const res = await axios.get(fullLogoUrl, { responseType: "arraybuffer", timeout: 3000 });
        const mime = res.headers["content-type"] || "image/png";
        clinicLogoBase64 = `data:${mime};base64,${Buffer.from(res.data).toString("base64")}`;
      }
    } catch (logoErr) {
      console.warn("Failed to load clinic logo:", logoErr.message);
      clinicLogoBase64 = "";
    }
  }

  return {
    clinic: clinic || { clinic_name: "ATIDI HEALTH CARE" },
    clinicLogo: clinicLogoBase64,
    atidiLogo: atidiLogoBase64,
    logo: clinicLogoBase64 || atidiLogoBase64
  };
}

const generatePatientReportAndSend = async (req, res, next) => {
  const { user_id, type = 'download' } = req.body;
  const rawApts = req.body.appointment_ids || req.body.appointment_id;
  let targetApts = undefined;
  if (Array.isArray(rawApts) && rawApts.length > 0) {
    const parsed = rawApts.map(Number).filter(n => !isNaN(n));
    if (parsed.length === 1) targetApts = parsed[0];
    else if (parsed.length > 1) targetApts = parsed;
  } else if (rawApts && !isNaN(Number(rawApts))) {
    targetApts = Number(rawApts);
  }
  const appointment_id = targetApts;
  const email = req.body.email;
  let branch_id = req.user.branch_id || req.body.branch_id;
  const IssuperAdmin = req.user.role_id===1?true:false;
  if (!user_id) {
    return res.status(400).json({ success: false, message: "user_id is required" });
  }

  if (type === 'email' && !email) {
    return res.status(400).json({ success: false, message: "email is required for email type" });
  }
  try {
    // Parallel data fetch
    const [patientData, examinationData, treatmentData, medicationData, clinicAndLogo] = await Promise.all([
      getPatientData(user_id, appointment_id, branch_id),
      getUserExaminationsData(user_id, appointment_id, branch_id),
      getUserTreatmentsData(user_id, appointment_id, branch_id),
      getMedicationsData(user_id, appointment_id, branch_id),
      getPatientReportClinicDetails(branch_id, appointment_id, user_id)
    ]);

    // Fetch human-readable appointment codes sorted chronologically
    let readableApptCodes = [];
    if (appointment_id) {
      const aptIds = Array.isArray(appointment_id) ? appointment_id : [appointment_id];
      if (aptIds.length > 0) {
        const placeholders = aptIds.map(() => "?").join(", ");
        const [aptRows] = await db.query(
          `SELECT id, appointment_id, appointment_date 
           FROM appointments 
           WHERE id IN (${placeholders}) OR appointment_id IN (${placeholders})
           ORDER BY appointment_date ASC, id ASC`,
          [...aptIds, ...aptIds]
        );
        readableApptCodes = aptRows.map(r => r.appointment_id || `#${r.id}`);
      }
    }

    if (type === 'download') {
      // Direct download (buffer)
      const pdfBuffer = await generatePDFBuffer({
        patient: patientData.user,
        medical_history: patientData.medical_history,
        examinations: examinationData.user_examinations,
        treatments: { advised: treatmentData.advised_treatments, current: treatmentData.current_treatments },
        medications: medicationData.medications,
        appointment_id,
        readable_appointment_codes: readableApptCodes,
        IssuperAdmin,
        clinic: clinicAndLogo.clinic,
        clinicLogo: clinicAndLogo.clinicLogo,
        atidiLogo: clinicAndLogo.atidiLogo,
        logo: clinicAndLogo.logo
      });
      
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="patient_report_${user_id}${appointment_id ? `_apt_${Array.isArray(appointment_id) ? appointment_id.join('_') : appointment_id}` : ''}.pdf"`);
      return res.status(200).send(pdfBuffer);

    } else if (type === 'email') {
      //   ASYNC EMAIL (file-based like bills)
      emailQueue.add(() =>
        generatePDFAndSendEmail(email, {
          patient: patientData.user,
          medical_history: patientData.medical_history,
          examinations: examinationData.user_examinations,
          treatments: { advised: treatmentData.advised_treatments, current: treatmentData.current_treatments },
          medications: medicationData.medications,
          appointment_id,
          readable_appointment_codes: readableApptCodes,
          IssuperAdmin,
          clinic: clinicAndLogo.clinic,
          clinicLogo: clinicAndLogo.clinicLogo,
          atidiLogo: clinicAndLogo.atidiLogo,
          logo: clinicAndLogo.logo
        }).catch(err => console.error('Background email error:', err))
      );
      // generatePDFAndSendEmail(email, {
      //   patient: patientData.user,
      //   medical_history: patientData.medical_history,
      //   examinations: examinationData.user_examinations,
      //   treatments: { advised: treatmentData.advised_treatments, current: treatmentData.current_treatments },
      //   medications: medicationData.medications,
      //   appointment_id
      // }).catch(err => console.error('Background email error:', err));

      return res.status(200).json({ 
        success: true, 
        message: "PDF will be emailed shortly" 
      });
    }
    else{
      return res.status(200).json({success:false,message:"Invalid Type"});
    }
  } catch (error) {
    console.error("Error generating patient report:", error);
    next(error);
  }
};


async function generatePDFAndSendEmail(toEmail, data) {
  try {
    const tempDir = path.join(process.cwd(), "temp");
    if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

    const fileName = `patient-report-${data.patient?.id || 'unknown'}-${Date.now()}.pdf`;
    const pdfPath = path.join(tempDir, fileName);
    
 
  //   const browser = await puppeteer.launch({
  //     headless: true,
  // args: [
  //   "--no-sandbox",
  //   "--disable-setuid-sandbox",
  //   "--disable-dev-shm-usage",
  //   "--disable-accelerated-2d-canvas",
  //   "--disable-gpu",
  // ],

  //   });

  //   const page = await browser.newPage();
  //   await page.setContent(generatePDFHTML(data), { waitUntil: 'networkidle0' });
    
  //   await page.pdf({
  //     path: pdfPath,  //   SAVE TO FILE (like bills)
  //     format: 'A4',
  //     printBackground: true,
  //     margin: { top: '15mm', right: '15mm', bottom: '15mm', left: '15mm' }
  //   });
    
  //   await browser.close();
     await withPage(async (page) => {
  await page.setContent(generatePDFHTML(data),{
  waitUntil: "domcontentloaded",
  timeout: 0
});
  await page.pdf({
    path: pdfPath,
    format: "A4",
    printBackground: true,
    margin: { top: '10mm', right: '12mm', bottom: '10mm', left: '12mm' },
  });
});
  
    const pdfBuffer = fs.readFileSync(pdfPath);
    // const pdfBase64 = pdfBuffer.toString('base64');

  
    await sendEmail({
  to: toEmail,
  subject: `Patient Report - ${data.patient?.full_name || 'Patient'}`,
  htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <h2>Patient Report</h2>
      <p> Patient Name:<strong>${data.patient?.full_name || 'Patient'}</strong>,</p>
      <p>Please find attached your complete medical report.</p>
      <p>If you did not request this code, please ignore this email or contact our support team immediately.</p>

      <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

      <p>Stay Secure,<br></p>
      
      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
  attachments: [  //   should be plural
    {
      name: `Patient_Report_${data.patient?.id || 'unknown'}.pdf`,
      content: fs.readFileSync(pdfPath).toString('base64'),
      contentType: 'application/pdf' //   helps ensure it's recognized
    }
  ]
});


   
    fs.unlinkSync(pdfPath);
    
    console.log(`  PDF EMAILED to ${toEmail}`);
  } catch (error) {
    console.error('Email failed:', error);
  }
}

async function generatePDFBuffer(data) {
  const htmlContent = generatePDFHTML(data);
  const pdfBuffer = await withPage(async (page) => {
    await page.setContent(htmlContent, {
      waitUntil: "domcontentloaded",
      timeout: 0
    });
    return page.pdf({
      format: "A4",
      printBackground: true,
      margin: { top: '10mm', right: '12mm', bottom: '10mm', left: '12mm' }
    });
  });
  return pdfBuffer;
}


function generatePDFHTML(data) {
  const clinic = data.clinic || {};
  const clinicName = clinic.clinic_name || 'ATIDI HEALTH CARE';
  const clinicAddressParts = [clinic.address, clinic.clinic_city, clinic.clinic_state, clinic.clinic_zip_code].filter(Boolean);
  const clinicAddressStr = clinicAddressParts.join(", ");
  const clinicContactParts = [
    clinic.mobile_number ? `Phone: ${clinic.phone_country_code || '+91'} ${clinic.mobile_number}` : '',
    clinic.email ? `Email: ${clinic.email}` : ''
  ].filter(Boolean);
  const clinicContactStr = clinicContactParts.join(" | ");

  const todayStr = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  const patient = data.patient || {};
  const contactStr = data.IssuperAdmin
    ? [patient.phone_number, patient.email].filter(Boolean).join(' | ')
    : (patient.email || patient.phone_number || 'N/A');

  // Attending doctor fallback
  const attendingDoctor = data.examinations?.[0]?.doctor_data?.full_name ||
    data.treatments?.current?.[0]?.doctor_data?.full_name ||
    data.treatments?.advised?.[0]?.doctor_data?.full_name || 'N/A';

  // Helper for teeth format
  const formatTeeth = (toothId) => {
    if (!toothId) return '-';
    if (Array.isArray(toothId)) return toothId.join(', ');
    if (typeof toothId === 'string') {
      try {
        const parsed = JSON.parse(toothId);
        if (Array.isArray(parsed)) return parsed.join(', ');
      } catch (e) {}
      return toothId;
    }
    return String(toothId);
  };

  // Build Medical History inline badges
  let medicalHistoryHTML = '<span style="color: #64748b; font-style: italic;">No significant medical history recorded</span>';
  if (data.medical_history && data.medical_history.length > 0) {
    medicalHistoryHTML = data.medical_history.map(mh => 
      `<span class="badge badge-med">${mh.name}${mh.severity_status ? ` (${mh.severity_status})` : ''}</span>`
    ).join(' ');
  }

  // Examinations rows
  const examinationsList = data.examinations || [];
  let examRowsHTML = '';
  if (examinationsList.length > 0) {
    examRowsHTML = examinationsList.map(exam => {
      const examDate = exam.created_at || '-';
      const complaints = exam.complaint_data && exam.complaint_data.length > 0
        ? exam.complaint_data.map(c => `<span class="badge badge-complaint">${c.chief_name}</span>`).join(' ')
        : '-';

      let diagnosisRows = [];
      if (exam.diagnosis_data && exam.diagnosis_data.length > 0) {
        if (exam.selection_type === 'multi') {
          const first = exam.diagnosis_data[0];
          const allTeeth = [...new Set(exam.diagnosis_data.flatMap(d => d.tooth_id || []))];
          const diagNames = (first.diagnosis_data || []).map(d => d.diagnosis_name).join(', ') || '-';
          diagnosisRows.push({
            diagnosis: diagNames,
            teeth: allTeeth.length > 0 ? allTeeth.join(', ') : '-'
          });
        } else {
          exam.diagnosis_data.forEach(mapping => {
            const diagNames = (mapping.diagnosis_data || []).map(d => d.diagnosis_name).join(', ') || '-';
            const teeth = mapping.tooth_id && mapping.tooth_id.length > 0 ? mapping.tooth_id.join(', ') : '-';
            diagnosisRows.push({ diagnosis: diagNames, teeth });
          });
        }
      }

      if (diagnosisRows.length === 0) {
        diagnosisRows.push({ diagnosis: '-', teeth: '-' });
      }

      return diagnosisRows.map((dr, idx) => `
        <tr>
          ${idx === 0 ? `<td rowspan="${diagnosisRows.length}" style="white-space: nowrap; font-weight: 500; vertical-align: top;">${examDate}</td>` : ''}
          ${idx === 0 ? `<td rowspan="${diagnosisRows.length}" style="vertical-align: top;">${complaints}</td>` : ''}
          <td><strong>${dr.diagnosis}</strong></td>
          <td style="color: #475569; font-weight: 500;">${dr.teeth}</td>
        </tr>
      `).join('') + (exam.observation ? `
        <tr class="obs-row">
          <td colspan="4" style="background: #f8fafc; font-size: 8pt; color: #334155; padding: 4px 8px; border-bottom: 1px solid #e2e8f0;">
            <strong style="color: #1e3a8a;">Clinical Note:</strong> ${exam.observation}
          </td>
        </tr>
      ` : '');
    }).join('');
  }

  // Advised Treatments
  const advisedTreatments = data.treatments?.advised || [];
  // Current Treatments
  const currentTreatments = data.treatments?.current || [];
  // Medications
  const medicationsList = data.medications || [];

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <meta charset="UTF-8">
      <title>Patient Medical Report</title>
      <style>
        * { margin: 0; padding: 0; box-sizing: border-box; }
        body { 
          font-family: 'Segoe UI', -apple-system, BlinkMacSystemFont, Roboto, Helvetica, Arial, sans-serif; 
          font-size: 8.5pt; 
          line-height: 1.35; 
          color: #1e293b; 
          background: #ffffff;
        }
        .report-container { width: 100%; padding: 0; }

        /* HEADER LETTERHEAD */
        .letterhead { 
          display: flex; 
          justify-content: space-between; 
          align-items: flex-start; 
          border-bottom: 2px solid #1e3a8a; 
          padding-bottom: 8px; 
          margin-bottom: 8px;
        }
        .header-left { 
          flex: 1; 
          text-align: left; 
          max-width: 60%; 
        }
        .clinic-logo-img { 
          max-height: 48px; 
          max-width: 150px; 
          object-fit: contain; 
          margin-bottom: 4px; 
          display: block;
        }
        .clinic-title { 
          font-size: 11pt; 
          color: #1e3a8a; 
          font-weight: 700; 
          margin-bottom: 2px; 
          text-transform: uppercase;
          letter-spacing: 0.3px;
          line-height: 1.2;
        }
        .clinic-sub { 
          font-size: 7.5pt; 
          color: #475569; 
          line-height: 1.25; 
          margin: 1px 0; 
        }
        .header-right { 
          display: flex; 
          flex-direction: column; 
          align-items: flex-end; 
          text-align: right; 
          max-width: 38%;
        }
        .atidi-logo-img { 
          max-height: 48px; 
          max-width: 140px; 
          object-fit: contain; 
          margin-bottom: 3px; 
          display: block;
        }
        .atidi-brand-name { 
          font-size: 8.5pt; 
          font-weight: 700; 
          color: #1e3a8a; 
          letter-spacing: 0.5px; 
          text-transform: uppercase; 
        }

        /* REPORT TITLE BANNER */
        .title-banner {
          display: flex;
          justify-content: space-between;
          align-items: center;
          background: #f1f5f9;
          border-left: 4px solid #1e3a8a;
          padding: 4px 8px;
          margin-bottom: 8px;
          border-radius: 2px;
        }
        .title-banner h2 { 
          font-size: 10.5pt; 
          color: #0f172a; 
          font-weight: 700; 
          letter-spacing: 0.3px;
          text-transform: uppercase;
        }
        .title-banner .meta { font-size: 8pt; color: #475569; }

        /* PATIENT SUMMARY TABLE */
        .summary-card {
          width: 100%;
          border: 1px solid #cbd5e1;
          border-radius: 3px;
          margin-bottom: 10px;
          border-collapse: collapse;
          font-size: 8.5pt;
          page-break-inside: avoid;
        }
        .summary-card td {
          padding: 4px 8px;
          border: 1px solid #e2e8f0;
          vertical-align: middle;
        }
        .summary-label {
          width: 15%;
          background: #f8fafc;
          color: #64748b;
          font-weight: 600;
          font-size: 8pt;
          text-transform: uppercase;
        }
        .summary-val {
          width: 35%;
          color: #0f172a;
        }

        /* SECTION HEADINGS */
        .section { margin-bottom: 10px; page-break-inside: auto; }
        .section-header { 
          font-size: 9pt; 
          font-weight: 700; 
          color: #1e3a8a; 
          text-transform: uppercase;
          letter-spacing: 0.4px;
          border-bottom: 1.5px solid #cbd5e1;
          padding-bottom: 3px;
          margin-bottom: 5px;
          margin-top: 8px;
          page-break-after: avoid;
        }
        .sub-header {
          font-size: 8.5pt;
          font-weight: 600;
          color: #334155;
          margin: 6px 0 3px 0;
          page-break-after: avoid;
        }

        /* DATA TABLES */
        table.data-table { 
          width: 100%; 
          border-collapse: collapse; 
          margin-bottom: 6px;
          font-size: 8pt;
        }
        table.data-table th { 
          background: #f1f5f9; 
          color: #1e293b; 
          padding: 5px 6px; 
          text-align: left; 
          font-weight: 700;
          border: 1px solid #cbd5e1;
          font-size: 8pt;
          text-transform: uppercase;
          letter-spacing: 0.2px;
        }
        table.data-table td { 
          padding: 4px 6px; 
          border: 1px solid #e2e8f0;
          vertical-align: top;
        }
        table.data-table tr { page-break-inside: avoid; }
        table.data-table tbody tr:nth-child(even) { background: #fafafa; }

        /* BADGES & PILLS */
        .badge {
          display: inline-block;
          padding: 1px 5px;
          border-radius: 3px;
          font-size: 7.5pt;
          font-weight: 500;
          line-height: 1.3;
        }
        .badge-med { background: #e0f2fe; color: #0369a1; border: 1px solid #bae6fd; margin-right: 3px; }
        .badge-complaint { background: #f1f5f9; color: #334155; border: 1px solid #e2e8f0; margin: 1px 2px; }
        .status-completed { background: #dcfce7; color: #15803d; font-weight: 600; border: 1px solid #bbf7d0; }
        .status-inprogress { background: #e0f2fe; color: #0369a1; font-weight: 600; border: 1px solid #bae6fd; }
        .status-pending { background: #fef9c3; color: #a16207; font-weight: 600; border: 1px solid #fde047; }

        /* FOOTER */
        .footer { 
          text-align: center; 
          padding-top: 6px; 
          border-top: 1px solid #cbd5e1;
          font-size: 7.5pt;
          color: #64748b;
          margin-top: 12px;
          page-break-inside: avoid;
        }
      </style>
    </head>
    <body>
      <div class="report-container">
        <!-- LETTERHEAD -->
        <div class="letterhead">
          <div class="header-left">
            ${data.clinicLogo ? `<img src="${data.clinicLogo}" class="clinic-logo-img" alt="Clinic Logo" />` : ''}
            <h1 class="clinic-title">${clinicName}</h1>
            ${clinicAddressStr ? `<p class="clinic-sub">${clinicAddressStr}</p>` : ''}
          </div>
          <div class="header-right">
            ${(data.atidiLogo || data.logo) ? `<img src="${data.atidiLogo || data.logo}" class="atidi-logo-img" alt="ATIDI Logo" />` : ''}
            <span class="atidi-brand-name">ATIDI NRI CARE</span>
          </div>
        </div>

        <!-- TITLE BAR -->
        <div class="title-banner">
          <h2>Patient Medical Summary</h2>
          <div class="meta">
            ${(() => {
              if (data.readable_appointment_codes && data.readable_appointment_codes.length > 1) {
                return `<strong>Appointments:</strong> ${data.readable_appointment_codes.join(', ')} &nbsp;|&nbsp; `;
              } else if (data.readable_appointment_codes && data.readable_appointment_codes.length === 1) {
                return `<strong>Appointment ID:</strong> ${data.readable_appointment_codes[0]} &nbsp;|&nbsp; `;
              } else if (Array.isArray(data.appointment_id)) {
                return `<strong>Appointments:</strong> #${data.appointment_id.join(', #')} &nbsp;|&nbsp; `;
              } else if (data.appointment_id) {
                return `<strong>Appointment ID:</strong> #${data.appointment_id} &nbsp;|&nbsp; `;
              }
              return '';
            })()}
            <strong>Date:</strong> ${todayStr}
          </div>
        </div>

        <!-- PATIENT & VISIT INFORMATION -->
        <table class="summary-card">
          <tr>
            <td class="summary-label">Patient Name</td>
            <td class="summary-val"><strong>${patient.full_name || 'N/A'}</strong></td>
            <td class="summary-label">Attending Doctor</td>
            <td class="summary-val"><strong>${attendingDoctor}</strong></td>
          </tr>
          <tr>
            <td class="summary-label">Gender / DOB</td>
            <td class="summary-val">${patient.gender ? (patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1)) : 'N/A'}${patient.dob ? ` (${patient.dob})` : ''}</td>
            <td class="summary-label">Clinic / Branch</td>
            <td class="summary-val">${clinicName}</td>
          </tr>
          <tr>
            <td class="summary-label">Contact</td>
            <td class="summary-val">${contactStr}</td>
            <td class="summary-label">Report Date</td>
            <td class="summary-val">${todayStr}</td>
          </tr>
          <tr>
            <td class="summary-label">Medical History</td>
            <td class="summary-val" colspan="3">${medicalHistoryHTML}</td>
          </tr>
        </table>

        <!-- CLINICAL EXAMINATIONS -->
        ${examinationsList.length > 0 ? `
          <div class="section">
            <div class="section-header">Clinical Examinations</div>
            <table class="data-table">
              <thead>
                <tr>
                  <th style="width: 14%;">Date</th>
                  <th style="width: 32%;">Chief Complaints</th>
                  <th style="width: 34%;">Diagnosis & Findings</th>
                  <th style="width: 20%;">Teeth Involved</th>
                </tr>
              </thead>
              <tbody>
                ${examRowsHTML}
              </tbody>
            </table>
          </div>
        ` : ''}

        <!-- TREATMENTS -->
        ${advisedTreatments.length > 0 || currentTreatments.length > 0 ? `
          <div class="section">
            <div class="section-header">Treatments & Procedures</div>

            ${advisedTreatments.length > 0 ? `
              <div class="sub-header">Advised Treatments</div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 35%;">Treatment / Procedure</th>
                    <th style="width: 25%;">Diagnosis</th>
                    <th style="width: 15%;">Teeth</th>
                    <th style="width: 12%;">Amount</th>
                    <th style="width: 13%;">Date</th>
                  </tr>
                </thead>
                <tbody>
                  ${advisedTreatments.map(t => `
                    <tr>
                      <td>
                        <strong>${t.treatment_name || t.treatment_type_name || 'N/A'}</strong>
                        ${t.doctor_data?.full_name && t.doctor_data.full_name !== attendingDoctor ? `<div style="font-size: 7.5pt; color: #64748b;">Dr. ${t.doctor_data.full_name}</div>` : ''}
                      </td>
                      <td>${t.diagnosis_data?.map(d => d.diagnosis_name).join(', ') || '-'}</td>
                      <td>${formatTeeth(t.tooth_id)}</td>
                      <td>₹${Number(t.amount || 0).toLocaleString('en-IN')}</td>
                      <td>${t.created_at || '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : ''}

            ${currentTreatments.length > 0 ? `
              <div class="sub-header">Current Treatments</div>
              <table class="data-table">
                <thead>
                  <tr>
                    <th style="width: 30%;">Treatment / Procedure</th>
                    <th style="width: 22%;">Diagnosis</th>
                    <th style="width: 13%;">Teeth</th>
                    <th style="width: 12%;">Status</th>
                    <th style="width: 11%;">Amount</th>
                    <th style="width: 12%;">Date</th>
                  </tr>
                </thead>
                <tbody>
                  ${currentTreatments.map(t => `
                    <tr>
                      <td>
                        <strong>${t.treatment_name || t.treatment_type_name || 'N/A'}</strong>
                        ${t.doctor_data?.full_name && t.doctor_data.full_name !== attendingDoctor ? `<div style="font-size: 7.5pt; color: #64748b;">Dr. ${t.doctor_data.full_name}</div>` : ''}
                      </td>
                      <td>${t.diagnosis_data?.map(d => d.diagnosis_name).join(', ') || '-'}</td>
                      <td>${formatTeeth(t.tooth_id)}</td>
                      <td>
                        <span class="badge ${t.status === 'completed' ? 'status-completed' : t.status === 'inprogress' ? 'status-inprogress' : 'status-pending'}">
                          ${t.status === 'completed' ? 'Completed' : t.status === 'inprogress' ? 'In Progress' : t.status === 'planning' ? 'Planning' : (t.status || 'Discontinued')}
                        </span>
                      </td>
                      <td>₹${Number(t.amount || 0).toLocaleString('en-IN')}</td>
                      <td>${t.created_at || '-'}</td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            ` : ''}
          </div>
        ` : ''}

        <!-- MEDICATIONS (Rx) -->
        ${medicationsList.length > 0 ? `
          <div class="section">
            <div class="section-header">Prescribed Medications (Rx)</div>
            ${medicationsList.map(medGroup => `
              <div style="margin-bottom: 6px; page-break-inside: avoid;">
                <div style="font-size: 8pt; font-weight: 600; color: #334155; margin-bottom: 3px; display: flex; justify-content: space-between;">
                  <span>Course: ${medGroup.treatment_name || 'Prescription'}</span>
                  <span style="font-size: 7.5pt; color: #64748b;">${medGroup.created_at || ''}</span>
                </div>
                <table class="data-table">
                  <thead>
                    <tr>
                      <th style="width: 35%;">Medicine</th>
                      <th style="width: 30%;">Dosage & Intake Timing</th>
                      <th style="width: 20%;">Frequency</th>
                      <th style="width: 15%;">Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${medGroup.medications.map(med => `
                      <tr>
                        <td><strong>${med.medication_name}</strong></td>
                        <td>${med.dosage_intake_timing?.join(', ') || '-'}</td>
                        <td>${med.frequency || '-'}</td>
                        <td>${med.days ? `${med.days} Days` : '-'}</td>
                      </tr>
                    `).join('')}
                  </tbody>
                </table>
              </div>
            `).join('')}
          </div>
        ` : ''}

        <!-- FOOTER -->
        <div class="footer">
          <p>Generated on ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}</p>
        </div>
      </div>
    </body>
    </html>
  `;
}



const downloadReport = async (req, res,next) => {
  try {
    const { id } = req.body;

    if (!id) 
      return res.status(400).json({ success: false, message: "id is required" });

    //    Fetch file path from DB
    const [rows] = await db.query(
      "SELECT file_path FROM user_reports WHERE id = ?", 
      [id]
    );

    if (!rows.length) 
      return res.status(404).json({ success: false, message: "Report not found" });

    const filePath = rows[0].file_path;
    const fileURL = process.env.IMAGE_BASE_URL + filePath;

    //   Fetch file from S3
    let response;
    try {
      response = await axios.get(fileURL, { responseType: 'stream' });
    } catch (err) {
      if (err.response && err.response.status === 404) {
        return res.status(404).json({ 
          success: false, 
          message: "File not found in S3 bucket" 
        });
      } else {
        throw err;
      }
    }

    //     Set headers for download
    const fileName = path.basename(filePath);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.setHeader('Content-Type', response.headers['content-type'] || 'application/octet-stream');

    //   Stream file to client
    response.data.pipe(res);

  } catch (error) {
    console.error("Download error:", error);
    next(error);
    // res.status(500).json({ 
    //   success: false, 
    //   message: "Failed to download report", 
    //   error: error.message 
    // });
  }
};



module.exports = {
  getUserReports,
  updateTreatmentStatus,
  addfollowupvisits,
  deleteUserReport,
  getUserTreatments,
  adduserreports,
  getUserExaminations,
  getUserExaminationById,
  addTocurrentTreatment,
  addExtraTooth,
  getuserreportsdata,
  addUserTreatments,
  deleteusertreatment,
  addTreatmentMedications,
  updateTreatmentMedication,
  getMedicationById,
  getMedicationsByTreatmentId,
  deleteMedicationById,
  addUserMedicalHistory,
  deleteUserMedicalHistory,
  addUserExamination,
  getComplaints,
  examinatiostatus,
  deleteexaminatiostatus,
  getUserTreatmentsSimplified,
  uploadSingleImage,
  deleteProfileImage,
  addviewaccess,
  generatePatientReportAndSend,
  downloadReport,
  generateMedicationBillDirect,
};
