const db = require("../../db");
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const { formatLocalDate } = require("../../utils/timeChange");
const{sendEmail,
  sendTemplateEmail,
  sendSMS}  = require('../../utils/brevoService');
const { sendMsg91Otp } = require('../../utils/msg91');
const generateOTP = require('../../utils/otpGenerator');
const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");
const {generateMedicationReportHTML} = require('../../utils/invoiceHelper');
const { Country, State, City } = require('country-state-city');
require('dotenv').config();
function getUTCRangeForISTDate(dateStr) {
  const [year, month, day] = dateStr.split("-").map(Number);

  // IST start of day
  const istStart = new Date(year, month - 1, day, 0, 0, 0);
  const istEnd = new Date(year, month - 1, day, 23, 59, 59);

  const offsetMs = (5 * 60 + 30) * 60 * 1000;

  return {
    utcStart: new Date(istStart.getTime() - offsetMs),
    utcEnd: new Date(istEnd.getTime() - offsetMs),
  };
}


//Dashboard
const getUserHealthStats = async (req, res,next) => {
  const authUser = req.user;
  const user_id = authUser.id;

  
  try {
  
    const [[{ treatment_count }]] = await db.query(
      `SELECT COUNT(*) AS treatment_count 
       FROM user_treatments 
       WHERE user_id = ? AND delete_status = 0`,
      [user_id]
    );

 
    const [[{ upcoming_appointments }]] = await db.query(
      `
  SELECT COUNT(*) AS upcoming_appointments
  FROM appointments a
  LEFT JOIN appointments_reschedule ar
    ON a.status = 2 AND ar.appointment_id = a.id AND ar.status = 0 AND ar.delete_status = 0
  WHERE a.user_id = ?
    AND a.delete_status = 0
    AND (
      (a.status = 0 AND a.appointment_date >= CURDATE()) OR
      (a.status = 2 AND ar.rescheduled_date >= CURDATE())
    )
  `,
      [user_id]
    );


    const [[{ medication_count }]] = await db.query(
      `SELECT COUNT(tm.id) AS medication_count
       FROM treatment_medications tm
       INNER JOIN appointments a ON tm.appointment_id = a.id
       WHERE a.user_id = ?`,
      [user_id]
    );

    const [[getbillscount]] = await db.query(`SELECT COUNT(id) AS total_bills
                                    FROM bills 
                                    WHERE user_id=? AND status IN ('partially_paid','unpaid')`,[req.user.id]);
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      treatment_count,
      upcoming_appointments,
      medication_count,
      pending_bills: getbillscount.total_bills || 0,
    });
  } catch (error) {
    console.error("getUserHealthStats error:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    next(error);
  }
};
const getAllPatientAppointments = async (req, res,next) => {
  const authUser = req.user;
  const user_id = authUser.id;

  try {
         const now = new Date();
const curDate = now.toISOString().slice(0, 10);
const curTime = now.toTimeString().slice(0, 5);

   
    const [appointments] = await db.query(
      `
      SELECT 
        a.*,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS final_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS final_time_slot
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON a.status = 2 AND ar.appointment_id = a.id AND ar.status = 0 AND ar.delete_status = 0
      WHERE a.user_id = ? AND a.delete_status = 0 AND a.status IN (0,1,2,8)
      ORDER BY final_date ASC 
      `,
      [user_id]
    );

    const today = new Date().toISOString().split("T")[0];

    const upcoming_appointments = [];
    const recently_completed_appointments = [];

    for (const appt of appointments) {
      if (
        upcoming_appointments.length == 1 &&
        recently_completed_appointments.length === 2
      ) {
        break;
      }
      const appointment_date = appt.final_date;

      const [doctor] = await getDoctor({ doctor_id: appt.doctor_id });
      const branchResult = await getClinics({ id: appt.branch_id });
      const branch = branchResult ? branchResult[0] : null;

      const formattedDate = formatLocalDate(appointment_date);
      const isoApptDate =
        appointment_date instanceof Date
          ? `${appointment_date.getFullYear()}-${String(appointment_date.getMonth() + 1).padStart(2, "0")}-${String(appointment_date.getDate()).padStart(2, "0")}`
          : String(appointment_date || "").slice(0, 10);
      const formattedAppt = {
        id: appt.id,
        appointment_id: appt.appointment_id,
        appointment_date: formattedDate,
        appointment_time_slot: appt.final_time_slot,
        reason_to_visit: appt.reason_to_visit,
        status: appt.status,
        checked_in_status: appt.checked_in_status,
        cancelled_by: appt.cancelled_by,
        doctor,
        branch,
      };

      if (
        isoApptDate >= today &&
        appt.status !== 3 &&
        appt.status !== 5 &&
        (appt.checked_in_status ?? 0) === 0 &&
        upcoming_appointments.length < 1
      ) {
        upcoming_appointments.push(formattedAppt);
      } else if (
        (appt.status === 1 ||
          appt.status === 4 ||
          appt.status === 3 ||
          appt.status === 5) &&
        recently_completed_appointments.length < 2
      ) {
        recently_completed_appointments.push(formattedAppt);
      }
    }

   
    const [updateMedications] = await db.query(
      `
          UPDATE treatment_medications tm
          INNER JOIN appointments a ON tm.appointment_id = a.id
          SET tm.status = 1
          WHERE DATE_ADD(tm.created_at, INTERVAL tm.days DAY) < NOW()
            AND a.user_id = ?
          `,
      [user_id]
    );
    const [activeMedications] = await db.query(
      `
      SELECT tm.*, a.appointment_date, a.doctor_id, a.branch_id
      FROM treatment_medications tm
      INNER JOIN appointments a ON tm.appointment_id = a.id
      WHERE a.user_id = ? 
      ORDER BY a.appointment_date DESC LIMIT 2
      `,
      [user_id]
    );

    const active_medications = [];

    for (const med of activeMedications) {
      const doctor = await getDoctor({ doctor_id: med.doctor_id });
      const branchResult = await getClinics({ id: med.branch_id });
      const branch = branchResult ? branchResult[0] : null;

      active_medications.push({
        id: med.id,
        treatment_id: med.treatment_id,
        medication_name: med.medication_name,
        dosage_intake_timing: JSON.parse(med.dosage_intake_timing),
        frequency: med.frequency,
        dosage_quantity: med.dosage_quantity,
        days: med.days,
        price: med.price,
        notes: med.notes,
        appointment_date: med.appointment_date,
        doctor: {
          doctor_id: doctor[0].doctor_id,
          doctor_name: doctor[0].full_name,
          designation: doctor[0].designation,
        },
        branch: {
          clinic_name: branch.clinic_name,
          clinic_location: branch.clinic_location,
        },
      });
    }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      upcoming_appointments,
      recently_completed_appointments,
      active_medications,
    });
  } catch (error) {
    console.error("Error in getAllPatientAppointments:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    next(error);
  }
};

//Appointments
const getallclinicsforfilter = async (req, res,next) => {
  const user_id=req.user.id;
  try{
       const [ clinics] = await db.query(`SELECT DISTINCT a.branch_id AS clinic_id,c.clinic_name FROM appointments a
           LEFT JOIN clinics c ON a.branch_id = c.id WHERE a.user_id=? ORDER BY c.clinic_name ASC `,[user_id]);
  
           return res.status(200).json({success:true,message:"Clinics fetched successfully",clinics:clinics});
  } catch (error) {
    console.error("Error fetching clinics:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
}
const getAllAppointments = async (req, res,next) => {
  const currentUser = req.user;
  const {
    search = "",
    status,
    checked_in_status,
    doctor_id,
    date_range,
    clinic_id,
    limit = 10,
    offset=1,
  } = req.body;
 const offsett = (offset-1)*limit;
  try {
    const params = [];
    let baseCondition = "a.delete_status = 0";

   
    if (currentUser.role_id === 7) {
      baseCondition += " AND a.user_id = ?";
      params.push(currentUser.id);
    }

  
    if (search && String(search).trim()) {
      baseCondition +=
        " AND (p.full_name LIKE ? OR p.email LIKE ? OR p.phone_number LIKE ? OR a.appointment_id LIKE ? OR c.clinic_name LIKE ? OR c.branch_name LIKE ? OR c.clinic_location LIKE ? OR c.clinic_state LIKE ? OR c.clinic_city LIKE ?)";
      const searchTerm = `%${String(search).trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm,searchTerm,searchTerm,searchTerm,searchTerm,searchTerm);
    }
    if (status !== null && status !== undefined && status !== "") {
      if (status == 0) {
        baseCondition += " AND a.status IN (?,?) ";
        params.push(status, 2);
      } else if (status == 1) {
        baseCondition += " AND a.status IN (?,?) ";
        params.push(status, 4);
      } else {
        baseCondition += " AND a.status IN (?) ";
        params.push(status);
      }
    }
    if (
      doctor_id !== null &&
      doctor_id !== undefined &&
      doctor_id !== "" &&
      currentUser.role_id !== 4
    ) {
      baseCondition += " AND a.doctor_id = ?";
      params.push(doctor_id);
    }
          const now = new Date();
const curDate = now.toISOString().slice(0, 10);
const curTime = now.toTimeString().slice(0, 5);

    let startDate, endDate;

    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      }else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today": {
            const todayStr = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate()
              )
            )
              .toISOString()
              .split("T")[0];
            startDate = endDate = todayStr;
            break;
          }
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            ); // Monday
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            ); // Sunday
            break;
          }
          case "next_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 8
              )
            ); // Next Monday
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            ); // Next Sunday
            break;
          }
          case "this_month": {
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          }
          case "last_month": {
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          }
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
      }

      if (startDate && endDate) {
        const start =
          typeof startDate === "string"
            ? startDate
            : startDate.toISOString().split("T")[0];
        const end =
          typeof endDate === "string"
            ? endDate
            : endDate.toISOString().split("T")[0];

        baseCondition += `  AND (
  IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
)`;
        params.push(start, end);
      }
    }
    if(clinic_id){
      baseCondition += " AND a.branch_id = ?";
      params.push(clinic_id);
    }

   
    let query = `
      SELECT 
    a.id,
    a.appointment_id,
    a.status,
    a.branch_id,
    a.checked_in_status,
    a.appointment_type,
    IFNULL(
  CASE 
    WHEN a.status IN (1,2,3,4,5) THEN ar.rescheduled_date 
    ELSE a.appointment_date
  END,
  a.appointment_date
) AS appointment_date,

IFNULL(
  CASE 
    WHEN a.status IN (2,3,4,5) THEN ar.rescheduled_time_slot
    ELSE a.appointment_time_slot
  END,
  a.appointment_time_slot
) AS appointment_time_slot,
    CASE
       WHEN a.status=2 THEN ar.res_unix 
       ELSE a.apt_unix 
     END AS unix,  
    a.reason_to_visit,
    a.user_id,
    a.doctor_id,
    a.branch_id
FROM appointments a
LEFT JOIN appointments_reschedule ar 
    ON ar.appointment_id = a.id 
   AND ar.status IN (0,1,3,5) 
    AND a.status IN(1,3,2,4,5)
   AND ar.delete_status = 0
LEFT JOIN users p 
    ON a.user_id = p.id
LEFT JOIN clinics c ON a.branch_id=c.id
WHERE ${baseCondition}
ORDER BY 
    CASE 
        WHEN a.status IN (0, 2) 
             AND (CASE WHEN a.status = 2 THEN ar.rescheduled_date ELSE a.appointment_date END) >= CURDATE()
        THEN 0
        ELSE 1
    END ASC,
    CASE 
        WHEN a.status IN (0, 2)
        THEN (CASE WHEN a.status = 2 THEN ar.rescheduled_date ELSE a.appointment_date END)
    END ASC,
    CASE 
        WHEN a.status NOT IN (0, 2)
        THEN (CASE WHEN a.status = 2 THEN ar.rescheduled_date ELSE a.appointment_date END)
    END DESC,
    CASE 
        WHEN a.status IN (0, 2)
        THEN a.appointment_time_slot
    END ASC,
    CASE 
        WHEN a.status NOT IN (0, 2)
        THEN a.appointment_time_slot
    END DESC`;
    const [[recordcount]] = await db.query(`
      SELECT 
    COUNT(a.id) AS record_count
   
FROM appointments a
LEFT JOIN appointments_reschedule ar 
    ON ar.appointment_id = a.id 
   AND ar.status IN (0,1,3,5) 
    AND a.status IN(3,2,4,5)
   AND ar.delete_status = 0
LEFT JOIN clinics c ON a.branch_id = c.id   
LEFT JOIN users p 
    ON a.user_id = p.id
WHERE ${baseCondition}
 `,params);
    
    if (limit) {
      query += ` LIMIT ?`;
      params.push(limit);
    }
    if(offset>0){
      query+= ` OFFSET ?`;
      params.push(offsett);
    }
    const [appointments] = await db.query(query, params);
    const nowUnix = Math.floor(Date.now() / 1000);
     if(appointments.length ===0){
      return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      page_count:recordcount.record_count?Math.ceil(recordcount.record_count/limit):0,
      data: [],
    });
    }

     const doctorIds = [...new Set(appointments.map(a => a.doctor_id))];
const userIds   = [...new Set(appointments.map(a => a.user_id))];
const branchIds = [...new Set(appointments.map(a => a.branch_id))];
const apptIds = [...new Set(appointments.map(a => a.id))];
const doctors = await getDoctor({doctor_id:doctorIds});
const users   = await getUsersByIds(userIds);
const clinics = await getClinics({id:branchIds});
const [allMedicalHistory] = await db.query(
          `SELECT mho.id,mho.name,umh.appointment_id
                                 FROM appointment_medicalhistory umh
                                 LEFT JOIN medical_history_options mho ON  mho.id=umh.medical_history 
                                 WHERE umh.appointment_id IN (?)  AND umh.delete_status=0`,
          [apptIds]
        );
const doctorMap = Object.fromEntries(doctors.map(d => [d.doctor_id, d]));
const userMap   = Object.fromEntries(users.map(u => [u.id, u]));
const clinicMap = Object.fromEntries(clinics.map(c => [c.id, c]));
const medHistoryMap = {};
allMedicalHistory.forEach(mh => {
  if (!medHistoryMap[mh.appointment_id]) {
    medHistoryMap[mh.appointment_id] = [];
  }
  medHistoryMap[mh.appointment_id].push({ id: mh.id, name: mh.name });
});


    const formattedAppointments = await Promise.all(
      appointments.map(async (appt) => {
        // const user = await getUsersByIds([appt.user_id]);
        // const doctor = await getDoctor({ doctor_id: appt.doctor_id });
        // const branch = await getClinics({ id: appt.branch_id });
        // const [MedicalHistory] = await db.query(
        //   `SELECT mho.id,mho.name 
        //                          FROM appointment_medicalhistory umh
        //                          LEFT JOIN medical_history_options mho ON  mho.id=umh.medical_history 
        //                          WHERE umh.appointment_id=? AND umh.delete_status=0`,
        //   [appt.id]
        // );
        let current_status = "";
        if (appt.status === 0 && appt.checked_in_status === 0) {
          current_status = 0; //scheduled
        }
        if (appt.status === 0 && appt.checked_in_status === 1) {
          current_status = 1; //checked_in
        }
        if (appt.status === 0 && appt.checked_in_status === 2) {
          current_status = 2; //engaged
        }
         if (appt.status === 0 && appt.checked_in_status === 3) {
          current_status = 9; //waiting
        }
        if (appt.status === 2 ) {
          current_status = 8; //rescheduled 
        }
        if (appt.status === 2 && appt.checked_in_status === 1) {
          current_status = 1; //rescheduled & checkd_in
        }
        if (appt.status === 2 && appt.checked_in_status === 2) {
          current_status = 4; //rescheduled & engaged
        }
        if (appt.status === 3) {
          current_status = 7;  //no show
        }
        if(appt.status===1 || appt.status===4){
          current_status=6; //completed
        }
        if (appt.status === 5) {
          current_status = 5; //cancelled
        }
        if (appt.status === 3) {
          current_status = 3; //no show
        }
        let follow_up_status = 0;
        if (appt.follow_up_status === 2) {
          follow_up_status = 1; //is_a_follow_up
        }
        let edit_status = 0;
        let appointmentUnix = appt.unix;

   
        if (appointmentUnix > 9999999999) {

          appointmentUnix = Math.floor(appointmentUnix / 1000);
          if (appointmentUnix - nowUnix <= 7200) {
            edit_status = 1;
          }
        }
        else {
          if (appt.unix && (appt.unix - nowUnix) <= 7200) {
            edit_status = 1;
          }
        }

        return {
          appointmentDetails: {
            id: appt.id,
            appointment_id: appt.appointment_id,
            branch_id: appt.branch_id,
            appointment_date: formatLocalDate(appt.appointment_date),
            appointment_time_slot: appt.appointment_time_slot,
            appointment_type: appt.appointment_type,
            reason_to_visit: appt.reason_to_visit,
            checked_in_status: current_status,
            follow_up_status: follow_up_status,
            edit_status: edit_status,
            // clinic_name:branch[0]?branch[0].clinic_name:null,
            // branch_name:branch[0]?branch[0].branch_name:null,
            clinic_name: [clinicMap[appt.branch_id]][0]?[clinicMap[appt.branch_id]][0].clinic_name:null,
            branch_name: [clinicMap[appt.branch_id]][0]?[clinicMap[appt.branch_id]][0].branch_name:null,
          },
          // user,
          // doctor,
          // branch,
          // MedicalHistory,
          user: [userMap[appt.user_id]] || null,
      doctor: [doctorMap[appt.doctor_id]] || null,
      branch: [clinicMap[appt.branch_id]] || null,
          MedicalHistory:medHistoryMap[appt.id] || [],
        };
      })
    );

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      page_count:recordcount.record_count?Math.ceil(recordcount.record_count/limit):0,
      data: formattedAppointments,
    });
  } catch (error) {
    console.error("Error fetching appointments:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getDoctorsforPatient = async (req, res,next) => {

  try {
    const currentUser = req.user;
    const { name, email, phone_number, clinic_name, branch_id } =
      req.body || {};

  
    if (!branch_id) {
      return res
        .status(200)
        .json({ success: true, message: "No branches found" });
    }

    // Build dynamic filters
    let filterClause = "";
    const filterParams = [];

    if (name?.trim()) {
      filterClause += ` AND u.full_name LIKE ?`;
      filterParams.push(`%${name.trim()}%`);
    }
    if (email?.trim()) {
      filterClause += ` AND u.email LIKE ?`;
      filterParams.push(`%${email.trim()}%`);
    }
    if (phone_number?.trim()) {
      filterClause += ` AND u.phone_number LIKE ?`;
      filterParams.push(`%${phone_number.trim()}%`);
    }

    const includeClinicName = clinic_name?.trim() ? true : false;

    if (includeClinicName) {
      filterClause += ` AND c.clinic_name LIKE ?`;
      filterParams.push(`%${clinic_name.trim()}%`);
    }

    const [doctors] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.designation,
        d.branch_id,
        u.id AS user_id,
        u.full_name,
        u.email,
        u.phone_number,
        u.status
        ${includeClinicName ? ", c.clinic_name" : ""}
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      ${includeClinicName ? "JOIN clinics c ON d.branch_id = c.id" : ""}
      WHERE d.branch_id IN (?) AND u.role_id = 4 AND u.delete_status = 0 AND u.status=0
      ${filterClause}
      ORDER BY u.full_name ASC
      `,
      [branch_id, ...filterParams]
    );

    const result = doctors.map((doc) => {
      const doctor = {
        doctor_id: doc.doctor_id,
        user_id: doc.user_id,
        full_name: doc.full_name,
        email: doc.email,
        phone_number: doc.phone_number,
        designation: doc.designation,
        status: doc.status,
      };

      if (includeClinicName) {
        doctor.clinic_name = doc.clinic_name || "";
      }

      return doctor;
    });
    const [[doctors_visible_status]] = await db.query(`SELECT id,doctors_apt_show FROM clinics WHERE id=?`,[branch_id]);
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      doctors_visible_status:doctors_visible_status.doctors_apt_show,
      doctors: result,
    });
  } catch (error) {
    console.error("Error in getDoctors:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  } 
};

//Examinations
// const getUserExaminations = async (req, res) => {
//   const authUser = req.user;
//   const user_id = authUser.id;

//   try {
//     // Ensure user is a patient
//     const [userRows] = await db.query(
//       `SELECT id FROM users WHERE id = ? AND role_id = 7`,
//       [user_id]
//     );
//     if (userRows.length === 0) {
//       return res
//         .status(404)
//         .json({ success: false, message: "User not found or not a patient." });
//     }

//     // Get all active examinations of the user (no appointment_id or branch filter)
//     const [rawExaminations] = await db.query(
//       `
//       SELECT ue.*, mho.name AS medical_history_name,dt.diagnosis_name,a.appointment_id AS apt_id
//       FROM user_examinations ue
//       LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
//       LEFT JOIN diagnosis_type dt on ue.diagnosis_id = dt.id
//       LEFT JOIN appointments a on ue.appointment_id = a.id
//       WHERE ue.user_id = ? AND ue.delete_status = 0
//       ORDER BY ue.created_at DESC
//     `,
//       [user_id]
//     );

//     const enriched = await Promise.all(
//       rawExaminations.map(async (exam) => {
//         // Get doctor
//         const [[doctor]] = await db.query(
//           `
//         SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
//         FROM users u 
//         LEFT JOIN doctors d ON u.id = d.user_id 
//         WHERE d.id = ?
//       `,
//           [exam.doctor_id]
//         );

//         // Get clinic/branch
//         const [[branch]] = await db.query(
//           `
//         SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
//                email AS clinic_email, mobile_number AS clinic_phone_number, person_name
//         FROM clinics WHERE id = ?
//       `,
//           [exam.branch_id]
//         );

//         // Parse and fetch complaint data
//         let complaintData = [];
//         try {
//           const complaintIds = JSON.parse(exam.complaint_id || "[]");
//           if (Array.isArray(complaintIds) && complaintIds.length > 0) {
//             const placeholders = complaintIds.map(() => "?").join(", ");
//             const [complaints] = await db.query(
//               `SELECT id, chief_name FROM chief_complaints WHERE id IN (${placeholders})`,
//               complaintIds
//             );
//             complaintData = complaints;
//           }
//         } catch (err) {
//           console.error("Invalid complaint_id format:", exam.complaint_id);
//         }

//         return {
//           id: exam.id,
//           user_id: exam.user_id,
//           examination_id: exam.examination_id,
//           doctor_id: exam.doctor_id,
//           appointment_id: exam.appointment_id,
//           apt_id: exam.apt_id,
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
//       message: "data feteched successfully",
//       user_examinations: enriched,
//     });
//   } catch (error) {
//     console.error("getUserExaminations error:", error);
//     res.status(500).json({ success: false, message: "Internal server error." });
//   }
// };

const getUserExaminations = async (req, res,next) => {
  const authUser = req.user;
  const user_id = authUser.id;
  const date = req.body?.date;
  try {
    // Ensure user is a patient
    const [userRows] = await db.query(
      `SELECT id FROM users WHERE id = ? AND role_id = 7`,
      [user_id]
    );
    if (userRows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found or not a patient." });
    }
   
    let params = [user_id];
    let examquery= `SELECT ue.*, mho.name AS medical_history_name,dt.diagnosis_name,a.appointment_id AS apt_id
      FROM user_examinations ue
      LEFT JOIN medical_history_options mho ON ue.medical_history_id = mho.id
      LEFT JOIN diagnosis_type dt on ue.diagnosis_id = dt.id
      LEFT JOIN appointments a on ue.appointment_id = a.id
      WHERE ue.user_id = ? AND ue.delete_status = 0 `
      if(date){
         examquery+=` AND ue.created_at BETWEEN ? AND ?  `
          const { utcStart, utcEnd } = getUTCRangeForISTDate(date);
          params.push(utcStart, utcEnd);
        }
      examquery+=` ORDER BY ue.created_at DESC`
    // Get all active examinations of the user (no appointment_id or branch filter)
    const [rawExaminations] = await db.query(examquery,params);

    const enriched = await Promise.all(
      rawExaminations.map(async (exam) => {
        // Get doctor
        const [[doctor]] = await db.query(
          `
        SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
        FROM users u 
        LEFT JOIN doctors d ON u.id = d.user_id 
        WHERE d.id = ?
      `,
          [exam.doctor_id]
        );

        // Get clinic/branch
        const [[branch]] = await db.query(
          `
        SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state, clinic_country,
               email AS clinic_email, mobile_number AS clinic_phone_number, person_name
        FROM clinics WHERE id = ?
      `,
          [exam.branch_id]
        );

        // Parse and fetch complaint data
        let complaintData = [];
        try {
          const complaintIds = JSON.parse(exam.complaint_id || "[]");
          if (Array.isArray(complaintIds) && complaintIds.length > 0) {
            const placeholders = complaintIds.map(() => "?").join(", ");
            const [complaints] = await db.query(
              `SELECT id, chief_name FROM chief_complaints WHERE id IN (${placeholders})`,
              complaintIds
            );
            complaintData = complaints;
          }
        } catch (err) {
          console.error("Invalid complaint_id format:", exam.complaint_id);
        }
        //         // mappings (tooth_id + diagnosis_id)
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
  diagnosisData = diagRows;
}

          mappings.push({
            tooth_id: toothIds,
            diagnosis_id: diagIds,
            diagnosis_data: diagnosisData
          });
        }

        return {
          id: exam.id,
          user_id: exam.user_id,
          examination_id: exam.examination_id,
          doctor_id: exam.doctor_id,
          appointment_id: exam.appointment_id,
          apt_id: exam.apt_id,
          selection_type:exam.selection_type,
          diagnosis_id: exam.diagnosis_id,
          branch_id: exam.branch_id,
          tooth_id: exam.tooth_id,
          medical_history_id: exam.medical_history_id,
          complaint_id: exam.complaint_id,
          observation: exam.observation,
          status: exam.status,
          delete_status: exam.delete_status,
          created_at: formatLocalDate(exam.created_at),
          updated_at: exam.updated_at,
          examination_name: exam.examination_name,
          medical_history_name: exam.medical_history_name,
          diagnosis_name: exam.diagnosis_name,
          diagnosis_data:mappings,
          doctor_data: doctor || null,
          branch_data: branch || null,
          complaint_data: complaintData,
        };
      })
    );

    res.status(200).json({
      success: true,
      message: "data feteched successfully",
      user_examinations: enriched,
    });
  } catch (error) {
    console.error("getUserExaminations error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    next(error);
  }
};

//Treatments

const getUserTreatments1 = async (req, res,next) => {
  const authUser = req.user;
  const user_id = authUser.id;

  try {
    const getTreatments = async (type) => {
      const [treatments] = await db.query(
        `
        SELECT ut.*,
               tt.id AS treatment_type_id, 
               tt.treatment_name AS treatment_type_name,
               a.appointment_id AS apt_id,ue.examination_name,ue.tooth_id,ue.complaint_id
        FROM user_treatments ut
        LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
        LEFT JOIN user_examinations ue ON ue.id = ut.examination_id
        LEFT JOIN appointments a ON a.id=ut.appointment_id
        WHERE ut.user_id = ? AND ut.delete_status = 0 AND ut.type = ?
        ORDER BY ut.id DESC
      `,
        [user_id, type]
      );

      let complaintData = [];

      return await Promise.all(
        treatments.map(async (t) => {
          const [[doctor]] = await db.query(
            `
          SELECT u.full_name, u.email, u.phone_number, u.profile, d.designation, d.reg_no, d.bio
          FROM doctors d 
          LEFT JOIN users u ON d.user_id = u.id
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
          try {
            const complaintIds = JSON.parse(t.complaint_id || "[]");
            if (Array.isArray(complaintIds) && complaintIds.length > 0) {
              const placeholders = complaintIds.map(() => "?").join(", ");
              const [complaints] = await db.query(
                `SELECT id, chief_name FROM chief_complaints WHERE id IN (${placeholders})`,
                complaintIds
              );
              complaintData = complaints;
            }
          } catch (err) {
            console.error("Invalid complaint_id format:", exam.complaint_id);
          }
          return {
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
            treatment_type_id: t.treatment_type_id,
            treatment_type_name: t.treatment_type_name,
            examination_name: t.examination_name,
            tooth_id: t.tooth_id,
            appointment_id: t.apt_id,
            complaint_id: t.complaint_id,
            doctor_data: doctor || null,
            branch_data: branch || null,
            chief_complaints: complaintData,
          };
        })
      );
    };

    const advised = await getTreatments(0);
    const current = await getTreatments(1);

    res.status(200).json({
      success: true,
      message: "data feteched successfully",
      advised_treatments: advised,
      current_treatments: current,
    });
  } catch (error) {
    console.error("getUserTreatments error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    next(error);
  }
};
const getUserTreatments = async (req, res,next) => {
  const authUser = req.user;
  const user_id = authUser.id;

  try {
    const getTreatments = async (type) => {
      
      let date = req.body?.date;
      let tquery= `
        SELECT ut.*,
               tt.id AS treatment_type_id, 
               tt.treatment_name AS treatment_type_name,
               a.appointment_id AS apt_id,
               ue.examination_name, ue.tooth_id, ue.complaint_id
        FROM user_treatments ut
        LEFT JOIN clinic_treatment_types tt ON ut.treatment_type = tt.id
        LEFT JOIN user_examinations ue ON ue.id = ut.examination_id
        LEFT JOIN appointments a ON a.id=ut.appointment_id
        WHERE ut.user_id = ? AND ut.delete_status = 0 AND ut.type = ?
      `
      let params=[user_id, type];
      if(date){
         tquery+=` AND ut.created_at BETWEEN ? AND ?  `
          const { utcStart, utcEnd } = getUTCRangeForISTDate(date);
          params.push(utcStart, utcEnd);
        }
      const [treatments] = await db.query(tquery,params);

      if (treatments.length === 0) return [];

      // 2. Collect doctor_ids, branch_ids, complaint_ids
      const doctorIds = [...new Set(treatments.map(t => t.doctor_id).filter(Boolean))];
      const branchIds = [...new Set(treatments.map(t => t.branch_id).filter(Boolean))];
      const allComplaintIds = [
        ...new Set(
          treatments.flatMap(t => {
            try {
              return JSON.parse(t.complaint_id || "[]");
            } catch {
              return [];
            }
          })
        )
      ];

      // 3. Fetch doctors in bulk
      let doctorMap = {};
      if (doctorIds.length > 0) {
        const [doctors] = await db.query(
          `
          SELECT d.id, u.full_name, u.email, u.phone_number, u.profile,
                 d.designation, d.reg_no, d.bio
          FROM doctors d
          LEFT JOIN users u ON d.user_id = u.id
          WHERE d.id IN (?)
        `,
          [doctorIds]
        );
        doctorMap = Object.fromEntries(doctors.map(d => [d.id, d]));
      }

      // 4. Fetch branches in bulk
      let branchMap = {};
      if (branchIds.length > 0) {
        const [branches] = await db.query(
          `
          SELECT id AS clinic_id, clinic_name, clinic_logo, clinic_city, clinic_state,
                 clinic_country, email AS clinic_email, mobile_number AS clinic_phone_number, person_name
          FROM clinics WHERE id IN (?)
        `,
          [branchIds]
        );
        branchMap = Object.fromEntries(branches.map(b => [b.clinic_id, b]));
      }

      // 5. Fetch complaints in bulk
      let complaintMap = {};
      if (allComplaintIds.length > 0) {
        const [complaints] = await db.query(
          `SELECT id, chief_name FROM chief_complaints WHERE id IN (?)`,
          [allComplaintIds]
        );
        complaintMap = Object.fromEntries(complaints.map(c => [c.id, c]));
      }

      // 6. Build final response
      const finalData = await Promise.all(
  treatments.map(async (t) => {
    let complaintData = [];
    try {
      const ids = JSON.parse(t.complaint_id || "[]");
      if (Array.isArray(ids)) {
        complaintData = ids.map(cid => complaintMap[cid]).filter(Boolean);
      }
    } catch {
      complaintData = [];
    }

    let diagnosisData = [];
    if (t.diagnosis_id !== null && t.diagnosis_id.length > 0) {
      const ids = Array.isArray(t.diagnosis_id)
        ? t.diagnosis_id
        : JSON.parse(t.diagnosis_id || "[]");
      if (ids.length > 0) {
        const placeholders = ids.map(() => "?").join(", ");
        const [diagRows] = await db.query(
          `SELECT id, diagnosis_name
           FROM clinic_diagnosis_type
           WHERE id IN (${placeholders})`,
          ids
        );
        diagnosisData = diagRows;
      }
    }

    return {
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
      appointment_id: t.apt_id,
      type: t.type,
      treatment_type_id: t.treatment_type_id,
      treatment_type_name: t.treatment_type_name,
      examination_name: t.examination_name,
      tooth_id: t.tooth_id,
      diagnosis_data: diagnosisData,
      complaint_id: t.complaint_id,
      doctor_data: doctorMap[t.doctor_id] || null,
      branch_data: branchMap[t.branch_id] || null,
      chief_complaints: complaintData,
    };
  })
);

return finalData;

    };

    // Run in parallel
    const [advised, current] = await Promise.all([
      getTreatments(0),
      getTreatments(1)
    ]);

    res.status(200).json({
      success: true,
      message: "data fetched successfully",
      advised_treatments: advised,
      current_treatments: current,
    });
  } catch (error) {
    console.error("getUserTreatments error:", error);
    // res.status(500).json({ success: false, message: "Internal server error." });
    next(error);
  }
};


//Medications
// const getAllMedicationsForUser = async (req, res,next) => {
//   const authUser = req.user;

//   if (authUser.role_id !== 7) {
//     return res.status(403).json({
//       success: false,
//       message: "Access denied. Only patients can access their medications.",
//     });
//   }

//   const user_id = authUser.id;

//   try {
//     const [rows] = await db.query(
//       `
//       SELECT 
//         tm.*, 
//         tm.frequency, 
//         a.appointment_id AS appointment_unique_id,
//         a.id AS appointment_id,
//         a.appointment_date,
//         a.doctor_id,
//         users.full_name AS doctor_name,
//         c.clinic_name,
//         c.branch_name,
//         ut.treatment_name
//       FROM treatment_medications tm
//       INNER JOIN appointments a ON tm.appointment_id = a.id AND a.user_id = ?
//       LEFT JOIN users u ON a.doctor_id = u.id
//       LEFT JOIN doctors d ON d.id = a.doctor_id
//       LEFT JOIN users ON d.user_id = users.id
//       LEFT JOIN clinics c ON a.branch_id = c.id
//       LEFT JOIN user_treatments ut ON tm.treatment_id = ut.id
//       ORDER BY a.appointment_date DESC, tm.created_at DESC
//     `,
//       [user_id]
//     );
//     // Group by appointment
//     const grouped = {};

//     for (const med of rows) {
//       // Parse dosage intake timing
//       try {
//         if (med.dosage_intake_timing) {
//           med.dosage_intake_timing = JSON.parse(med.dosage_intake_timing);
//         }
//       } catch (_) {
//         med.dosage_intake_timing = [];
//       }

//       const appointmentId = med.appointment_id;

//       if (!grouped[appointmentId]) {
//         grouped[appointmentId] = {
//           id: med.appointment_id,
//           appointment_id: med.appointment_unique_id,
//           doctor_id: med.doctor_id,
//           doctor_name: med.doctor_name || null,
//           appointment_date: formatLocalDate(med.appointment_date),
//           clinic_name: med.clinic_name,
//           branch_name: med.branch_name,
//           treatment_name: med.treatment_name,
//           medications: [],
//         };
//       }

//       // Remove duplicated appointment fields from medication object
//       const {
//         appointment_unique_id,
//         doctor_name,
//         appointment_date,
//         doctor_id,
//         appointment_id,
//         clinic_name,
//         branch_name,
//         ...cleanMed
//       } = med;

//       grouped[appointmentId].medications.push(cleanMed);
//     }

//     const result = Object.values(grouped);

//     return res.status(200).json({
//       success: true,
//       message: "data feteched successfully",
//       data: result,
//     });
//   } catch (error) {
//     console.error("Error fetching medications:", error);
//     // return res
//     //   .status(500)
//     //   .json({ success: false, message: "Internal server error" });
//     next(error);
//   }
// };
const getAllMedicationsForUser = async (req, res, next) => {
  const authUser = req.user;
 const date = req.body?.date;
  if (authUser.role_id !== 7) {
    return res.status(403).json({
      success: false,
      message: "Access denied. Only patients can access their medications.",
    });
  }

  const user_id = authUser.id;

  try {
    let tmquery= `SELECT 
        tm.*, 
        tm.frequency, 
        a.appointment_id AS appointment_unique_id,
        a.id AS appointment_id,
        a.appointment_date,
        a.doctor_id,
        users.full_name AS doctor_name,
        c.clinic_name,
        c.branch_name,
        COALESCE(
          ut.treatment_name, 
          tm.template_name, 
          (SELECT mt.title FROM medication_templates mt WHERE mt.medication_id = tm.medication_id LIMIT 1), 
          'Custom Prescription'
        ) AS treatment_name,
        c.medication_billing_status
      FROM treatment_medications tm
      INNER JOIN appointments a ON tm.appointment_id = a.id AND a.user_id = ?
      LEFT JOIN users u ON a.doctor_id = u.id
      LEFT JOIN doctors d ON d.id = a.doctor_id
      LEFT JOIN users ON d.user_id = users.id
      LEFT JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN user_treatments ut ON tm.treatment_id = ut.id `
     let params=[user_id];
     if(date){
         tmquery+=` WHERE tm.created_at BETWEEN ? AND ?  `
          const { utcStart, utcEnd } = getUTCRangeForISTDate(date);
          params.push(utcStart, utcEnd);
        }
    tmquery+=`ORDER BY a.appointment_date DESC, tm.created_at DESC`
    const [rows] = await db.query(tmquery,params);

    const grouped = {};

    for (const med of rows) {
      // Parse dosage timing JSON
      try {
        if (med.dosage_intake_timing && typeof med.dosage_intake_timing === "string") {
          med.dosage_intake_timing = JSON.parse(med.dosage_intake_timing);
        }
      } catch {
        med.dosage_intake_timing = [];
      }
      const created_at = formatLocalDate(med.created_at);

      const key = `${med.treatment_id}_${created_at}_${med.bill_generated_status}`;

      if (!grouped[key]) {
        grouped[key] = {
          id :med.appointment_id,
          treatment_id: med.treatment_id,
          treatment_name: med.treatment_name,
          clinic_name: med.clinic_name,
          branch_name: med.branch_name,
          appointment_id: med.appointment_unique_id,
          appointment_date: formatLocalDate(med.appointment_date),
          doctor_id: med.doctor_id,
          doctor_name: med.doctor_name || null,
          created_at:created_at,
          created : array = med.created_at.slice(0,10),
          bill_generated: med.bill_generated_status === 1 ? true : false,
          medications: [],
        };
      }

      grouped[key].medications.push({
        id: med.id,
        appointment_id: med.appointment_id,
        medication_id: med.medication_id,
        medication_name: med.medication_name,
        dosage_quantity: med.dosage_quantity,
        dosage_intake_timing: med.dosage_intake_timing,
        frequency: med.frequency,
        days: med.days,
        price: med.price,
        notes: med.notes,
        status: med.status,
        created_at: med.created_at,
        medication_billing_status: med.bill_generated_status,
      });
    }

    const result = Object.values(grouped);

    return res.status(200).json({
      success: true,
      message: "Medications fetched successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error fetching medications:", error);
    error.module = "medications";
    next(error);
  }
};

// const getAllMedicationsForUserbyId = async (req, res,next) => {
//   const authUser = req.user;
//   const { appointment_id } = req.body;
//   if (!appointment_id) {
//     return res
//       .status(400)
//       .json({ success: false, message: "appointment_id required" });
//   }
//   if (authUser.role_id !== 7) {
//     return res.status(403).json({
//       success: false,
//       message: "Access denied. Only patients can access their medications.",
//     });
//   }

//   const user_id = authUser.id;

//   try {
//     const [apts] = await db.query(`SELECT id FROM appointments WHERE user_id=? AND id=?`,[req.user.id,appointment_id]);
//     if(apts.length===0){
//       return res.status(200).json({ success: false, message: "appointment not found for this user" });
//     }
//     const [rows] = await db.query(
//       `
//       SELECT 
//         tm.*, 
//         tm.frequency,
//         a.appointment_id AS appointment_unique_id,
//         a.id AS appointment_id,
//         a.appointment_date,
//         a.doctor_id,
//         users.full_name AS doctor_name,
//         c.clinic_name,
//         c.branch_name,
//         c.clinic_logo,
//         c.clinic_location,
//         c.clinic_city,
//         c.clinic_state,
//         c.brief,
//         ut.treatment_name
//       FROM treatment_medications tm
//       INNER JOIN appointments a ON tm.appointment_id = a.id AND a.user_id = ?
//       LEFT JOIN users u ON a.doctor_id = u.id
//       LEFT JOIN doctors d ON d.id = a.doctor_id
//       LEFT JOIN users ON d.user_id = users.id
//       LEFT JOIN clinics c ON a.branch_id = c.id
//       LEFT JOIN user_treatments ut ON tm.treatment_id = ut.id
//       WHERE a.id=?
//       ORDER BY a.appointment_date DESC, tm.created_at DESC
//     `,
//       [user_id, appointment_id]
//     );
//     // Group by appointment
//     const grouped = {};

//     for (const med of rows) {
//       // Parse dosage intake timing
//       try {
//         if (med.dosage_intake_timing) {
//           med.dosage_intake_timing = JSON.parse(med.dosage_intake_timing);
//         }
//       } catch (_) {
//         med.dosage_intake_timing = [];
//       }

//       const appointmentId = med.appointment_id;

//       if (!grouped[appointmentId]) {
//         grouped[appointmentId] = {
//           id: med.appointment_id,
//           appointment_id: med.appointment_unique_id,
//           doctor_id: med.doctor_id,
//           doctor_name: med.doctor_name || null,
//           appointment_date: formatLocalDate(med.appointment_date),
//           clinic_name: med.clinic_name,
//           branch_name: med.branch_name,
//           clinic_logo:med.clinic_logo,
//           clinic_location:med.clinic_location,
//           clinic_description:med.brief,
//           clinic_city:med.clinic_city,
//           clinic_state:med.clinic_state,
//           treatment_name: med.treatment_name,
//           medications: [],
//         };
//       }

//       // Remove duplicated appointment fields from medication object
//       const {
//         appointment_unique_id,
//         doctor_name,
//         appointment_date,
//         doctor_id,
//         appointment_id,
//         clinic_name,
//         branch_name,
//         ...cleanMed
//       } = med;

//       grouped[appointmentId].medications.push(cleanMed);
//     }

//     const result = Object.values(grouped);

//     return res.status(200).json({
//       success: true,
//       message: "data feteched successfully",
//       data: result,
//     });
//   } catch (error) {
//     console.error("Error fetching medications:", error);
//     // return res
//     //   .status(500)
//     //   .json({ success: false, message: "Internal server error" });
//     next(error);
//   }
// };
//send medications email
const getAllMedicationsForUserbyId = async (req, res,next) => {
  const authUser = req.user;
  const { appointment_id,treatment_id,bill_generated_status,created_at } = req.body;
  if (
    !appointment_id ||
    bill_generated_status === null ||
    bill_generated_status === undefined ||
    !created_at ||
    treatment_id === null ||
    treatment_id === undefined ||
    treatment_id === ""
  ) {
    return res
      .status(400)
      .json({ success: false, message: "missing required feilds" });
  }
  if (authUser.role_id !== 7) {
    return res.status(403).json({
      success: false,
      message: "Access denied. Only patients can access their medications.",
    });
  }

  const user_id = authUser.id;

  try {
    const [apts] = await db.query(`SELECT id FROM appointments WHERE user_id=? AND id=?`,[req.user.id,appointment_id]);
    if(apts.length===0){
      return res.status(200).json({ success: false, message: "appointment not found for this user" });
    }
    const [rows] = await db.query(
      `
      SELECT 
        tm.*, 
        tm.frequency,
        a.appointment_id AS appointment_unique_id,
        a.id AS appointment_id,
        a.appointment_date,
        a.doctor_id,
        users.full_name AS doctor_name,
        c.clinic_name,
        c.branch_name,
        c.clinic_logo,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.brief,
        COALESCE(
          ut.treatment_name, 
          tm.template_name, 
          (SELECT mt.title FROM medication_templates mt WHERE mt.medication_id = tm.medication_id LIMIT 1), 
          'Custom Prescription'
        ) AS treatment_name
      FROM treatment_medications tm
      INNER JOIN appointments a ON tm.appointment_id = a.id AND a.user_id = ?
      LEFT JOIN users u ON a.doctor_id = u.id
      LEFT JOIN doctors d ON d.id = a.doctor_id
      LEFT JOIN users ON d.user_id = users.id
      LEFT JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN user_treatments ut ON tm.treatment_id = ut.id
      WHERE a.id=?  AND tm.treatment_id=? AND tm.bill_generated_status=? AND DATE(tm.created_at)=?
      ORDER BY a.appointment_date DESC, tm.created_at DESC
    `,
      [user_id, appointment_id,treatment_id,bill_generated_status,created_at]
    );
    // Group by appointment
    const grouped = {};

    for (const med of rows) {
      // Parse dosage intake timing
      try {
        if (med.dosage_intake_timing) {
          med.dosage_intake_timing = JSON.parse(med.dosage_intake_timing);
        }
      } catch (_) {
        med.dosage_intake_timing = [];
      }

      const appointmentId = med.appointment_id;

      if (!grouped[appointmentId]) {
        grouped[appointmentId] = {
          id: med.appointment_id,
          appointment_id: med.appointment_unique_id,
          doctor_id: med.doctor_id,
          doctor_name: med.doctor_name || null,
          appointment_date: formatLocalDate(med.appointment_date),
          clinic_name: med.clinic_name,
          branch_name: med.branch_name,
          clinic_logo:med.clinic_logo,
          clinic_location:med.clinic_location,
          clinic_description:med.brief,
          clinic_city:med.clinic_city,
          clinic_state:med.clinic_state,
          treatment_name: med.treatment_name,
          medications: [],
        };
      }

      // Remove duplicated appointment fields from medication object
      const {
        appointment_unique_id,
        doctor_name,
        appointment_date,
        doctor_id,
        appointment_id,
        clinic_name,
        branch_name,
        ...cleanMed
      } = med;

      grouped[appointmentId].medications.push(cleanMed);
    }

    const result = Object.values(grouped);

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: result,
    });
  } catch (error) {
    console.error("Error fetching medications:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    next(error);
  }
};
const sendAllMedicationsForUserbyId = async (req, res, next) => {
  const authUser = req.user;
  const { appointment_id, email, action ,treatment_id,bill_generated_status,created_at} = req.body; 
  // action: "preview" | "download" | "email"

  if (!appointment_id) return res.status(400).json({ success: false, message: "appointment_id required" });
  if (!email && action === "email") return res.status(400).json({ success: false, message: "email required" });
  if (
    !appointment_id ||
    bill_generated_status === null ||
    bill_generated_status === undefined ||
    !created_at ||
    treatment_id === null ||
    treatment_id === undefined ||
    treatment_id === ""
  ) {
    return res
      .status(400)
      .json({ success: false, message: "missing required feilds" });
  }
  if (authUser.role_id !== 7)
    return res.status(403).json({ success: false, message: "Access denied. Only patients can access their medications." });

  try {
    const [apts] = await db.query(`SELECT id FROM appointments WHERE user_id=? AND id=?`, [authUser.id, appointment_id]);
    if (!apts.length) return res.status(404).json({ success: false, message: "Appointment not found" });

    const [rows] = await db.query(
      `SELECT 
        tm.*,
        a.appointment_id AS appointment_unique_id,
        a.id AS appointment_id,
        a.appointment_date,
        users.full_name AS doctor_name,
        p.full_name AS patient_name,
        c.clinic_name,
        c.branch_name,
        c.clinic_logo,
        c.clinic_location,
        c.clinic_state,c.clinic_city,c.email,c.mobile_number,c.phone_country_code,c.clinic_zip_code,
        ut.treatment_name
      FROM treatment_medications tm
      INNER JOIN appointments a ON tm.appointment_id = a.id AND a.user_id = ?
      LEFT JOIN doctors d ON d.id = a.doctor_id
      LEFT JOIN users ON d.user_id = users.id
      LEFT JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN user_treatments ut ON tm.treatment_id = ut.id
      LEFT JOIN users p ON a.user_id = p.id
      WHERE a.id = ?  AND tm.treatment_id=? AND tm.bill_generated_status=? AND DATE(tm.created_at)=?
      ORDER BY a.appointment_date DESC, tm.created_at DESC`,
      [authUser.id, appointment_id,treatment_id,bill_generated_status,created_at]
    );
   
    if (!rows.length) return res.status(200).json({ success: false, message: "No medications found" });

    const appt = rows[0];
    
    const clinicDetails = {
      clinic_name: appt.clinic_name,
      clinic_location: appt.clinic_location,
      phone_number: appt.mobile_number, 
      phone_country_code:appt.phone_country_code,
      email: appt.email,
      letter_head: appt.clinic_logo,
      state:appt.clinic_state,
      city:appt.clinic_city,
      zip_code:appt.clinic_zip_code 
    };

   
    if(!["email","download","preview"].includes(action)){
        return res.status(200).json({success:false,message:"Invalid type"})
    }
    const pdfPath =await generateMedicationReportHTML({ medications: rows, appointment: appt, clinicDetails });

    

  
     if (action === "preview") {
          console.log("  Preview requested. PDF path:", pdfPath);
    
          if (!fs.existsSync(pdfPath)) {
            console.error("  PDF not found:", pdfPath);
            return res.status(404).send("PDF not found");
          }
    
          const stats = fs.statSync(pdfPath);
          console.log("  PDF size:", stats.size, "bytes");
    
          res.writeHead(200, {
            "Content-Type": "application/pdf",
            "Content-Disposition": `inline; filename=${appt.appointment_unique_id}.pdf`,
            "Content-Length": stats.size,
          });
    
          const stream = fs.createReadStream(pdfPath);
          stream.pipe(res);
    
          stream.on("end", () => {
            console.log("  PDF preview complete. Cleaning up...");
            setTimeout(() => fs.unlink(pdfPath, () => {}), 1000);
          });
    
          stream.on("error", (err) => {
            console.error("  PDF stream error:", err);
            if (!res.headersSent) res.status(500).end("Error streaming PDF");
          });
    
          return; 
        }else if (action === "download") {
      res.setHeader("Content-Type", "application/pdf");
            res.setHeader(
              "Content-Disposition",
              `attachment; filename=${appt.appointment_unique_id}.pdf`
            );
      
            const fileStream = fs.createReadStream(pdfPath);
            fileStream.pipe(res);
      
            fileStream.on("end", () => {
              console.log("  PDF download complete. Cleaning up...");
              fs.unlink(pdfPath, () => {});
            });
      
            return;
    } else if (action === "email") {
      const pdfData = fs.readFileSync(pdfPath);
      await sendEmail({
        to: email,
        subject: "Your Medication Report – ATIDI NRI CARE",
        htmlContent: `<p>Hello,</p>
        <p>Please find attached your <strong>Medication Report</strong>.
        </p>
        <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
        <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>`,
        attachments: [{ name: `medications_${appointment_id}.pdf`, content: pdfData.toString("base64") }],
      });
      return res.json({ success: true, message: "Medication report emailed successfully" });
    }else{
      return res.status(200).json({success:false,message:"Invalid type"})
    }
  } catch (err) {
    console.error("Error generating medication report:", err);
    next(err);
  }
};



const getallclinicStateslist = async (req, res,next) => {
  
  try {
    if(req.user?.role_id==7){

      const [rows] = await db.query(`
      SELECT DISTINCT clinic_state 
      FROM clinics 
      WHERE status=0 AND delete_status=0 AND clinic_state IS NOT NULL AND clinic_state != ''
      ORDER BY clinic_state ASC
    `);

   
    const states = rows.map(row => row.clinic_state);

    return res.status(200).json({
      success: true,
      data: states,
      message: "Unique clinic states fetched successfully",
    });

    }
     
    const [rows] = await db.query(`
      SELECT DISTINCT clinic_state 
      FROM clinics 
      WHERE delete_status=0 AND clinic_state IS NOT NULL AND clinic_state != ''
      ORDER BY clinic_state ASC
    `);

   
    const states = rows.map(row => row.clinic_state);

    return res.status(200).json({
      success: true,
      data: states,
      message: "Unique clinic states fetched successfully",
    });
  } catch (error) {
    console.error("Error fetching clinic states:", error);
    // return res.status(500).json({
    //   success: false,
    //   message: "Internal server error",
    // });
    next(error);
  }
};

const getCitiesByState = async (req, res, next) => {
  try {
    const country = req.body?.country;	
    const state = req.body?.state;
    if (!state) {
      return res.status(400).json({
        success: false,
        message: "State name is required in the request body",
      });
    }
    const roleFilter = [1, 6, 8].includes(req.user?.role_id) ? `AND delete_status=0` : `AND status=0 AND delete_status=0`;	
    let sql;
    let params;
    if (country) {
      sql = `SELECT DISTINCT clinic_city FROM clinics WHERE (clinic_country IS NULL OR clinic_country = '' OR LOWER(TRIM(clinic_country)) = LOWER(TRIM(?))) AND LOWER(TRIM(clinic_state)) = LOWER(TRIM(?)) AND clinic_city IS NOT NULL AND clinic_city != '' ${roleFilter} ORDER BY clinic_city ASC`;
      params = [country, state];
    } else {
      sql = `SELECT DISTINCT clinic_city FROM clinics WHERE LOWER(TRIM(clinic_state)) = LOWER(TRIM(?)) AND clinic_city IS NOT NULL AND clinic_city != '' ${roleFilter} ORDER BY clinic_city ASC`;
      params = [state];
    }
    const [rows] = await db.query(sql, params);
    let cities = rows.map(row => row.clinic_city);

    // If no clinic cities in DB yet (e.g. newly campaigned country), fall back to country-state-city library
    if (cities.length === 0) {
      let stateObj;
      let matchedCountryIso;
      if (country) {
        const countryObj = Country.getAllCountries().find(
          c => c.name.toLowerCase() === country.trim().toLowerCase()
        );
        if (countryObj) {
          matchedCountryIso = countryObj.isoCode;
          stateObj = State.getStatesOfCountry(countryObj.isoCode).find(
            s => s.name.toLowerCase() === state.trim().toLowerCase()
          );
        }
      } else {
        const indiaStates = State.getStatesOfCountry('IN');
        stateObj = indiaStates.find(s => s.name.toLowerCase() === state.trim().toLowerCase());
        if (stateObj) {
          matchedCountryIso = 'IN';
        } else {
          const allStates = State.getAllStates();
          stateObj = allStates.find(s => s.name.toLowerCase() === state.trim().toLowerCase());
          if (stateObj) {
            matchedCountryIso = stateObj.countryCode;
          }
        }
      }

      if (stateObj && matchedCountryIso) {
        cities = City.getCitiesOfState(matchedCountryIso, stateObj.isoCode).map(c => c.name);
      }
    }

    return res.status(200).json({
      success: true,
      data: cities,
      message: `Cities for state "${state}" fetched successfully`,
    });
  } catch (error) {
    console.error("Error fetching cities by state:", error);
    next(error);
  }
};

const getStatesByCountry = async (req, res,next) => {
  try {
    const country = req.body?.country;
    if (!country) {
      return res.status(400).json({
        success: false,
        message: "Country name is required in the request body",
      });
    }
	const roleFilter = [1, 6, 8].includes(req.user?.role_id) ? `AND delete_status=0` : `AND status=0 AND delete_status=0`;	
	const sql = `SELECT DISTINCT clinic_state FROM clinics WHERE LOWER(TRIM(clinic_country)) = LOWER(TRIM(?)) 
				AND clinic_state IS NOT NULL AND clinic_state != '' 
				${roleFilter} ORDER BY clinic_state ASC`;
	const [rows] = await db.query(sql, [country]);
    let states = rows.map(row => row.clinic_state);

    // If no clinic states in DB yet (e.g. newly campaigned country like Indonesia), fall back to country-state-city library
    if (states.length === 0) {
      const countryObj = Country.getAllCountries().find(
        c => c.name.toLowerCase() === country.trim().toLowerCase()
      );
      if (countryObj) {
        states = State.getStatesOfCountry(countryObj.isoCode).map(s => s.name);
      }
    }

	console.log("state list", states);
    return res.status(200).json({
      success: true,
      data: states,
      message: `States for the country "${country}" fetched successfully`,
    });
  } catch (error) {
    console.error("Error fetching states by country:", error);
    next(error);
  }
};

const getAllCountryList = async (req, res, next) => {
  try {
		const roleFilter = [1, 6, 8].includes(req.user?.role_id) ? `AND delete_status=0` : `AND status=0 AND delete_status=0`;	
		const sql = `SELECT DISTINCT clinic_country FROM clinics WHERE 
					clinic_country IS NOT NULL AND clinic_country != '' 
					${roleFilter} ORDER BY clinic_country ASC`;
		console.log("sql--", sql);			
	    const [rows] = await db.query(sql);
	    let countries = rows.map(row => row.clinic_country).filter(Boolean);

      countries.sort((a, b) => a.localeCompare(b));

	    return res.status(200).json({
	      success: true,
	      data: countries,
	      message: `All Country list fetched successfully`,
	    });
    }
	catch (error) {
    	console.error("Error fetching country list :", error);
		return res.status(500).json({
	      success: false,
	      data: [],
	      message: `All Country list fetching failed`,
	    });
  	}
};

const searchClinicSuggestions = async (req, res, next) => {
  try {
    let { search = '', limit = 10 } = req.body;

    if (!search.trim()) {
      return res.json({ success: true, suggestions: [] });
    }

    const normalized = search
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '');

    limit = Math.min(Number(limit) || 10, 10);

    const [rows] = await db.query(
      `
      SELECT id, clinic_name
      FROM clinics
      WHERE delete_status = 0
        AND status IN (0,1)
        AND clinic_name_normalized LIKE ?
      ORDER BY clinic_name ASC
      LIMIT ?
      `,
      [`${normalized}%`, limit]
    );


    res.json({ success: true, suggestions: rows });

  } catch (err) {
    next(err);
  }
};

module.exports = {
  getUserHealthStats,
  getAllPatientAppointments,
  getallclinicsforfilter,
  getAllAppointments,
  getDoctorsforPatient,
  getUserExaminations,
  getUserTreatments,
  getAllMedicationsForUser,
  getAllMedicationsForUserbyId,
  sendAllMedicationsForUserbyId,
  getStatesByCountry,
  getCitiesByState,
  getallclinicStateslist,
  sendAllMedicationsForUserbyId,
  searchClinicSuggestions,
  getAllCountryList
};

