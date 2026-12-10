const db = require("../../db");
const moment = require("moment");
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const {
  formatLocalDate,
  normalizeTimezone,
  getClinicDate,
  getClinicNow,
  calculateClinicDateRange,
} = require("../../utils/timeChange");
const {sendNotification} = require('../../utils/sendNotification');
const ExcelJS = require('exceljs');
const { UserPage } = require("twilio/lib/rest/conversations/v1/user");
const {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
} = require("../../utils/brevoService");
const {generateDoctorAppointmentsPDF } = require('../../utils/invoiceHelper');
const path = require("path");
const fs = require("fs");
const momentt = require("moment-timezone");
const { sendMsg91SMS } = require("../../utils/msg91");
//APPOINTMENT STATUS
// STATUS = 0 PENDING
// STATUS = 1 COMPLETED
// STATUS = 2 RESCHEDULED
// STATUS = 3 NOSHOW
// STATUS = 4 RESCHEDULED AND COMPLETED
// STATUS = 5 CANCELLED
function getAppointmentUnixTime(appointment_date, appointment_time_slot) {
  if (!appointment_date || !appointment_time_slot) {
    return null; // or you can return 0 or throw an error based on your need
  }

  // Extract start time (first part of time slot)
  const startTime = appointment_time_slot.split("-")[0]?.trim();
  if (!startTime) return null;

  const dateTimeString = `${appointment_date}T${startTime}:00`;
  const appointmentDate = new Date(dateTimeString);

  if (isNaN(appointmentDate.getTime())) {
    return null; // Handle invalid date
  }

  // Return Unix timestamp (milliseconds)
  return appointmentDate.getTime();
}
function getIndiaDate(timezone) {
  return getClinicDate(timezone || "Asia/Kolkata");
}
const formatPhone = (code, number) => {
  return `${(code || "+91").replace("+", "")}${number}`;
};
function formatTimeSlot(timeSlot) {
  if (!timeSlot) return "";

  const parts = timeSlot.split("-");
  if (parts.length !== 2) return timeSlot;

  const start = moment(parts[0].trim(), "HH:mm");
  const end = moment(parts[1].trim(), "HH:mm");

  if (!start.isValid() || !end.isValid()) return timeSlot;

  return `${start.format("hh:mm A")} - ${end.format("hh:mm A")}`;
}

const staffAppointmentRescheduleEmail = ({
  email,
  recipientName,
  patientName,
  appointmentId,
  originalDateTime,
  rescheduledDateTime,
  clinicName,
  doctorName,
  rescheduledBy,
}) => {
  return {
    to: email,
    subject: `Appointment Rescheduled - ${appointmentId} (${patientName}) – ATIDI NRI CARE`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px;">
        <h2 style="color: #0284c7; margin-top: 0;">Appointment Rescheduled</h2>
        <p>Hello <strong>${recipientName || "Team"}</strong>,</p>
        <p>An appointment has been rescheduled. Below are the updated details:</p>
        
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280; width: 40%;"><strong>Appointment ID:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; font-weight: bold; color: #111827;">${appointmentId}</td>
          </tr>
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Patient Name:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; font-weight: bold; color: #111827;">${patientName}</td>
          </tr>
          ${originalDateTime ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Original Date & Time:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280; text-decoration: line-through;">${originalDateTime}</td>
          </tr>` : ""}
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>New Rescheduled Date & Time:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #0284c7; font-weight: bold;">${rescheduledDateTime}</td>
          </tr>
          ${clinicName ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Clinic / Hospital:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${clinicName}</td>
          </tr>` : ""}
          ${doctorName ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Doctor:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${doctorName}</td>
          </tr>` : ""}
          ${rescheduledBy ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Rescheduled By:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #0284c7; font-weight: bold;">${rescheduledBy}</td>
          </tr>` : ""}
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Status:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #0284c7; font-weight: bold;">Rescheduled</td>
          </tr>
        </table>

        <p style="margin-top: 20px; color: #6b7280; font-size: 13px;">This is an automated notification from ATIDI NRI CARE portal.</p>
        <p style="margin-bottom: 0;">Regards,<br><strong>ATIDI NRI CARE Team</strong></p>
      </div>
    `
  };
};

const broadcastRescheduleNotificationsAndEmails = async ({
  incomingAppointmentId,
  appointmentId,
  patientUserId,
  patientName,
  patientEmail,
  originalDateTime,
  rescheduledDateTime,
  doctorId,
  branchId,
  rescheduledByName,
  emailData,
}) => {
  const notifi_body = `Appointment ${appointmentId} has been Re-scheduled. Date & Time: ${rescheduledDateTime}`;
  const emailedAddresses = new Set();

  // 1. Send Reschedule Email to Patient
  if (patientEmail && patientEmail.includes("@")) {
    emailedAddresses.add(patientEmail.toLowerCase().trim());
    try {
      if (emailData) await sendEmail(emailData);
    } catch (pEmailErr) {
      console.error("Error sending reschedule email to patient:", pEmailErr.message);
    }
  }

  // 2. In-App Notification to Patient
  if (patientUserId) {
    try {
      await sendNotification(patientUserId, "Appointment rescheduled", "Your " + notifi_body, incomingAppointmentId, "appointment", branchId);
    } catch (errNotif) {
      console.error(`Error sending reschedule notification to patient ${patientUserId}:`, errNotif.message);
    }
  }

  // Fetch Clinic Name
  let clinicName = "";
  if (branchId) {
    try {
      const [[c]] = await db.query(`SELECT clinic_name FROM clinics WHERE id = ?`, [branchId]);
      if (c) clinicName = c.clinic_name;
    } catch (cErr) {
      console.error("Error fetching clinic name for reschedule email:", cErr.message);
    }
  }

  // 3. Notify & Email Assigned Doctor
  let doctorName = "";
  if (doctorId) {
    try {
      const [[doc]] = await db.query(
        `SELECT d.user_id, u.full_name, u.email FROM doctors d JOIN users u ON u.id = d.user_id WHERE d.id = ?`,
        [doctorId]
      );
      if (doc) {
        doctorName = doc.full_name;
        if (doc.user_id) {
          try {
            await sendNotification(doc.user_id, "Appointment rescheduled", notifi_body, incomingAppointmentId, "appointment", branchId);
          } catch (errNotif) {
            console.error(`Error sending reschedule notification to doctor ${doc.user_id}:`, errNotif.message);
          }
        }
        if (doc.email && doc.email.includes("@") && !emailedAddresses.has(doc.email.toLowerCase().trim())) {
          emailedAddresses.add(doc.email.toLowerCase().trim());
          try {
            const docMail = staffAppointmentRescheduleEmail({
              email: doc.email.trim(),
              recipientName: doctorName,
              patientName,
              appointmentId,
              originalDateTime,
              rescheduledDateTime,
              clinicName,
              doctorName,
              rescheduledBy: rescheduledByName,
            });
            await sendEmail(docMail);
          } catch (dMailErr) {
            console.error(`Error sending reschedule email to doctor ${doc.email}:`, dMailErr.message);
          }
        }
      }
    } catch (dErr) {
      console.error("Error processing doctor for reschedule email:", dErr.message);
    }
  }

  // 4. Notify Receptionists (In-App Notification)
  if (branchId) {
    try {
      const [recepUsers] = await db.query(
        `SELECT u.id FROM receptionists r JOIN users u ON u.id = r.user_id WHERE r.branch_id = ? AND u.status = 0 AND u.delete_status = 0`,
        [branchId]
      );
      for (const r of recepUsers) {
        if (r.id) {
          try {
            await sendNotification(r.id, "Appointment rescheduled", notifi_body, incomingAppointmentId, "appointment", branchId);
          } catch (errNotif) {
            console.error(`Error sending reschedule notification to receptionist ${r.id}:`, errNotif.message);
          }
        }
      }
    } catch (rErr) {
      console.error("Error fetching receptionists for reschedule:", rErr.message);
    }
  }

  // 5. Notify & Email Clinic Admins
  if (branchId) {
    try {
      const [adminUsers] = await db.query(
        `SELECT u.id, u.email, u.full_name FROM clinic_admins ca 
         JOIN users u ON u.id = ca.user_id 
         WHERE (ca.branch_id = ? OR ca.clinic_id = ?) AND u.status = 0 AND u.delete_status = 0
         UNION
         SELECT u.id, u.email, u.full_name FROM clinics c
         JOIN clinics mc ON c.clinic_id = mc.branch_id
         JOIN clinic_admins ca ON mc.id = ca.branch_id
         JOIN users u ON u.id = ca.user_id
         WHERE c.id = ? AND u.status = 0 AND u.delete_status = 0`,
        [branchId, branchId, branchId]
      );
      for (const a of adminUsers) {
        if (a.id) {
          try {
            await sendNotification(a.id, "Appointment rescheduled", notifi_body, incomingAppointmentId, "appointment", branchId);
          } catch (errNotif) {
            console.error(`Error sending reschedule notification to clinic admin ${a.id}:`, errNotif.message);
          }
        }
        if (a.email && a.email.includes("@") && !emailedAddresses.has(a.email.toLowerCase().trim())) {
          emailedAddresses.add(a.email.toLowerCase().trim());
          try {
            const adminMail = staffAppointmentRescheduleEmail({
              email: a.email.trim(),
              recipientName: a.full_name,
              patientName,
              appointmentId,
              originalDateTime,
              rescheduledDateTime,
              clinicName,
              doctorName,
              rescheduledBy: rescheduledByName,
            });
            await sendEmail(adminMail);
          } catch (aMailErr) {
            console.error(`Error sending reschedule email to clinic admin ${a.email}:`, aMailErr.message);
          }
        }
      }
    } catch (aErr) {
      console.error("Error fetching clinic admins for reschedule:", aErr.message);
    }
  }

  // 6. Notify & Email Super Admin (role 1), Executive (role 6), Customer Care (role 8)
  try {
    const [staffUsers] = await db.query(
      `SELECT id, email, full_name, role_id FROM users WHERE role_id IN (1, 6, 8) AND status = 0 AND delete_status = 0`
    );
    for (const s of staffUsers) {
      if (s.id) {
        try {
          await sendNotification(s.id, "Appointment rescheduled", notifi_body, incomingAppointmentId, "appointment", branchId);
        } catch (errNotif) {
          console.error(`Error sending reschedule notification to staff ${s.id}:`, errNotif.message);
        }
      }
      if (s.email && s.email.includes("@") && !emailedAddresses.has(s.email.toLowerCase().trim())) {
        emailedAddresses.add(s.email.toLowerCase().trim());
        try {
          const staffMail = staffAppointmentRescheduleEmail({
            email: s.email.trim(),
            recipientName: s.full_name,
            patientName,
            appointmentId,
            originalDateTime,
            rescheduledDateTime,
            clinicName,
            doctorName,
            rescheduledBy: rescheduledByName,
          });
          await sendEmail(staffMail);
        } catch (sMailErr) {
          console.error(`Error sending reschedule email to staff user ${s.email}:`, sMailErr.message);
        }
      }
    }
  } catch (sErr) {
    console.error("Error fetching staff users for reschedule:", sErr.message);
  }
};

const addOrUpdateAppointment = async (req, res,next) => {
  const currentUser = req.user;
  let userIdToUse;
  let branchIdToUse;

  if (!currentUser) {
    return res.status(403).json({ message: "Unauthorized access" });
  }

  if (currentUser.role_id === 7) {
    userIdToUse = currentUser.id;
    branchIdToUse = req.body.branch_id;
  } else if ([1, 2, 3, 4, 5, 6, 8].includes(currentUser.role_id)) {
    userIdToUse = req.body.user_id;
    branchIdToUse = req.body.branch_id || currentUser.branch_id;
  } else {
    return res.status(403).json({ message: "Unauthorized role" });
  }

  const incomingAppointmentId = req.body.appointment_id;
  if (!branchIdToUse && !incomingAppointmentId) {
    return res.status(400).json({ success: false, message: "Clinic/Branch is required to book an appointment." });
  }

  let chief = [];
  const {
    // appointment_id already extracted
    doctor_id = null,
    appointment_date,
    appointment_time_slot,
    appointment_type,
    reason_to_visit,
    other_chief_complaints,
    other_medical_history,
    phone_number,
    email,
    treatment,
    status = 0,
    rescheduled_date: raw_rescheduled_date,
    rescheduled_time_slot: raw_rescheduled_time_slot,
    chief_complaints_id,
    follow_up_id,
  } = req.body;
  const rescheduled_date = raw_rescheduled_date || req.body.reschedule_date;
  const rescheduled_time_slot = raw_rescheduled_time_slot || req.body.reschedule_time_slot;
  let { medical_history } = req.body
  let connection;
  try {
   connection = await db.getConnection();
   if (!connection) throw new Error('Failed to get DB connection addorupdate appt');
  if (!branchIdToUse && incomingAppointmentId) {
    const [existingAppointmentss] = await connection.query(
      "SELECT branch_id FROM appointments WHERE id = ?",
      [incomingAppointmentId]
    );
    if (existingAppointmentss && existingAppointmentss.length > 0) {
      branchIdToUse = existingAppointmentss[0].branch_id;
    }
  }
  if (chief_complaints_id && Array.isArray(chief_complaints_id)) {
    chief = JSON.stringify(chief_complaints_id);
  } else {
    chief = chief_complaints_id;
  }

  
    await connection.beginTransaction();
    if (doctor_id) {
      const [doctorRows] = await connection.query(
        `SELECT doctor_id FROM doctors WHERE id = ? AND branch_id = ?`,
        [doctor_id, branchIdToUse]
      );

      if (doctorRows.length === 0) {
       if (connection)  await connection.rollback();
        return res
          .status(400)
          .json({
            success: false,
            message: "Doctor not found in the specified branch",
          });
      }
    }
    let finalAppointmentId = incomingAppointmentId;
    let emailData;
    if (status === 2) {
      if (!incomingAppointmentId) {
        if (connection) await connection.rollback();
        return res
          .status(400)
          .json({ message: "Missing appointment_id for rescheduling" });
      }
      
      const [existingAppointment] = await connection.query(
        "SELECT * FROM appointments WHERE id = ? AND delete_status=0",
        [incomingAppointmentId]
      );
        if (
        existingAppointment.length === 0 
      ) {
        if (connection) await connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment Not found or deleted" });
      }
      if (
        existingAppointment[0].check_in_status === 1 ||
        existingAppointment[0].check_in_status === 2
      ) {
        if (connection) await  connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment already checked in or engaged cannot reschedule" });
      }
      if (
        existingAppointment[0].status === 5
      ) {
        if (connection) await   connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment already cancelled cannot reschedule" });
      }
      const todaydate= getIndiaDate();
      
        
      const [existingReschedules] = await connection.query(
        "SELECT * FROM appointments_reschedule WHERE appointment_id = ? AND delete_status = 0 ORDER BY created_at DESC LIMIT 1",
        [incomingAppointmentId]
      );
      if (existingReschedules.length == 0) {
        if (
        existingAppointment[0].status === 3 && todaydate>existingAppointment[0].appointment_date
      ) {
        if (connection) await connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment cannot be rescheduled" });
      }
      }
      if (existingReschedules.length > 0) {
        if (
        existingAppointment[0].status === 3 && todaydate>existingReschedules[0].rescheduled_date
      ) {
        if (connection) await  connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment cannot be rescheduled" });
      }await connection.query(
          "UPDATE appointments_reschedule SET status = 2 WHERE id = ?",
          [existingReschedules[0].id]
        );
      }
      const [[getuser]] = await connection.query(`SELECT a.appointment_id,a.id,a.appointment_date,
                     a.appointment_time_slot,a.email,u.full_name,u.email AS user_email,a.user_id,a.branch_id
                     FROM appointments a 
                     LEFT JOIN users u ON a.user_id = u.id 
                     WHERE a.id=?`,[incomingAppointmentId]);
                    //  console.log(getuser);
         const userId = getuser.user_id;
         const email = getuser.email?getuser.email : getuser.user_email;  
         const userName = getuser.full_name;          
         const appointmentId = getuser.appointment_id;            
         const appointmentDateTime = formatLocalDate(getuser.appointment_date);            
         const appointment_time_slot =  convertTo12HourFormat(getuser.appointment_time_slot);         
         const updatedStatus = "Scheduled";            
         const rescheduledDateTime = formatLocalDate(rescheduled_date) + "," + convertTo12HourFormat(rescheduled_time_slot);
         
       emailData = appointmentStatusUpdateEmail({
      email,
      userName,
      appointmentId,
      appointmentDateTime,
      appointment_time_slot,
      rescheduledDateTime,
      updatedStatus
    });
    let response;
        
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
      AND a.user_id=? AND a.branch_id=? AND a.status IN(0,1,2,4) AND a.id NOT IN(?)`,
        [rescheduled_date,userId,getuser.branch_id,incomingAppointmentId]
      );
      if(getappointments.length >=1){
        if (connection) await connection.rollback();
        return res.status(200).json({success:false,message:"Cannot Reschedule appointment.Active appointment found for the clinic on the selected date "})
      }
      let resDoctorId = doctor_id
        // ? doctor_id
        // : existingAppointment[0].doctor_id;
      if (resDoctorId) {
        let checkslotsQuery = `SELECT 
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
        AND   IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) = ?
        AND  a.branch_id=? AND a.status IN(0,1,2,4)
        AND a.id != ?
        AND IFNULL(ar.doctor_id, a.doctor_id) = ?`;
        let checkSlotsParams = [rescheduled_date, rescheduled_time_slot, getuser.branch_id, incomingAppointmentId, resDoctorId];
        const [getappointmentsSlots] = await connection.query(checkslotsQuery, checkSlotsParams);
        // console.log("getappointmentsSlots",getappointmentsSlots)
        if (getappointmentsSlots.length >= 1) {
          if (connection) await connection.rollback();
          return res.status(200).json({ success: false, message: "Slot not Available.Please Try Another Slot" });
        }
      }
        await connection.query(
          "UPDATE appointments SET status = 2 , doctor_id=? WHERE id = ?",
          [resDoctorId || null,incomingAppointmentId]
        );
      

      let finalbranch_id = branchIdToUse
        ? branchIdToUse
        : existingAppointment[0].branch_id;
      const [rescheduledrecord] = await connection.query(
        `INSERT INTO appointments_reschedule
         (appointment_id, branch_id, user_id, doctor_id, status, rescheduled_date, rescheduled_time_slot)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
        [
          incomingAppointmentId,
          finalbranch_id,
          existingAppointment[0].user_id,
          resDoctorId || null,
          rescheduled_date,
          rescheduled_time_slot,
        ]
      );
      const [gettimings] = await connection.query(
        `SELECT * FROM appointments_reschedule WHERE id=?`,
        [rescheduledrecord.insertId]
      );
      const rescunix = getAppointmentUnixTime(
        gettimings[0].rescheduled_date,
        gettimings[0].rescheduled_time_slot
      );
      await connection.query(
        `UPDATE appointments_reschedule SET res_unix=? WHERE id=?`,
        [rescunix, rescheduledrecord.insertId]
      );

      if(existingAppointment[0].follow_up_status==2){

        await connection.query(`UPDATE followup SET follow_up_appointment_date=?,
          slot=? WHERE appointment_id=? AND status=0 AND appointment_status=4`,
        [rescheduled_date,rescheduled_time_slot,incomingAppointmentId]);
      }
      // connection.release();
      //  if(emailData) await sendEmail(emailData);
       let notification_body;
    
     notification_body = `Appointment ${appointmentId} has been Re-scheduled.
 Date & Time: ${rescheduledDateTime}`;
       (async () => {
         try {
           let rescheduledByName = req.user?.full_name || req.user?.name;
           if (!rescheduledByName && req.user?.id) {
             try {
               const [u] = await db.query("SELECT full_name FROM users WHERE id = ?", [req.user.id]);
               if (u[0]) rescheduledByName = u[0].full_name;
             } catch (uErr) {}
           }
           await broadcastRescheduleNotificationsAndEmails({
             incomingAppointmentId,
             appointmentId: appointmentId || incomingAppointmentId,
             patientUserId: userId,
             patientName: userName,
             patientEmail: email,
             originalDateTime: `${appointmentDateTime}, ${appointment_time_slot}`,
             rescheduledDateTime: `${formatLocalDate(rescheduled_date)}, ${convertTo12HourFormat(rescheduled_time_slot)}`,
             doctorId: resDoctorId,
             branchId: finalbranch_id,
             rescheduledByName: rescheduledByName || "Clinic Staff",
             emailData,
           });
         } catch (bgErr) {
           console.error("Background task error in reschedule broadcast:", bgErr);
         }
       })();
      await connection.commit();
      return res.status(200).json({
        success: true,
        message: "Appointment rescheduled successfully",
        // appointment_id already extracted
      });
    }
    if (incomingAppointmentId) {
      const [existingAppointment] = await connection.query(
        "SELECT user_id,appointment_id,appointment_type,follow_up_status,status FROM appointments WHERE id = ?",
        [incomingAppointmentId]
      );

      if (existingAppointment.length === 0) {
       if (connection)  await  connection.rollback();
        return res
          .status(200)
          .json({ message: "Appointment ID not found for update" });
      }
      let query = `UPDATE appointments SET `;
      let params = [];
      let fields = [];

      if (existingAppointment[0].status !== 2) {
        if (doctor_id) {
          fields.push(`doctor_id = ?`);
          params.push(doctor_id);
        }
        if (appointment_date) {
          fields.push(`appointment_date = ?`);
          params.push(appointment_date);
        }
        if (appointment_time_slot) {
          fields.push(`appointment_time_slot = ?`);
          params.push(appointment_time_slot);
        }
      }
      if (existingAppointment[0].status === 2) {
        const [getresc] = await connection.query(
          `SELECT * FROM appointments_reschedule WHERE appointment_id=? AND status=0`,
          [incomingAppointmentId]
        );
        if (getresc.length === 0) {
          if (connection) await connection.rollback();
          return res
            .status(200)
            .json({
              success: false,
              message: "this is not an active appointment to update",
            });
        }
        let rescQuery = `update appointments_reschedule SET `;
        let rescparams = [];
        if (doctor_id) {
          rescQuery += `doctor_id=? ,`;
          rescparams.push(doctor_id);
        }
        if (appointment_date) {
          rescQuery += `rescheduled_date = ?,`;
          rescparams.push(appointment_date);
        }
        if (appointment_time_slot) {
          rescQuery += `rescheduled_time_slot = ?,`;
          rescparams.push(appointment_time_slot);
        }
        rescQuery += `updated_at = NOW() WHERE id = ?`;
        rescparams.push(getresc[0].id);
        if (rescparams.length > 1) {
          await connection.query(rescQuery, rescparams);
          const [gettimes] = await connection.query(
            `SELECT * FROM appointments_reschedule WHERE id=?`,
            [getresc[0].id]
          );
          const unix = getAppointmentUnixTime(
            gettimes[0].rescheduled_date,
            gettimes[0].rescheduled_time_slot
          );
          await connection.query(
            `UPDATE appointments_reschedule SET res_unix=? WHERE id=?`,
            [unix, getresc[0].id]
          );
        }
      }
      if (appointment_type) {
        fields.push(`appointment_type = ?`);
        params.push(appointment_type);
      }
      if (reason_to_visit) {
        fields.push(`reason_to_visit = ?`);
        params.push(reason_to_visit);
      }
      if (treatment) {
        fields.push(`treatment = ?`);
        params.push(treatment);
      }
      if (chief) {
        fields.push(`chief_complaints = ?`);
        params.push(chief);
      }
      if (email) {
        fields.push(`email = ?`);
        params.push(email);
      }
      if (doctor_id) {
        fields.push(`doctor_id = ?`);
        params.push(doctor_id);
      }
      if (phone_number) {
        fields.push(`phone_number = ?`);
        params.push(phone_number);
      }
      if (other_chief_complaints) {
        fields.push(`other_chief_complaints =?`);
        params.push(other_chief_complaints);
      }
      if (other_medical_history) {
        fields.push(`other_medical_history =?`);
        params.push(other_medical_history);
        const [addmed] = await connection.query(`INSERT INTO medical_history_options
          (name,delete_status) VALUES(?,1)`,[other_medical_history]);
          const insert_id = addmed.insertId;
          medical_history.push(insert_id);
      }
      let follow_up_status = 0;
      if ( appointment_type &&  appointment_type === "Follow Up" && follow_up_id) {
        follow_up_status = 2;
        fields.push(`follow_up_status = ?`);
        params.push(follow_up_status);
      }
      // if (appointment_type && 
      //   appointment_type !== "follow_up" &&
      //   existingAppointment[0].follow_up_status === 2
      // ) {
      //   follow_up_status = 0;
      //   fields.push(`follow_up_status = ?`);
      //   params.push(follow_up_status);
      // }

      if (fields.length > 0) {
        query += fields.join(", ");
        query += ` WHERE id = ?`;
        params.push(incomingAppointmentId);

        await connection.query(query, params);
        const [gettimess] = await connection.query(
          `SELECT * FROM appointments WHERE id=?`,
          [incomingAppointmentId]
        );
        await connection.query(`SELECT a.id,a.follow_up_status,a.appointment_type,a.follow_up_status,
        IFNULL(a.appointment_date,ar.rescheduled_date) AS appointment_date,
        IFNULL(a.appointment_time_slot,ar.rescheduled_time_slot) AS time_slot
        FROM appointments a 
         LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id AND a.status IN(0,2) AND ar.status IN(0)
         WHERE a.id =?`,[incomingAppointmentId]);
        const unixx = getAppointmentUnixTime(
          gettimess[0].appointment_date,
          gettimess[0].appointment_time_slot
        );
        await connection.query(
          `UPDATE appointments SET apt_unix=? WHERE id=?`,
          [unixx, incomingAppointmentId]
        );

        if (gettimess[0].appointment_type && gettimess[0].appointment_type === "Follow Up" && follow_up_id && status !=2) {

          const [updateFollowUp] = await connection.query(
            `UPDATE followup SET appointment_date=?,slot=?, appointment_id =? WHERE id =?`,
            [gettimess[0].appointment_date,gettimess[0].appointment_time_slot,incomingAppointmentId, follow_up_id]
          );
          await connection.query(
            `UPDATE appointments SET follow_up_status=? WHERE id =?`,
            [0,incomingAppointmentId]
          );
        }
        if (gettimess[0].appointment_type && 
          gettimess[0].appointment_type !== "Follow Up" &&
          existingAppointment[0].follow_up_status === 2
        ) {
          const [updateFollowUpstatus] = await connection.query(
            `UPDATE followup SET appointment_id =NULL WHERE appointment_id =? AND status=0  AND appointment_status=4`,
            [incomingAppointmentId]
          );
        }
        let user_id = existingAppointment[0].user_id;
      }
      if (medical_history) {
        const result = await addUserMedicalHistory({
          // appointment_id already extracted
          medical_history,
        });
        await addMedicalHistory({
          user_id: existingAppointment[0].user_id,
          medical_history,
        });
      }
      const [[latestapt]] = await connection.query(`SELECT a.id,a.follow_up_status,
        IFNULL(ar.rescheduled_date,a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot,a.appointment_time_slot) AS time_slot
        FROM appointments a 
         LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id AND a.status IN(0,2) AND ar.status IN(0)
         WHERE a.id =?`,[incomingAppointmentId]);

         if(latestapt){
      if(latestapt.follow_up_status===2){
        await connection.query(`UPDATE followup SET follow_up_appointment_date=?,
          slot=? WHERE appointment_id=? AND status=0 AND appointment_status=4`,
        [latestapt.appointment_date,latestapt.time_slot,incomingAppointmentId]);
      }
    }
      await connection.commit();
      if (status && status === 2) {
        return res.status(200).json({
          success: true,
          message: "Appointment rescheduled and updated successfully",
          // appointment_id already extracted
        });
      }
      return res.status(200).json({
        success: true,
        message: "Appointment updated successfully",
        // appointment_id already extracted
      });
    } else {
      if (!userIdToUse) {
        if (connection) await connection.rollback();
        return res
          .status(400)
          .json({ message: "Missing user_id in request body." });
      }
      if (!appointment_date) {
        if (connection) await connection.rollback();
        return res.status(400).json({ message: "Missing required fields" });
      }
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
             AND a.user_id=? AND a.branch_id=? AND a.status IN(0,1,2,4)`,
        [appointment_date,userIdToUse,branchIdToUse]
      );
      if(getappointments.length >=1){
        if (connection) await connection.rollback();
        return res.status(200).json({success:false,message:"Cannot book new appointment.Active appointment found for the clinic on the selected date "})
      }
      if (doctor_id) {
        let checkslotsQuery = `SELECT 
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
        AND   IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) = ?
        AND  a.branch_id=? AND a.status IN(0,1,2,4)
        AND IFNULL(ar.doctor_id, a.doctor_id) = ?`;
        let checkSlotsParams = [appointment_date, appointment_time_slot, branchIdToUse, doctor_id];
        const [getappointmentsSlots] = await connection.query(checkslotsQuery, checkSlotsParams);

        if (getappointmentsSlots.length >= 1) {
          if (connection) await connection.rollback();
          return res.status(200).json({ success: false, message: "Slot not Available.Please Try Another Slot" });
        }
      }
      const [derivedClinic_Id] = await connection.query(
        `SELECT clinic_id,clinic_name,address,clinic_location FROM clinics WHERE id = ?`,
        [branchIdToUse]
      );

      const [mainclinc_id] = await connection.query(
        `SELECT  id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
        [derivedClinic_Id[0].clinic_id, derivedClinic_Id[0].clinic_id]
      );

      const clinic_id = mainclinc_id[0].id;

      // 1. Get prefix for appointment type
      const [[prefixRow]] = await connection.query(
        "SELECT prefix, suffix FROM prefix WHERE branch_id = ? AND type = ?",
        [branchIdToUse, "appointment"]
      );

      if (!prefixRow) {
        if (connection) await connection.rollback();
        return res.status(200).json({
          message: "Prefix not found please update prefix for appointment type",
        });
      }

      const appointmentPrefix = prefixRow.prefix; // e.g., 'APT'
      const suffix = prefixRow.suffix; // if you need it

      // 2. Generate unique appointment ID
      let isUnique = false;
      let finalAppointmentId;
      const year = moment().format("YYYY"); // or use a different format if needed

      while (!isUnique) {
        const randomNum = Math.floor(1000 + Math.random() * 9000); // 4-digit number
        finalAppointmentId = `${appointmentPrefix}-${suffix}-${randomNum}`;

        const [existingRows] = await connection.query(
          "SELECT appointment_id FROM appointments WHERE appointment_id = ? AND branch_id = ?",
          [finalAppointmentId, branchIdToUse]
        );

        if (existingRows.length === 0) isUnique = true;
      }

      let follow_up_status = 0;
      if (appointment_type === "Follow Up") {
        follow_up_status = 2;
      }

      const [addAppointment] = await connection.query(
        `INSERT INTO appointments 
         (appointment_id, clinic_id, branch_id, user_id, doctor_id, appointment_date, appointment_time_slot,phone_number,email, 
          appointment_type, reason_to_visit,other_chief_complaints,other_medical_history,treatment, chief_complaints, status,follow_up_status, delete_status )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,?,?, ?, ?,?,?,?,? ,0)`,
        [
          finalAppointmentId,
          clinic_id,
          branchIdToUse,
          userIdToUse,
          doctor_id || null,
          appointment_date,
          appointment_time_slot || null,
          phone_number || null,
          email || null,
          appointment_type || null,
          reason_to_visit || null,
          other_chief_complaints || null,
          other_medical_history || null,
          treatment || null,
          chief_complaints_id ? chief : null,
          status,
          follow_up_status,
        ]
      );
      const insert_id = addAppointment.insertId;
      const [newtimes] = await connection.query(
        `SELECT * FROM appointments WHERE id=?`,
        [insert_id]
      );
      const newunix = getAppointmentUnixTime(
        newtimes[0].appointment_date,
        newtimes[0].appointment_time_slot
      );
      await connection.query(`UPDATE appointments SET apt_unix=? WHERE id=?`, [
        newunix,
        insert_id,
      ]);

      if (appointment_type === "Follow Up" && follow_up_id) {
        const [updateFollowUp] = await connection.query(
          `UPDATE followup SET appointment_id =? WHERE id =?`,
          [insert_id, follow_up_id]
        );
      }
      if(other_medical_history){
      const [addmed] = await connection.query(`INSERT INTO medical_history_options
          (name,delete_status) VALUES(?,1)`,[other_medical_history]);
          const medInsertId = addmed.insertId;
          medical_history.push(medInsertId);
      }
      let user_id = userIdToUse;
      if (medical_history) {
        const result = await addUserMedicalHistory({
          appointment_id: insert_id,
          medical_history,
        });
        await addMedicalHistory({
          user_id: userIdToUse,
          medical_history,
        });
      }
      await connection.commit();
      const [[userdetails]] = await connection.query(`SELECT id,full_name,phone_number,phone_country_code FROM users WHERE id=?`,[user_id]);
const userName = userdetails.full_name;
const userPhoneNo = userdetails.phone_number;
const appointmentId = finalAppointmentId;
const hospitalName = derivedClinic_Id[0].clinic_name + (derivedClinic_Id[0].branch_name?","+derivedClinic_Id[0].branch_name : "");
const hospitalAddress = derivedClinic_Id[0].clinic_location;
const appointmentDate = appointment_date;
const time_slot = appointment_time_slot;
const [start, end] = formatTimeSlot(time_slot).split("-").map(s => s.trim());
//       const response = await sendEmail({
//   to: email, 
//   subject: "Your Appointment Has Been Scheduled – ATIDI NRIES CARE",
//   htmlContent: `
//     <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
//       <p>Hello <strong>${userName}</strong>,</p>

//       <p>Your appointment has been successfully created.</p>

//       <p><strong>Appointment Details:</strong></p>
//       <ul>
//         <li><strong>Appointment ID:</strong> ${appointmentId}</li>
//         <li><strong>Hospital Name:</strong> ${hospitalName}</li>
//         <li><strong>Hospital Address:</strong> ${hospitalAddress}</li>
//         <li><strong>Date:</strong> ${appointmentDate}</li>
//         <li><strong>Time:</strong> ${time_slot}</li>
//       </ul>

//       <p>
//          <strong>Support:</strong> 9999999999<br>
//          <strong>Email:</strong> support@atidinricare.com
//       </p>

//       <p>We look forward to serving you,<br>
//       <strong>Team ATIDI NRIES CARE PRIVATE LIMITED</strong></p>
//     </div>
//   `,
// });
// if (response.success) {
//       console.log(
//         "  Email sent successfully. Message ID:",
//         response.messageId
//       );
//     } else {
//       console.error("  Failed to send email:", response.error);
//     }
    let notify_ids = [ userIdToUse];
    if(doctor_id){
      const [[getid]] = await connection.query(`SELECT user_id FROM doctors WHERE id=?`,[doctor_id]);
      if (getid && getid.user_id) {
        notify_ids.push(getid.user_id);
      }
    }
    const [getsupIds] = await connection.query(`SELECT id,email,full_name FROM users WHERE role_id=1 AND delete_status=0 AND status=0`);
    const [getexecs] = await connection.query(`SELECT id,email,full_name FROM users WHERE role_id=6 AND delete_status=0 AND status=0`);
    const [getcus] = await connection.query(`SELECT id,email,full_name FROM users WHERE role_id=8 AND status=0 AND delete_status=0`);
    const [getrecep] = await connection.query(`SELECT u.id,u.full_name,u.email FROM receptionists r 
      JOIN users u ON u.id=r.user_id
      WHERE r.branch_id=? AND u.status=0 AND u.delete_status=0
                           `,[branchIdToUse]);
    const [getadmins] = await connection.query(
                    `SELECT u.id,u.email,u.full_name,c.created_at
                                       FROM clinics c
                                      JOIN clinics mc ON c.clinic_id = mc.branch_id
                                      LEFT JOIN clinic_admins ca ON mc.id=ca.branch_id
                                      LEFT JOIN users  u ON  u.id=ca.user_id
                                       AND u.status=0 AND u.delete_status=0
                                        WHERE c.id=?`,
                    [branchIdToUse]
                  );  
    if(getrecep.length>0){
      for(const rec of getrecep){
        if(rec.id)
        notify_ids.push(rec.id);
      }
    }  
    if(getadmins.length>0){
      for(const adm of getadmins){
        if(adm.id)
        notify_ids.push(adm.id);
      }
    }       
    if(getcus.length>0){
      for(const cus of getcus){
        if(cus.id)
        notify_ids.push(cus.id);
      }
    }
    if(getexecs.length>0){
      for(const exe of getexecs){
        if(exe.id)
        notify_ids.push(exe.id);
      }
    }
    if(getsupIds.length>0){
      for(const sup of getsupIds){
        if(sup.id)
        notify_ids.push(sup.id);
      }
    }        
    let recipients = [
      ...getsupIds,
      ...getexecs,
      ...getrecep,
      ...getadmins,
      ...getcus,
    ];    
if(process.env.ENVIRONMENT=="prod"){
    
    recipients.push({
    email:process.env.APPOINTMENTS_EMAIL
  })
}
const phone = formatPhone(
    userdetails.phone_country_code,
    userdetails.phone_number
  );
    await sendMsg91SMS({
    phone:phone,
    template_id: process.env.MSG91_TEMPLATE_ID_PATIENT_APT_BK,
    variables: {
      name1: userName,
      name2: hospitalName,
      date: appointmentDate,
      time: start,
    }});
const seenEmails = new Set();
const emailList = recipients
  .filter(r => {
    if (!r || !r.email) return false;
    const normalized = r.email.trim().toLowerCase();
    if (seenEmails.has(normalized)) return false;
    seenEmails.add(normalized);
    return true;
  })
  .map(r => ({
    email: r.email.trim(),
    name: r.full_name || "",
    full_name: r.full_name || ""
  }));

// console.log(emailList); 
    let notifi_body;
     notifi_body = `Appointment ${appointmentId} has been created.
 Date & Time: ${formatLocalDate(appointmentDate)+","+convertTo12HourFormat(appointment_time_slot)}`

//  for(const id of notify_ids){
//        await sendNotification(id,"Appointment Created Successfully",notifi_body,insert_id,"appointment");
//  }
      
    
     res.status(201).json({
        success: true,
        message: "Appointment added successfully",
        id: addAppointment.insertId,
        appointment_id: finalAppointmentId,
      });
      (async () => {
           
 try{
        const isFollowUp = Boolean(
          (appointment_type && (
            appointment_type.toLowerCase() === "follow up" ||
            appointment_type.toLowerCase() === "follow_up" ||
            appointment_type.toLowerCase().includes("follow")
          )) ||
          follow_up_id ||
          follow_up_status === 2
        );

        const patientEmailSubject = isFollowUp
          ? "Your Follow-Up Appointment Has Been Scheduled – ATIDI NRI CARE"
          : "Your Appointment Has Been Scheduled – ATIDI NRI CARE";

        const patientEmailHeading = isFollowUp
          ? "Your follow-up appointment has been successfully created."
          : "Your appointment has been successfully created.";

        const response = await sendEmail({
  to: email, 
  subject: patientEmailSubject,
  htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${userName}</strong>,</p>

      <p>${patientEmailHeading}</p>

      <p><strong>Appointment Details:</strong></p>
      <ul>
        <li><strong>Appointment ID:</strong> ${appointmentId}</li>
        <li><strong>Appointment Type:</strong> ${isFollowUp ? "Follow-Up Consultation" : (appointment_type || "General Consultation")}</li>
        <li><strong>Hospital Name:</strong> ${hospitalName}</li>
        <li><strong>Hospital Address:</strong> ${hospitalAddress}</li>
        <li><strong>Date:</strong> ${appointmentDate}</li>
        <li><strong>Time:</strong> ${convertTo12HourFormat(time_slot)}</li>
      </ul>

      <p>
         <strong>Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
         <strong>Email:</strong> ${process.env.BREVO_SUPPORT_EMAIL}
      </p>

      <p>We look forward to serving you,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
});
if (response.success) {
      console.log(
        "  Email sent successfully. Message ID:",
        response.messageId
      );
    } else {
      console.error("  Failed to send email:", response.error);
    }
    const uniqueNotifyIds = [...new Set(notify_ids.filter(Boolean))];
    const notifTitle = isFollowUp ? "Follow-up appointment created" : "New appointment created";
    for (const id of uniqueNotifyIds) {
      try {
        await sendNotification(id, notifTitle, notifi_body, insert_id, "appointment", branchIdToUse);
      } catch (notifErr) {
        console.error(`  Failed to send appointment notification to user ${id}:`, notifErr.message);
      }
    }
 const staffEmailSubject = isFollowUp
   ? "Follow-Up Appointment has been scheduled – ATIDI NRI CARE"
   : "New Appointment has been scheduled – ATIDI NRI CARE";

 const staffEmailHeading = isFollowUp
   ? `Follow-up appointment has been scheduled for Mr/Ms.${userName}`
   : `New appointment has been scheduled to Mr/Ms.${userName}`;

 for (const user of emailList) {
   await sendEmail({
  to: user.email, 
  subject: staffEmailSubject,
  htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${user.full_name?user.full_name :""}</strong>,</p>

      <p>${staffEmailHeading}</p>

      <p><strong>Appointment Details:</strong></p>
      <ul>
        <li><strong>Appointment ID:</strong> ${appointmentId}</li>
        <li><strong>Appointment Type:</strong> ${isFollowUp ? "Follow-Up Consultation" : (appointment_type || "General Consultation")}</li>
        <li><strong>Hospital Name:</strong> ${hospitalName}</li>
        <li><strong>Hospital Address:</strong> ${hospitalAddress}</li>
        <li><strong>Date:</strong> ${appointmentDate}</li>
        <li><strong>Time:</strong> ${convertTo12HourFormat(time_slot)}</li>
      </ul>

           
        <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


      <p>We look forward to serving you,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
});
}
 }catch (err) {
        console.error("Background task error:", err);
      }
      })();
}
 
      
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error in addOrUpdateAppointment:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
function convertTo12HourFormat(slot) {
  if (!slot) return null;
  const [start, end] = slot.split(" - ").map(t => t.trim());

  const formatTime = (time) => {
    const [hours, minutes] = time.split(":").map(Number);
    const ampm = hours >= 12 ? "PM" : "AM";
    const h = hours % 12 || 12; // 0 → 12
    return `${h}:${minutes.toString().padStart(2, "0")} ${ampm}`;
  };

  return `${formatTime(start)} - ${formatTime(end)}`;
}

const bookAppointment = async ({
  appointment_id,
  appointment_date,
  appointment_time_slot,
  follow_up_id,
  follow_up_status,
  connection
}) => {
  
    const [existingAppointments] = await connection.query(
      "SELECT * FROM appointments WHERE id = ?",
      [appointment_id]
    );

    if (existingAppointments.length === 0) {
      throw new Error(`Appointment with id ${appointment_id} not found`);
    }
    
    const [medhis] = await connection.query(`SELECT medical_history FROM appointment_medicalhistory WHERE appointment_id=?`
                   ,[appointment_id]);
    const medical_history =  (medhis.map(t => t.medical_history).filter(Boolean));

    const existing = existingAppointments[0];

    const branchIdToUse = existing.branch_id;
    const clinic_id =existing.clinic_id;
    const userIdToUse = existing.user_id;
    const doctor_id = existing.doctor_id;
    const reason_to_visit = existing.reason_to_visit;
    const chief_complaints = existing.chief_complaints;
    const other_chief_complaints = existing.other_chief_complaints;
    const other_medical_history = existing.other_medical_history;
    const phone_number = existing.phone_number;
    const email = existing.email;
    const treatment = existing.treatment;
    const chief_complaints_id = existing.chief_complaints;
    let chief = [];
    if (chief_complaints_id && Array.isArray(chief_complaints_id)) {
    chief = JSON.stringify(chief_complaints_id);
  } else {
    chief = chief_complaints_id;
  }
  

     const [derivedClinic_Id] = await connection.query(
        `SELECT clinic_id,clinic_name,address,clinic_location,branch_name FROM clinics WHERE id = ?`,
        [branchIdToUse]
      );
      if (!userIdToUse) {
       throw new Error('Missing user_id in request body.');
      }
      if (!appointment_date) {
        throw new Error('Missing required fields');
      }
     
      const [[prefixRow]] = await connection.query(
        "SELECT prefix, suffix FROM prefix WHERE branch_id = ? AND type = ?",
        [branchIdToUse, "appointment"]
      );

      if (!prefixRow) {
        throw new Error('Prefix not found please update prefix for appointment type')
      }

      const appointmentPrefix = prefixRow.prefix; 
      const suffix = prefixRow.suffix; 

      
      let isUnique = false;
      let finalAppointmentId;
      const year = moment().format("YYYY"); 

      while (!isUnique) {
        const randomNum = Math.floor(1000 + Math.random() * 9000); // 4-digit number
        finalAppointmentId = `${appointmentPrefix}-${suffix}-${randomNum}`;

        const [existingRows] = await connection.query(
          "SELECT appointment_id FROM appointments WHERE appointment_id = ? AND branch_id = ?",
          [finalAppointmentId, branchIdToUse]
        );

        if (existingRows.length === 0) isUnique = true;
      }


      const [addAppointment] = await connection.query(
        `INSERT INTO appointments 
         (appointment_id, clinic_id, branch_id, user_id, doctor_id, appointment_date, appointment_time_slot,phone_number,email, 
          appointment_type, reason_to_visit,other_chief_complaints,other_medical_history,treatment, chief_complaints, status,follow_up_status, delete_status )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?,?,?, ?, ?,?,?,0,? ,0)`,
        [
          finalAppointmentId,
          clinic_id,
          branchIdToUse,
          userIdToUse,
          doctor_id || null,
          appointment_date,
          appointment_time_slot || null,
          phone_number || null,
          email || null,
          "Follow Up",
          reason_to_visit || null,
          other_chief_complaints || null,
          other_medical_history || null,
          treatment || null,
          chief_complaints_id?chief: [],
          follow_up_status,
        ]
      );
      const insert_id = addAppointment.insertId;
      const [newtimes] = await connection.query(
        `SELECT * FROM appointments WHERE id=?`,
        [insert_id]
      );
      const newunix = getAppointmentUnixTime(
        newtimes[0].appointment_date,
        newtimes[0].appointment_time_slot
      );
      await connection.query(`UPDATE appointments SET apt_unix=? WHERE id=?`, [
        newunix,
        insert_id,
      ]);

        const [updateFollowUp] = await connection.query(
          `UPDATE followup SET appointment_id =?,slot =?,appointment_status=4 WHERE id =?`,
          [insert_id,appointment_time_slot, follow_up_id]
        );
        console.log(insert_id,follow_up_id)

      if(other_medical_history){
      const [addmed] = await connection.query(`INSERT INTO medical_history_options
          (name,delete_status) VALUES(?,1)`,[other_medical_history]);
          const medInsertId = addmed.insertId;
          medical_history.push(medInsertId);
      }
      let user_id = userIdToUse;
      if (medical_history) {
        const result = await addUserMedicalHistory({
          appointment_id: insert_id,
          medical_history,
        });
         await addMedicalHistory({
          user_id: userIdToUse,
          medical_history,
        });
      }
  
      const [[userdetails]] = await connection.query(`SELECT id,full_name,phone_country_code,phone_number FROM users WHERE id=?`,[user_id]);
const userName = userdetails.full_name;
const appointmentId = finalAppointmentId;
const hospitalName = derivedClinic_Id[0].clinic_name+(derivedClinic_Id[0].branch_name?","+derivedClinic_Id[0].branch_name : "");
const hospitalAddress = derivedClinic_Id[0].clinic_location;
const appointmentDate = appointment_date;
const time_slot = appointment_time_slot;
const [start, end] = formatTimeSlot(time_slot).split("-").map(s => s.trim());

    let notify_ids = [ userIdToUse];
    if(doctor_id){
      const [[getid]] = await connection.query(`SELECT user_id FROM doctors WHERE id=?`,[doctor_id]);
      if (getid && getid.user_id) {
        notify_ids.push(getid.user_id);
      }
    }
    const [getsupIds] = await connection.query(`SELECT id FROM users WHERE role_id=1 AND delete_status=0 AND status=0`);
    const [getexecs] = await connection.query(`SELECT id FROM users WHERE role_id=6 AND delete_status=0 AND status=0`);
    const [getcus] = await connection.query(`SELECT id FROM users WHERE role_id=8 AND status=0 AND delete_status=0`);
    const [getrecep] = await connection.query(`SELECT u.id FROM receptionists r 
      JOIN users u ON u.id=r.user_id
      WHERE r.branch_id=? AND u.status=0 AND u.delete_status=0
      UNION
      SELECT u.id FROM clinic_admins ca 
      JOIN users u ON u.id=ca.user_id
      WHERE ca.branch_id=? AND u.status=0 AND u.delete_status=0
                           `,[branchIdToUse,branchIdToUse]);
    if(getrecep.length>0){
      for(const rec of getrecep){
        if(rec.id)
        notify_ids.push(rec.id);
      }
    }
    if(getcus.length>0){
      for(const cus of getcus){
        if(cus.id)
        notify_ids.push(cus.id);
      }
    }
    if(getexecs.length>0){
      for(const exe of getexecs){
        if(exe.id)
        notify_ids.push(exe.id);
      }
    }
    if(getsupIds.length>0){
      for(const sup of getsupIds){
        if(sup.id)
        notify_ids.push(sup.id);
      }
    }                       
    let notifi_body;
     notifi_body = `Appointment ${appointmentId} has been created.
 Date & Time: ${formatLocalDate(appointmentDate)+","+convertTo12HourFormat(appointment_time_slot)}`
//  Status: scheduled`;
//  for(const id of notify_ids){
//        await sendNotification(id,"Appointment Created Successfully",notifi_body,insert_id,"appointment");
//  }
      
    
      const result = {
      success: true,
      message: "Appointment booked successfully",
      id: addAppointment.insertId,
      appointment_id: finalAppointmentId,
    };
      (async () => {
           
 try{

      const phone = formatPhone(
    userdetails.phone_country_code,
    userdetails.phone_number
  );
      await sendMsg91SMS({
    phone:phone,
    template_id: process.env.MSG91_TEMPLATE_ID_PATIENT_APT_BK,
    variables: {
      name1: userName,
      name2: hospitalName,
      date: appointmentDate,
      time: start,
    }});
     
      const isFollowUp = Boolean(
        follow_up_id ||
        follow_up_status === 2 ||
        (existing && existing.appointment_type && existing.appointment_type.toLowerCase().includes("follow"))
      );

      const patientEmailSubject = isFollowUp
        ? "Your Follow-Up Appointment Has Been Scheduled – ATIDI NRI CARE"
        : "Your Appointment Has Been Scheduled – ATIDI NRI CARE";

      const patientEmailHeading = isFollowUp
        ? "Your follow-up appointment has been successfully created."
        : "Your appointment has been successfully created.";

      const response = await sendEmail({
  to: email, 
  subject: patientEmailSubject,
  htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${userName}</strong>,</p>

      <p>${patientEmailHeading}</p>

      <p><strong>Appointment Details:</strong></p>
      <ul>
        <li><strong>Appointment ID:</strong> ${appointmentId}</li>
        <li><strong>Appointment Type:</strong> ${isFollowUp ? "Follow-Up Consultation" : (existing?.appointment_type || "General Consultation")}</li>
        <li><strong>Hospital Name:</strong> ${hospitalName}</li>
        <li><strong>Hospital Address:</strong> ${hospitalAddress}</li>
        <li><strong>Date:</strong> ${appointmentDate}</li>
        <li><strong>Time:</strong> ${time_slot}</li>
      </ul>
       
      <p>If you have any questions or need assistance, our support team is here to help.</p
      <p>
         <strong>Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
         <strong>Email:</strong> ${process.env.BREVO_SUPPORT_EMAIL}
      </p>

      <p>We look forward to serving you,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
});
if (response.success) {
      console.log(
        "  Email sent successfully. Message ID:",
        response.messageId
      );
    } else {
      console.error("  Failed to send email:", response.error);
    }
    const uniqueFollowupNotifyIds = [...new Set(notify_ids.filter(Boolean))];
    for (const id of uniqueFollowupNotifyIds) {
      try {
        await sendNotification(id, "Follow Up Appointment Created", notifi_body, insert_id, "appointment", branchIdToUse);
      } catch (notifErr) {
        console.error(`  Failed to send follow up notification to user ${id}:`, notifErr.message);
      }
    }
 }catch (err) {
        console.error("Background task error:", err);
      }
      })();
return result;
      
  
};

const addUserMedicalHistory = async ({ appointment_id, medical_history }) => {
  const now = new Date();

  if (!appointment_id || !Array.isArray(medical_history)) {
   // console.log("fff");
    return {
      success: false,
      message: "appointment_id and medical_history (as array) are required.",
    };
  }

  // Get existing non-deleted records
  const [existingRows] = await db.query(
    `SELECT id, medical_history FROM appointment_medicalhistory WHERE appointment_id = ? AND delete_status = 0`,
    [appointment_id]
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
      `UPDATE appointment_medicalhistory SET delete_status = 1, updated_at = ? WHERE id IN (?)`,
      [now, toDeleteIds]
    );
  }

  // Insert new records
  if (toInsert.length > 0) {
    const insertValues = toInsert.map((mh) => [
      appointment_id,
      mh,
      0,
      now,
      now,
    ]);
    await db.query(
      `INSERT INTO appointment_medicalhistory (appointment_id, medical_history, delete_status, created_at, updated_at) VALUES ?`,
      [insertValues]
    );
  }

  return {
    message: "Medical history synced successfully.",
    inserted_count: toInsert.length,
    deleted_count: toDeleteIds.length,
    kept_count: medical_history.length - toInsert.length,
  };
};
const addMedicalHistory = async ({ user_id, medical_history }) => {
  const now = new Date();

  if (!user_id || !Array.isArray(medical_history)) {
   // console.log("fff");
    return {
      success: false,
      message: "user_id and medical_history (as array) are required.",
    };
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
    const insertValues = toInsert.map((mh) => [
      user_id,
      mh,
      0,
      now,
      now,
    ]);
    await db.query(
      `INSERT INTO user_medicalhistory (user_id, medical_history, delete_status, created_at, updated_at) VALUES ?`,
      [insertValues]
    );
  }

  return {
    message: "Medical history synced successfully.",
    inserted_count: toInsert.length,
    deleted_count: toDeleteIds.length,
    kept_count: medical_history.length - toInsert.length,
  };
};

const deleteAppointment = async (req, res,next) => {
  const currentUser = req.user;

  if (!currentUser || ![5].includes(currentUser.role_id)) {
    return res.status(403).json({ success: false, message: "Access denied" });
  }
  const { appointment_id } = req.body; // assuming ID passed in URL params

  if (!appointment_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing appointment_id" });
  }

  let connection;
  try {
    connection = await db.getConnection();
    if (!connection) throw new Error('Failed to get DB connection delete appt');
    await connection.beginTransaction();


    const [rows] = await connection.query(
      "SELECT appointment_id FROM appointments WHERE id = ? AND delete_status = 0",
      [appointment_id]
    );

    if (rows.length === 0) {
     if (connection)  await connection.rollback();

      return res
        .status(200)
        .json({ message: "Appointment not found or already deleted" });
    }

 
    await connection.query(
      "UPDATE appointments SET delete_status = 1 WHERE id = ?",
      [appointment_id]
    );

    await connection.commit();

    return res
      .status(200)
      .json({ success: true, message: "Appointment deleted successfully" });
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Error deleting appointment:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const getAppointment = async (req, res,next) => {
  const { appointment_id } = req.body;
  const currentUser = req.user;

  if (!appointment_id) {
    return res
      .status(400)
      .json({ success: false, message: "Appointment ID is required" });
  }

  try {

    const query = `
      SELECT 
        a.id, a.appointment_id,a.user_id, a.status, a.checked_in_status,a.chief_complaints,a.treatment,a.appointment_type,
        a.other_chief_complaints,a.other_medical_history,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        a.reason_to_visit, a.user_id, a.doctor_id, a.branch_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON a.status = 2 AND ar.appointment_id = a.id AND ar.status = 0 AND ar.delete_status = 0
      WHERE a.id = ? AND a.delete_status = 0
      LIMIT 1
    `;

    const [rows] = await db.query(query, [appointment_id]);
    

    if (!rows.length) {
      return res
        .status(200)
        .json({ success: false, message: "Appointment not found" });
    }

    const appt = rows[0];
    let chiefComplaints = [];
    if (appt.chief_complaints && !Array.isArray(appt.chief_complaints)) {
      try {
        chiefComplaints = JSON.parse(appt.chief_complaints);
      } catch (error) {
        console.error("Error parsing chief_complaints:", error);
      }
    } else {
      chiefComplaints = appt.chief_complaints;
    }

    // If there are chief complaint IDs, get their names from the chief_complaints table
    let chiefComplaintNames = [];
    let formattedChiefComplaints = [];
    if (chiefComplaints.length > 0) {
      const [chiefComplaintsData] = await db.query(
        `
        SELECT id, chief_name
        FROM clinic_chief_complaints
        WHERE id IN(?)
      `,
        [chiefComplaints]
      );
      formattedChiefComplaints = chiefComplaintsData.map((item) => ({
        id: item.id,
        chief_name: item.chief_name,
      }));
      let medicalHistory = [];

    
      chiefComplaintNames = formattedChiefComplaints;
    }

    const [user] = await getUsersByIds([appt.user_id]);
    const [doctor] = await getDoctor({ doctor_id: appt.doctor_id });

    let branch = null;
    if (![3, 5].includes(currentUser.role_id)) {
      const [branchResult] = await getClinics({ id: appt.branch_id });
      branch = branchResult || null;
    }

    const [medicalHistory] = await db.query(
      `SELECT mho.id,umh.id AS umh_id, mho.name
                FROM appointment_medicalhistory umh
                JOIN medical_history_options mho ON umh.medical_history = mho.id
                WHERE umh.appointment_id = ? AND umh.delete_status=0;
                `,
      [appt.id]
    );

    let appointmentType = "old";
    const [history] = await db.query(
      `SELECT COUNT(*) as count 
     FROM appointments 
     WHERE user_id = ? AND branch_id = ? AND delete_status = 0 AND id < ?`,
      [appt.user_id, appt.branch_id, appt.id]
    );

    if (history[0].count === 0) {
      appointmentType = "New";
    }

    return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      data: {
        id: appt.id,
        appointment_id: appt.appointment_id,
        appointment_date: appt.appointment_date,
        appointment_time_slot: appt.appointment_time_slot,
        appointment_type: appt.appointment_type,
        patient_type: appointmentType,
        reason_to_visit: appt.reason_to_visit,
        treatment: appt.treatment,
        status: appt.status,
        checked_in_status: appt.checked_in_status,
        chief_complaints: chiefComplaintNames,
        medical_history: medicalHistory,
        other_chief_complaints: appt.other_chief_complaints,
        other_medical_history: appt.other_medical_history,
        user: user || null,
        doctor: doctor || null,
        branch: branch, // will be null for role_id 3 or 5
      },
    });
  } catch (error) {
    console.error("Error fetching appointment:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};

const getAllAppointments1 = async (req, res,next) => {
  const currentUser = req.user;
  const {
    patient_search = "",
    status,
    checked_in_status,
    doctor_id,
    date_range,
    limit = 10,
    branch_id = null,
    offset=1,
  } = req.body;
  try {
    const params = [];
    let baseCondition = "a.delete_status = 0";
     const offsett = (offset-1)*limit;
   
    if ((currentUser.role_id === 1 || currentUser.role_id === 6 ) && branch_id) {
      baseCondition += " AND a.branch_id = ?";
      params.push(branch_id);
    } else if (currentUser.role_id === 2 || currentUser.role_id === 3 || currentUser.role_id === 5 || currentUser.role_id === 4) {
      baseCondition += " AND a.branch_id = ?";
      params.push(currentUser.branch_id);
    }  
    // else if (currentUser.role_id === 4) {
    //   const [getdoctorId] = await db.query(
    //     `SELECT id FROM doctors WHERE user_id =?`,
    //     [currentUser.id]
    //   );
    //   baseCondition += " AND a.doctor_id = ?";
    //   params.push(getdoctorId[0].id);
    // }

   
    if (patient_search && patient_search.trim()) {
      baseCondition +=
        " AND (p.full_name LIKE ? OR p.email LIKE ? OR p.phone_number LIKE ? OR a.appointment_id LIKE ?)";
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }
    if (status !== null && status !== undefined && status !== "") {
      baseCondition += " AND a.status = ?";
      params.push(status);
    }
    if (
      checked_in_status !== null &&
      checked_in_status !== undefined &&
      checked_in_status !== ""
    ) {
      baseCondition += " AND a.checked_in_status = ?";
      params.push(checked_in_status);
    }
    if (doctor_id ) {
      baseCondition += " AND a.doctor_id = ?";
      params.push(doctor_id);
    }

    // Handle multi-timezone date_range logic (today, this_week, specific date, etc.)
    const effectiveBranchId = ((currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) && branch_id) ? branch_id : (currentUser.branch_id || branch_id);
    let clinicTimezone = "Asia/Kolkata";
    if (effectiveBranchId) {
      try {
        const [[clinicRow]] = await db.query("SELECT clinic_timezone FROM clinics WHERE id = ?", [effectiveBranchId]);
        if (clinicRow?.clinic_timezone) {
          clinicTimezone = clinicRow.clinic_timezone;
        }
      } catch (tzErr) {
        console.error("Error fetching clinic timezone for appointments:", tzErr);
      }
    }

    if (date_range && typeof date_range === 'string' && date_range.trim() !== "" && date_range.trim().toLowerCase() !== "all" && date_range.trim().toLowerCase() !== "pick_a_date") {
      const { startDate, endDate } = calculateClinicDateRange(date_range, clinicTimezone);

      if (startDate && endDate) {
        baseCondition += `  AND (
  IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
)`;
        params.push(startDate, endDate);
      }
    }
    //  else {
      // Default to today if no date_range is provided
    //   const todayStr = new Date().toISOString().split("T")[0];
    //   baseCondition += ` AND DATE(IFNULL(ar.rescheduled_date, a.appointment_date)) BETWEEN  ? AND ?`;
    //   params.push(startDate,todayStr);
    // }
    // Appointment query

    //Records count for pagenation
    let recordcountquery = `
      SELECT 
        COUNT(a.id) AS record_count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      WHERE  ${baseCondition}
    `;
    const [[recordcount]] = await db.query(recordcountquery,params);
    let query = `
      SELECT 
        a.id, a.appointment_id, a.status, a.checked_in_status,a.appointment_type,a.follow_up_status,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id,a.doctor_id) AS doctor_id,
        a.reason_to_visit, a.user_id, a.branch_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      WHERE  ${baseCondition}
      ORDER BY 
    CASE 
        WHEN (a.status IN (0,2)) 
             AND (CASE WHEN a.status=2 THEN ar.rescheduled_date ELSE a.appointment_date END) >= CURDATE()
        THEN 0
        ELSE 1
    END,
    appointment_date ASC,
    appointment_time_slot ASC
    `;
    // Add limit if specified
      const [appointmentscount] = await db.query(query, params);
      query += ` LIMIT ?`;
      params.push(limit);
    
    query += ` OFFSET ?`;
    params.push(offsett);
    const [appointments] = await db.query(query, params);
    let scheduledCount = 0;
    let checkInCount = 0;
    let engagedCount = 0;
    let completedCount = 0;
    let noShowCount = 0;
    let cancelledCount = 0;
    const formattedAppointmentscount = await Promise.all(
      appointmentscount.map(async (appt) => {

        // Scheduled count: appointments with status = 0 and checked_in_status = 0
        if ( (appt.status === 0 || appt.status === 2) && (appt.checked_in_status !== 1 && appt.checked_in_status !== 2 )) {
          scheduledCount++;
        }

        // Check-in count: if checked_in_status is 1
        if (appt.checked_in_status === 1 && !(appt.status===3 || appt.status===5)) {
          checkInCount++;
        }

        // Engaged count: if checked_in_status is 2
        if (appt.status == 0 && appt.checked_in_status === 2) {
          engagedCount++;
        }

        // Completed count: if status is 1
        if (appt.status === 1 || appt.status === 4) {
          completedCount++;
        }

        // No-show count: check rescheduled appointments
        if (appt.status === 3) {
          noShowCount++;
        }
        if (appt.status === 5) {
          cancelledCount++; //cancelled
        }

        
      })
    );
    const formattedAppointments = await Promise.all(
      appointments.map(async (appt) => {
        const user = await getUsersByIds([appt.user_id]);
        const doctor = await getDoctor({ doctor_id: appt.doctor_id });
        const branch = await getClinics({ id: appt.branch_id });
        const [MedicalHistory] = await db.query(
          `SELECT mho.id,mho.name
                                 FROM appointment_medicalhistory umh
                                 LEFT JOIN medical_history_options mho ON  mho.id=umh.medical_history 
                                 WHERE umh.appointment_id=? AND umh.delete_status=0`,
          [appt.id]
        );

        

        let current_status = "";
        if (appt.status === 0 && appt.checked_in_status === 0) {
          current_status = 0; //scheduled
        } else if (appt.status === 0 && appt.checked_in_status === 1) {
          current_status = 1; //checked_in
        } else if (appt.status === 0 && appt.checked_in_status === 2) {
          current_status = 2; //engaged
        } else if (checked_in_status === 1) {
          current_status = 1; //checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 0) {
          current_status = 3; //rescheduled but not checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 1) {
          current_status = 1; //rescheduled & checkd_in
        } else if (appt.status === 2 && appt.checked_in_status === 2) {
          current_status = 2; //rescheduled & engaged
        } else if (appt.status === 4) {
          current_status = 4; //rescheuled & completed
        } else if (appt.status === 5) {
          current_status = 5; //cancelled
        } else if (appt.status === 1) {
          current_status = 6; //completed
        } else if (appt.status === 3) {
          current_status = 7; //no show
        } else {
          current_status = 9;
        }
        let appointmentType = "Old";

        if (appt.follow_up_status === 2) {
          appointmentType = "Running";
        } else {
          const [history] = await db.query(
            `SELECT COUNT(*) as count 
     FROM appointments 
     WHERE user_id = ? AND branch_id = ? AND delete_status = 0 AND id < ?`,
            [appt.user_id, appt.branch_id, appt.id]
          );

          if (history[0].count === 0) {
            appointmentType = "New";
          }
        }
        let balancequery = `SELECT SUM(amount) AS total_amount FROM user_treatments  WHERE delete_status=0 AND type=1 AND  appointment_id=? AND status != "discontinued" AND status != "completed"`;
        let balanceparams = [appt.id];

        const [balanceamount] = await db.query(balancequery, balanceparams);

        return {
          appointmentDetails: {
            id: appt.id,
            appointment_id: appt.appointment_id,
            appointment_date: appt.appointment_date,
            appointment_time_slot: appt.appointment_time_slot,
            appointment_type: appt.appointment_type,
            reason_to_visit: appt.reason_to_visit,
            checked_in_status: current_status,
            pending_billing: 0,
            type: appointmentType,
            balance_amount: balanceamount[0].total_amount || 0,
          },
          user,
          doctor,
          branch,
          MedicalHistory,
        };
      })
    );

  

    return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      page_count:recordcount.record_count?Math.ceil(recordcount.record_count/limit):0,
      data: formattedAppointments,
      counts: {
        scheduled_count: scheduledCount,
        check_in_count: checkInCount,
        engaged_count: engagedCount,
        completed_count: completedCount,
        no_show_count: noShowCount,
        cancelled_count: cancelledCount,
        total_count:
          scheduledCount +
          checkInCount +
          engagedCount +
          completedCount +
          noShowCount +
          cancelledCount,
      },
    });
  } catch (error) {
    console.error("Error fetching appointments:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};
const getAllAppointments = async (req, res,next) => {
  const currentUser = req.user;
  const {
    patient_search = "",
    status,
    checked_in_status,
    date_range,
    limit = 10,
    branch_id = null,
    offset=1,
	country,
    state,
    city,
    action,
    email
  } = req.body;
  try {
    let doctor_id=req.body.doctor_id || null;
  //  if(!doctor_id && currentUser.role_id==4){
  //   const [[getdoctorId]] = await db.query(
  //       `SELECT id FROM doctors WHERE user_id =?`,
  //       [currentUser.id]
  //     );
  //    doctor_id=getdoctorId.id;
  //  }
    const params = [];
    let baseCondition = "a.delete_status = 0";
     const offsett = (offset-1)*limit;
    // Role-based filtering
    if ((currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) && branch_id) {
      baseCondition += " AND a.branch_id = ?";
      params.push(branch_id);
    } else if (currentUser.role_id === 2 || currentUser.role_id === 3 || currentUser.role_id === 5 || currentUser.role_id === 4) {
      baseCondition += " AND a.branch_id = ?";
      params.push(currentUser.branch_id);
    }  
    // else if (currentUser.role_id === 4) {
    //   const [getdoctorId] = await db.query(
    //     `SELECT id FROM doctors WHERE user_id =?`,
    //     [currentUser.id]
    //   );
    //   baseCondition += " AND a.doctor_id = ?";
    //   params.push(getdoctorId[0].id);
    // }

   
    if (patient_search && patient_search.trim()) {
      baseCondition +=
        " AND (p.full_name LIKE ? OR a.appointment_id LIKE ? ";
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm);
    }
    if ([1, 5, 6].includes(currentUser.role_id) && patient_search && patient_search.trim()) {
      baseCondition +=
        " OR p.email LIKE ? OR p.phone_number LIKE ? ) ";
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm);
    }else if(patient_search && patient_search.trim()){
      baseCondition +=" ) "
    }
    if (status !== null && status !== undefined && status !== "") {
      if (status == 0) {
        baseCondition += " AND a.status IN (?,?) AND a.checked_in_status IN (?) ";
        params.push(status, 2,0);
      }else if (status == 1) {
        baseCondition += " AND a.status IN (?,?) ";
        params.push(status, 4);
      }else {
        baseCondition += " AND a.status IN (?) ";
        params.push(status);
      }
    }
    if (
      checked_in_status !== null &&
      checked_in_status !== undefined &&
      checked_in_status !== ""
    ) {
      baseCondition += " AND a.checked_in_status = ? AND a.status IN (0,2)";
      params.push(checked_in_status);
    }
    if (doctor_id ) {
      baseCondition += " AND a.doctor_id = ?";
      params.push(doctor_id);
    }
    if(city){
      baseCondition += " AND c.clinic_city LIKE ?";
      const cityy = `%${city.trim()}%`;
      params.push(cityy);
    }
    if(state){
      baseCondition += " AND c.clinic_state LIKE ?";
      const statee = `%${state.trim()}%`;
      params.push(statee);
    }
	if(country){
      baseCondition += " AND c.clinic_country LIKE ?";
      const countryy = `%${country.trim()}%`;
      params.push(countryy);
    }

    // Handle multi-timezone date_range logic (today, this_week, specific date, etc.)
    const effectiveBranchId = ((currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) && branch_id) ? branch_id : (currentUser.branch_id || branch_id);
    let clinicTimezone = "Asia/Kolkata";
    if (effectiveBranchId) {
      try {
        const [[clinicRow]] = await db.query("SELECT clinic_timezone FROM clinics WHERE id = ?", [effectiveBranchId]);
        if (clinicRow?.clinic_timezone) {
          clinicTimezone = clinicRow.clinic_timezone;
        }
      } catch (tzErr) {
        console.error("Error fetching clinic timezone for appointments:", tzErr);
      }
    }

    if (date_range && typeof date_range === 'string' && date_range.trim() !== "" && date_range.trim().toLowerCase() !== "all" && date_range.trim().toLowerCase() !== "pick_a_date") {
      const { startDate, endDate } = calculateClinicDateRange(date_range, clinicTimezone);

      if (startDate && endDate) {
        baseCondition += `  AND (
  IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
)`;
        params.push(startDate, endDate);
      }
    }
    //  else {
      // Default to today if no date_range is provided
    //   const todayStr = new Date().toISOString().split("T")[0];
    //   baseCondition += ` AND DATE(IFNULL(ar.rescheduled_date, a.appointment_date)) BETWEEN  ? AND ?`;
    //   params.push(startDate,todayStr);
    // }
  

 
    let recordcountquery = `
      SELECT 
        COUNT(a.id) AS record_count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      JOIN clinics c ON a.branch_id=c.id
      WHERE  ${baseCondition}
    `;
    const [[recordcount]] = await db.query(recordcountquery,params);
    let query = `
      SELECT 
        a.id, a.appointment_id, a.status, a.checked_in_status,a.appointment_type,a.follow_up_status,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id,a.doctor_id) AS doctor_id,
        a.reason_to_visit, a.user_id, a.branch_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(1,3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      JOIN clinics c ON a.branch_id=c.id
      WHERE  ${baseCondition}
      ORDER BY 
        IFNULL(ar.rescheduled_date, a.appointment_date) DESC,
        COALESCE(
          STR_TO_DATE(TRIM(SUBSTRING_INDEX(IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot), '-', 1)), '%h:%i %p'),
          STR_TO_DATE(TRIM(SUBSTRING_INDEX(IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot), '-', 1)), '%l:%i %p'),
          STR_TO_DATE(TRIM(SUBSTRING_INDEX(IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot), '-', 1)), '%H:%i'),
          IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot)
        ) DESC,
        a.id DESC
    `;
    // Add limit if specified
      const [appointmentscount] = await db.query(query, params);
      
    if(!action ){
          query += ` LIMIT ?`;
      params.push(limit);
      
    query += ` OFFSET ?`;
    params.push(offsett);
      }
    const [appointments] = await db.query(query, params);
    let scheduledCount = 0;
    let checkInCount = 0;
    let engagedCount = 0;
    let completedCount = 0;
    let noShowCount = 0;
    let cancelledCount = 0;
    if(appointments.length ===0){
      if(action ){
           return res.status(200).json({
      success: true,
      message: "data not found cannot email or download",
      page_count:0,
      data: [],
      counts: {
        scheduled_count: scheduledCount,
        check_in_count: checkInCount,
        engaged_count: engagedCount,
        completed_count: completedCount,
        no_show_count: noShowCount,
        cancelled_count: cancelledCount,
        total_count:
          scheduledCount +
          checkInCount +
          engagedCount +
          completedCount +
          noShowCount +
          cancelledCount,
      },
    });
      }
      return res.status(200).json({
      success: true,
      message: `Data fetched successfully ${action?"data not found cannot email or download":null }`,
      page_count:0,
      data: [],
      counts: {
        scheduled_count: scheduledCount,
        check_in_count: checkInCount,
        engaged_count: engagedCount,
        completed_count: completedCount,
        no_show_count: noShowCount,
        cancelled_count: cancelledCount,
        total_count:
          scheduledCount +
          checkInCount +
          engagedCount +
          completedCount +
          noShowCount +
          cancelledCount,
      },
    });
    }
    const formattedAppointmentscount = await Promise.all(
      appointmentscount.map(async (appt) => {

        // Scheduled count: appointments with status = 0 and checked_in_status = 0
        if ( (appt.status === 0 || appt.status === 2) && (appt.checked_in_status !== 1 && appt.checked_in_status !== 2 )) {
          scheduledCount++;
        }

        // Check-in count: if checked_in_status is 1
        if (appt.checked_in_status === 1 && !(appt.status===3 || appt.status===5)) {
          checkInCount++;
        }

        // Engaged count: if checked_in_status is 2
        if (appt.status == 0 && appt.checked_in_status === 2) {
          engagedCount++;
        }

        // Completed count: if status is 1
        if (appt.status === 1 || appt.status === 4) {
          completedCount++;
        }

        // No-show count: check rescheduled appointments
        if (appt.status === 3) {
          noShowCount++;
        }
        if (appt.status === 5) {
          cancelledCount++; //cancelled
        }

        
      })
    );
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
const apptCodeIds = [...new Set(appointments.map(a => a.appointment_id).filter(Boolean))];
const allApptSearchIds = [...new Set([...apptIds, ...apptCodeIds])];
const consultationBillMap = {};
if (allApptSearchIds.length > 0) {
  const [consultationBills] = await db.query(
    `SELECT b.appointment_id, b.id as bill_id, bi.amount, b.status 
     FROM bills b 
     JOIN bill_items bi ON b.id = bi.bill_id 
     WHERE b.appointment_id IN (?) AND bi.item_name = 'Consultation Fee'`,
    [allApptSearchIds]
  );
  consultationBills.forEach(cb => {
    consultationBillMap[cb.appointment_id] = cb;
  });
}
const pendingCaseSheetMap = {};
if (allApptSearchIds.length > 0) {
  try {
    const [pendingBills] = await db.query(
      `SELECT b.appointment_id 
       FROM bills b 
       LEFT JOIN bill_items bi ON b.id = bi.bill_id 
       WHERE b.appointment_id IN (?) 
         AND b.item_type IN ('treatment', 'medication') 
         AND b.status != 'discontinued'
       GROUP BY b.id, b.appointment_id 
       HAVING COUNT(bi.id) = 0`,
      [allApptSearchIds]
    );
    pendingBills.forEach(r => {
      if (r.appointment_id) {
        pendingCaseSheetMap[r.appointment_id] = true;
      }
    });
  } catch (err) {
    console.error("Error querying pendingCaseSheetMap:", err.message);
  }
}

const pendingPaymentMap = {};
if (allApptSearchIds.length > 0) {
  try {
    const [unpaidBills] = await db.query(
      `SELECT appointment_id, SUM(GREATEST(0, COALESCE(amount, total_amount, 0) - paid_amount)) as due_sum
       FROM bills 
       WHERE appointment_id IN (?) 
         AND status != 'discontinued'
         AND status != 'paid'
       GROUP BY appointment_id
       HAVING due_sum > 0 OR COUNT(*) > 0`,
      [allApptSearchIds]
    );
    unpaidBills.forEach(r => {
      if (r.appointment_id) {
        pendingPaymentMap[r.appointment_id] = true;
      }
    });
  } catch (err) {
    console.error("Error querying pendingPaymentMap:", err.message);
  }
}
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
        } else if ((appt.status === 0 || appt.status === 2) && appt.checked_in_status === 1) {
          current_status = 1; //checked_in
        } else if (appt.status === 0 && appt.checked_in_status === 2) {
          current_status = 2; //engaged
        }  else if (appt.status === 0 && appt.checked_in_status === 3) {
          current_status = 8; //waiting
        }else if (checked_in_status === 1) {
          current_status = 1; //checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 0) {
          current_status = 0; //rescheduled but not checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 1) {
          current_status = 1; //rescheduled & checkd_in
        } else if (appt.status === 2 && appt.checked_in_status === 2) {
          current_status = 2; //rescheduled & engaged
        } else if (appt.status === 4) {
          current_status = 4; //rescheuled & completed
        } else if (appt.status === 5) {
          current_status = 5; //cancelled
        } else if (appt.status === 1) {
          current_status = 6; //completed
        } else if (appt.status === 3) {
          current_status = 7; //no show
        } else {
          current_status = 9;
        }
        let appointmentType = "Old";

        if (appt.follow_up_status === 2) {
          appointmentType = "Running";
        } else {
          const [history] = await db.query(
            `SELECT COUNT(*) as count 
     FROM appointments 
     WHERE user_id = ? AND branch_id = ? AND delete_status = 0 AND id < ?`,
            [appt.user_id, appt.branch_id, appt.id]
          );

          if (history[0].count === 0) {
            appointmentType = "New";
          }
        }
        let balancequery = `SELECT COALESCE(SUM(GREATEST(0, COALESCE(due_amount, total_amount - paid_amount, 0))), 0) AS total_amount FROM bills WHERE (clinic_id=? OR clinic_id IS NULL) AND user_id=? AND status != 'paid' AND status != 'discontinued'`;
        let balanceparams = [appt.branch_id, appt.user_id];

        const [balanceamount] = await db.query(balancequery, balanceparams);
        const patientBalance = Number(balanceamount?.[0]?.total_amount || 0);

        return {
          appointmentDetails: {
            id: appt.id,
            appointment_id: appt.appointment_id,
            appointment_date: appt.appointment_date,
            appointment_time_slot: appt.appointment_time_slot,
            appointment_type: appt.appointment_type,
            reason_to_visit: appt.reason_to_visit,
            checked_in_status: current_status,
            pending_billing: patientBalance,
            type: appointmentType,
            balance_amount: patientBalance,
            has_consultation_bill: Boolean(consultationBillMap[appt.id] || consultationBillMap[appt.appointment_id]),
            consultation_fee: (consultationBillMap[appt.id] || consultationBillMap[appt.appointment_id])?.amount || 0,
            consultation_bill_id: (consultationBillMap[appt.id] || consultationBillMap[appt.appointment_id])?.bill_id || null,
            has_pending_casesheet: Boolean(pendingCaseSheetMap[appt.id] || pendingCaseSheetMap[appt.appointment_id]),
            has_pending_payment: Boolean(pendingPaymentMap[appt.id] || pendingPaymentMap[appt.appointment_id]),
            has_case_sheet: !Boolean(pendingCaseSheetMap[appt.id] || pendingCaseSheetMap[appt.appointment_id]),
          },
           
      user: [userMap[appt.user_id]] || null,
      doctor: [doctorMap[appt.doctor_id]] || null,
      branch: [clinicMap[appt.branch_id]] || null,
          MedicalHistory:medHistoryMap[appt.id] || [],
        };
      })
    );
    total_revenue_genereated=0;
    let getbills=[];
    if(doctor_id && apptIds.length>0){
       [getbills] = await db.query(`SELECT SUM(total_amount) AS total_amount FROM bills WHERE appointment_id IN (?)`,[apptIds]);
       if(getbills.length>0){
       total_revenue_genereated=getbills[0].total_amount;
           }   
       }

  let response = {
    page_count:recordcount.record_count?Math.ceil(recordcount.record_count/limit):0,
      data: formattedAppointments,
      counts: {
        scheduled_count: scheduledCount,
        check_in_count: checkInCount,
        engaged_count: engagedCount,
        completed_count: completedCount,
        no_show_count: noShowCount,
        cancelled_count: cancelledCount,
        total_count:
          scheduledCount +
          checkInCount +
          engagedCount +
          completedCount +
          noShowCount +
          cancelledCount,
      },
  }
  if(doctor_id){
    response.total_revenue_genereated=total_revenue_genereated;
  }
  if (doctor_id && (action === "download" || action === "email"  || action === "preview")) {
 
  const clinicDetails = {
    clinic_name: response?.data?.[0]?.branch?.[0]?.clinic_name || "Clinic",
    clinic_location: response?.data?.[0]?.branch?.[0]?.clinic_location || "",
    phone_number: response?.data?.[0]?.branch?.[0]?.mobile_number || "",
    email: response?.data?.[0]?.branch?.[0]?.email || "",
    letter_head: response?.data?.[0]?.branch?.[0]?.clinic_logo || "", 
    phone_country_code:response?.data?.[0]?.branch?.[0]?.phone_country_code || "",
  };
const isAdmin = [1].includes(req.user.role_id)?true:false;
console.log(req.user.role_id)
  const pdfPath = await generateDoctorAppointmentsPDF({
    appointments: response.data,
    clinicDetails,
    isAdmin
  });

  if (action === "download") {
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=${date_range?startDate+endDate:"report"}.pdf`
    );
    const fileStream = fs.createReadStream(pdfPath);
    fileStream.pipe(res);
    fileStream.on("end", () => fs.unlinkSync(pdfPath));
    return;
  }

  if (action === "email" && email) {
    try {
    const pdfContent = fs.readFileSync(pdfPath).toString("base64");

    await sendEmail({
      to: email,
      subject: `Your report`,
      htmlContent: `
        <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
         
          <p>Please find your attached report</strong>).</p>


          <p>We appreciate your trust in our services.</p>

          <p><strong>For assistance, contact:</strong><br>
            <strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
            <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">
              ${process.env.BREVO_SUPPORT_EMAIL}</a>
          </p>

          <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
        </div>
      `,
      attachments: [
        {
          name: `${date_range?startDate+endDate:"report"}.pdf`,
          content: pdfContent,
        },
      ],
    });

    fs.unlink(pdfPath, () => {}); // clean up file

    return res.status(200).json({
      success: true,
      message: `Bill emailed successfully to ${email}`,
    });

  } catch (error) {
    console.error("  Email sending error:", error);
    next(error);
    // return res.status(500).json({ success: false, message: "Email sending failed" });
  }


  }
else if (action === "preview") {
  try {
    console.log(" Preview requested. PDF path:", pdfPath);

    if (!fs.existsSync(pdfPath)) {
      console.error("  PDF file not found at:", pdfPath);
      return res.status(404).send("PDF not found");
    }

    const stats = fs.statSync(pdfPath);
    console.log(" PDF size:", stats.size, "bytes");

    if (stats.size === 0) {
      console.error("  PDF file is empty!");
      return res.status(500).send("PDF file is empty or corrupt!");
    }

    res.writeHead(200, {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename=${
        date_range ? startDate + endDate : "report"
      }.pdf`,
      "Content-Length": stats.size,
    });

    const fileStream = fs.createReadStream(pdfPath);
    fileStream.pipe(res);

    fileStream.on("end", () => {
      console.log("  PDF stream complete, cleaning up...");
      setTimeout(() => fs.unlink(pdfPath, () => {}), 1000);
    });

    fileStream.on("error", (err) => {
      console.error("  Stream error:", err);
      if (!res.headersSent) res.status(500).end("Error streaming PDF");
    });

    //   This return prevents Express from continuing the function
    return;
  } catch (error) {
    console.error("  PDF preview error:", error);
    if (!res.headersSent) next(error);
  }
}


}
    return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      ...response
    });
  } catch (error) {
    console.error("Error fetching appointments:", error);
    //return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};
const getFollowupAppointmentDetails1 = async (req, res,next) => {
  const { user_id } = req.body;
  const branch_id = req.user.branch_id || req.body.branch_id;
  if (!user_id) {
    return res
      .status(200)
      .json({ success: false, message: "User Id is required" });
  }
  try {
    const [getAppointmentDetails] = await db.query(
      `SELECT  v.id AS follow_up_id,v.visit_date,v.doctor_id,
      u.full_name as doctor_name,a.chief_complaints,ut.id AS treatment_id,
      ut.treatment_type AS treatment_type_id,tt.treatment_name AS treatment_type_name,
      ut.treatment_name
      FROM user_treatments ut
      LEFT JOIN appointments a ON ut.appointment_id = a.id
      LEFT JOIN treatment_visits v ON ut.id= v.treatment_id 
      LEFT JOIN doctors d ON v.doctor_id = d.id 
      LEFT JOIN users u ON d.user_id = u.id
      LEFT JOIN treatment_types tt ON ut.treatment_type = tt.id
      WHERE v.status=0 AND ut.branch_id=? AND ut.user_id = ? AND ut.follow_ups IS NOT NULL AND  ut.status IN('inprogress','planning')`,
      [branch_id, user_id]
    );
    //console.log(getAppointmentDetails);
    if (getAppointmentDetails.length === 0) {
      return res.status(200).json({
        success: false,
        message: "No appointment Found for followups",
      });
    }
    let complaintData = [];
    if (getAppointmentDetails[0].chief_complaints) {
      try {
        const complaintIds = Array.isArray(
          getAppointmentDetails[0].chief_complaints
        )
          ? getAppointmentDetails[0].chief_complaints
          : JSON.parse(getAppointmentDetails[0].chief_complaints);
        if (Array.isArray(complaintIds) && complaintIds.length > 0) {
          const placeholders = complaintIds.map(() => "?").join(",");
          // console.log(placeholders);
          const [complaints] = await db.query(
            `SELECT id, chief_name FROM chief_complaints WHERE id IN (${placeholders})`,
            complaintIds
          );
          complaintData = complaints;
        }
      } catch (err) {
        console.error("Invalid complaint_id format:");
      }
    }
    const [finalResult] = getAppointmentDetails.map((item) => ({
      follow_up_id: item.follow_up_id,
      doctor_id: item.doctor_id,
      doctor_name: item.doctor_name,
      treatment_id: item.treatment_id,
      treatment_name: item.treatment_name,
      treatment_type_id: item.treatment_type_id,
      // chief_complaints: Array.isArray(item.chief_complaints)
      //   ? item.chief_complaints
      //   : JSON.parse(item.chief_complaints),
      treatment_type_name: item.treatment_type_name,
      chief_complaints: complaintData,
      follow_up_date: item.visit_date,
    }));
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      Data: finalResult,
    });
  } catch (error) {
    console.error("Error in Deleting Followup", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};

const getFollowupAppointmentDetails = async (req, res, next) => {
  let user_id = req.body?.user_id;
  const branch_id = req.body?.branch_id || req.user?.branch_id;
  if (req.user?.role_id === 7) {
    user_id = req.user.id;
  }
  if (!user_id) {
    return res
      .status(200)
      .json({ success: false, message: "User Id is required" });
  }

  try {
    let has_follow_up = 0;
    let sql1 = `SELECT f.id as follow_up_id, a.appointment_id, f.appointment_status AS follow_up_status,
      f.follow_up_appointment_date AS follow_up_date, a.doctor_id, a.treatment
      FROM appointments a 
      JOIN followup f ON a.id=f.main_appointment_id AND a.follow_up_status=1
      WHERE a.user_id=? AND f.appointment_status IN (0)`;
    let params1 = [user_id];
    if (branch_id) {
      sql1 += ` AND a.branch_id=?`;
      params1.push(branch_id);
    }
    const [getAppointmentDetails] = await db.query(sql1, params1);

    let sql2 = `SELECT COUNT(id) AS treatment_count FROM user_treatments
                WHERE user_id=? AND status NOT IN ('completed') AND delete_status=0`;
    let params2 = [user_id];
    if (branch_id) {
      sql2 += ` AND branch_id=?`;
      params2.push(branch_id);
    }
    const [[getcount]] = await db.query(sql2, params2);
    if (getcount && getcount.treatment_count > 0) {
      has_follow_up = 1;
    }

    let sql3 = `SELECT COUNT(id) AS total_appts FROM appointments WHERE user_id=? AND delete_status=0`;
    let params3 = [user_id];
    if (branch_id) {
      sql3 += ` AND branch_id=?`;
      params3.push(branch_id);
    }
    const [[pastAppts]] = await db.query(sql3, params3);
    if (pastAppts && pastAppts.total_appts > 0) {
      has_follow_up = 1;
    }

    if (getAppointmentDetails.length === 0 && has_follow_up === 0) {
      return res.status(200).json({
        success: false,
        message: "No appointment Found for followups",
      });
    }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      has_follow_up: 1,
      Data: getAppointmentDetails ? (getAppointmentDetails[0] ? getAppointmentDetails[0] : null) : null,
    });
  } catch (error) {
    console.error("Error in Fetching Followup", error);
    error.module = "appointments";
    next(error);
  }
};

//  check_in_status :: '0: pending, 1: check_in, 2: engaged'

const updateAppointmentStatus = async (req, res,next) => {
  const { status, appointmentId } = req.body;
  const userRole = req.user;

  if (![1, 2, 3, 4, 5, 6, 8].includes(userRole.role_id)) {
    return res
      .status(403)
      .json({ message: "Access denied. Insufficient role." });
  }

  if (status === null || status === undefined) {
    return res
      .status(400)
      .json({ success: false, message: "Status is required." });
  }

  let connection;
  try {
    connection = await db.getConnection();
  await connection.beginTransaction();
    const [default_status] = await connection.query(
      `SELECT delete_status,status ,checked_in_status, branch_id FROM appointments where id=?`,
      [appointmentId]
    );
    if (default_status.length === 0) {
      if (connection) await connection.rollback();
      return res.status(200).json({
        success: false,
        message: "appointment not found",
      });
    }
    if (default_status[0].delete_status === 1) {
      if (connection) await connection.rollback();
      return res.status(409).json({
        success: false,
        message: "appointment deleted cannot change status",
      });
    }
    if (default_status[0].status === 1 || default_status[0].status === 4) {
      if (connection) await connection.rollback();
      return res.status(400).json({
        success: false,
        message: "appointment completed cannot change status",
      });
    }

    if (status === 1) {
      const resetStatus = (default_status[0].status === 3 || default_status[0].status === 5) ? 0 : default_status[0].status;
      await connection.query(
        "UPDATE appointments SET checked_in_status = ?, status = ? WHERE id = ?",
        [status, resetStatus, appointmentId]
      );
    }
    // Update check_in_status
    else if (status === 2) {
      const resetStatus = (default_status[0].status === 3 || default_status[0].status === 5) ? 0 : default_status[0].status;
      await connection.query(
        "UPDATE appointments SET checked_in_status = ?, status = ? WHERE id = ? ",
        [status, resetStatus, appointmentId]
      );
    } else if (status === 3) {
      await connection.query(
        "UPDATE appointments SET status = 3, checked_in_status = 0 WHERE id = ? ",
        [appointmentId]
      );
    } else if (status === 4) {
      const [updateres] = await connection.query('UPDATE appointments_reschedule SET status=0 WHERE appointment_id=? ORDER BY id DESC LIMIT 1',[appointmentId]);
      await connection.query('UPDATE appointments SET checked_in_status=0 , status=? WHERE id=?',
                               [updateres.affectedRows>0?2:0, appointmentId]);

      const shouldRemoveBill = req.body.remove_bill === true || req.body.remove_bill === 'true' || req.body.remove_bill === 1 || req.body.remove_bill === '1';
      console.log(`[updateAppointmentStatus] Reverting apt ${appointmentId} to scheduled. shouldRemoveBill:`, shouldRemoveBill);

      if (shouldRemoveBill) {
        const [appointmentBills] = await connection.query(
          `SELECT id, paid_amount FROM bills 
           WHERE appointment_id = ? 
              OR appointment_id = (SELECT appointment_id FROM appointments WHERE id = ? LIMIT 1)`,
          [appointmentId, appointmentId]
        );

        console.log(`[updateAppointmentStatus] Found bills for apt ${appointmentId}:`, appointmentBills);

        if (appointmentBills.length > 0) {
          const hasPaid = appointmentBills.some(b => Number(b.paid_amount) > 0);
          if (hasPaid) {
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Cannot remove appointment bill because payment has already been collected.",
            });
          }
          const billIds = appointmentBills.map(b => b.id);
          await connection.query(`DELETE FROM bill_items WHERE bill_id IN (?)`, [billIds]);
          await connection.query(`DELETE FROM bills WHERE id IN (?)`, [billIds]);
          console.log(`[updateAppointmentStatus] Successfully deleted bills:`, billIds);
        }
      }
    }
      else {
        if (connection) await connection.rollback();
      return res
        .status(200)
        .json({ success: false, message: "Invalid status update" });
    }

    await connection.commit();

    return res.status(200).json({
      success: true,
      message: "Check-in status updated successfully.",
    });
  } catch (error) {
    if(connection) await connection.rollback();
    console.error("Error updating appointment status:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};
const updateDiagnosis = async (req, res,next) => {
  const currentUser = req.user;

  const { appointment_id, diagnosis_id } = req.body;

  if (!appointment_id || !diagnosis_id) {
    return res
      .status(400)
      .json({ message: "appointment_id and diagnosis_id are required." });
  }

 

  try {
    const [appointmentRows] = await db.query(
      `SELECT id FROM appointments WHERE id = ?`,
      [appointment_id]
    );

    if (appointmentRows.length === 0) {
      
      return res
        .status(200)
        .json({ success: true, message: "Appointment not found." });
    }

    await db.query(
      `UPDATE appointments SET diagnosis_id = ? WHERE id = ?`,
      [diagnosis_id, appointment_id]
    );


    return res.status(200).json({
      success: true,
      message: "Diagnosis updated successfully.",
      appointment_id,
      diagnosis_id,
    });
  } catch (error) {
    console.error("Error in updateDiagnosis:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "diagnosis_types";
    next(error);
  }
}; 
//const emailData = appointmentStatusUpdateEmail({
//       email,
//       userName,
//       appointmentId,
//       appointmentDateTime,
//       rescheduledDateTime,
//       status
//     });

//     const response = await sendEmail(emailData);

const aptCompleted = async (req, res,next) => {
  const { appointment_id, status } = req.body;

  if (!appointment_id) {
    return res
      .status(400)
      .json({ success: false, message: "appointment_id is required." });
  }
  const role_id = req.user.role_id;
  const user_id = req.user.id;

  if (![1, 3, 5].includes(status)) {
    return res
      .status(400)
      .json({ message: "Valid status (1,3 or 5) is required." });
  }

  try {
    const [[getName]] = await db.query(
      `SELECT full_name from users WHERE id=?`,
      [user_id]
    );
    const [checkStatus] = await db.query(
      `SELECT a.branch_id,a.status,IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
      IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,a.appointment_id,a.doctor_id,
      a.branch_id,a.follow_up_status,u.id,u.full_name,u.email,
      c.clinic_name, du.full_name AS doctor_name
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id  AND ar.status IN(0) AND ar.delete_status = 0
      LEFT JOIN users u ON a.user_id = u.id AND u.delete_status=0
      LEFT JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN doctors ad ON a.doctor_id = ad.id
      LEFT JOIN users du ON ad.user_id = du.id
      WHERE a.id=? 
      `,
      [appointment_id]
    );
    if (checkStatus.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "Appointment not found." });
    }
    const users_id =checkStatus[0].id;
    const branch_id = checkStatus[0].branch_id;
    const doctor_id = checkStatus[0].doctor_id;
    const appointment_time_slot = checkStatus[0].appointment_time_slot;
    const appointment_date = checkStatus[0].appointment_date;
    const email = checkStatus[0].email;
    const userName = checkStatus[0].full_name;
    const appointmentId = checkStatus[0].appointment_id;
    const appointmentDateTime = formatLocalDate(checkStatus[0].appointment_date);
    const datetime = formatLocalDate(checkStatus[0].appointment_date) + "," +convertTo12HourFormat(checkStatus[0].appointment_time_slot);
    let updatedStatus;
    if(status === 1){
      // 1. Check if this appointment has any bills that are not fully paid
      const [unpaidBills] = await db.query(
        `SELECT id, bill_id, amount, total_amount, paid_amount, status
         FROM bills 
         WHERE (appointment_id = ? OR appointment_id = ?)
           AND status != 'discontinued'
           AND status != 'paid'
           AND (paid_amount < COALESCE(amount, total_amount, 0) OR COALESCE(amount, total_amount, 0) > 0)`,
        [appointment_id, appointmentId]
      );

      if (unpaidBills.length > 0) {
        return res.status(200).json({
          success: false,
          message: "This appointment has pending bills that are not fully paid. Please collect full payment before completing the appointment.",
        });
      }

      // 2. Check if this appointment has any unfilled direct bills (pending case sheet)
      const [unfilledBills] = await db.query(
        `SELECT b.id, b.bill_id, b.item_type
         FROM bills b 
         LEFT JOIN bill_items bi ON b.id = bi.bill_id 
         WHERE (b.appointment_id = ? OR b.appointment_id = ?)
           AND b.item_type IN ('treatment', 'medication') 
           AND b.status != 'discontinued'
         GROUP BY b.id, b.bill_id, b.item_type
         HAVING COUNT(bi.id) = 0`,
        [appointment_id, appointmentId]
      );

      if (unfilledBills.length > 0) {
        return res.status(200).json({
          success: false,
          message: "This appointment has pending case sheet bills. Please fill the case sheet before completing the appointment.",
        });
      }

      updatedStatus = "Completed";
    };
    if(status ===5 ){ updatedStatus = "Cancelled"};
    if(status === 3) { updatedStatus = "No Show"};
    const emailData = appointmentStatusUpdateEmail({
      email,
      userName,
      appointmentId,
      appointmentDateTime,
      appointment_time_slot,
      updatedStatus
    });
    let response;
    let notification_body;
    
     notification_body = `Appointment ${appointmentId} has been ${updatedStatus}.
 Date & Time: ${datetime}`
//  Status: ${updatedStatus}`;
    const [receptionists] = await db.query(`SELECT u.email,u.id,u.full_name FROM receptionists r
                                            JOIN users u ON r.user_id = u.id AND u.status=0 AND u.delete_status=0
                                            WHERE r.branch_id=?`,[branch_id]);
    let doctors =  [];
    if(doctor_id){
      [doctors] = await db.query(`SELECT u.email,u.id,u.full_name FROM doctors d
                                            JOIN users u ON d.user_id = u.id 
                                            WHERE d.id=?`,[doctor_id]);
    }
    if (status === 5) {
      // Extract appointment start time (e.g., "01:32 - 02:02" -> "01:32")
      const startTime = appointment_time_slot.split(" - ")[0];
      const appointmentDateTimeStr = `${appointment_date} ${startTime}`;

      // Convert to JS Date object
      // const appointmentDateTime = new Date(`${appointmentDateTimeStr}`);
      // const now = new Date();

      // const diffInMs = appointmentDateTime - now;
      // const diffInHours = diffInMs / (1000 * 60 * 60);
      // Parse as IST
const appointmentMoment = momentt.tz(
  `${appointment_date} ${startTime}`,
  "YYYY-MM-DD HH:mm",
  "Asia/Kolkata"
);


const nowMoment = momentt.tz("Asia/Kolkata");

const diffInHours = appointmentMoment.diff(nowMoment, "hours", true);
      // console.log(diffInHours);
      // Time-based restrictions only apply for status === 5
      if (role_id === 7 && diffInHours < 2) {
        return res.status(200).json({
          success: false,
          message: "You can only cancel at least 2 hours before appointment.",
        });
      }

      if ([2, 3, 5, 6].includes(role_id) && diffInHours < 24) {
        return res.status(200).json({
          success: false,
          message: "You can only cancel at least 24 hours before appointment.",
        });
      }
    }

    const currentStatus = checkStatus[0].status;
    const followup_status = checkStatus[0].follow_up_status;
  
    if (currentStatus === 2) {
      await db.query(
        `UPDATE appointments_reschedule SET status = ?  WHERE status = 0 AND appointment_id = ?`,
        [status, appointment_id]
      );
    }
    if (followup_status === 2) {
      if (status === 3 || status === 5) {
        await db.query(
          `UPDATE followup SET appointment_id = NULL  WHERE status = 4 AND appointment_id = ?`,
          [appointment_id]
        );
      } else {
        await db.query(
          `UPDATE treatment_visits SET status = ?  WHERE status = 4 AND appointment_id = ?`,
          [status, appointment_id]
        );
      }
    }
    if (status === 5) {
      await db.query(
        `UPDATE appointments SET status = ?,cancelled_by_id=? ,cancelled_by=?  WHERE id = ?`,
        [status, user_id, getName.full_name, appointment_id]
      );
       (async () => {
  try {
    const emailedAddresses = new Set();
    const clinicName = checkStatus[0]?.clinic_name || "";
    const doctorName = checkStatus[0]?.doctor_name || (doctors && doctors[0] ? doctors[0].full_name : "");

    // 1. Send Cancellation Email to Patient
    if (email && email.includes('@')) {
      emailedAddresses.add(email.toLowerCase().trim());
      try {
        if (emailData) await sendEmail(emailData);
      } catch (pEmailErr) {
        console.error("Error sending cancellation email to patient:", pEmailErr.message);
      }
    }

    // 2. Notify Receptionists via In-App Notification
    if (receptionists.length > 0) {
      for (const user of receptionists) {
        await sendNotification(user.id, `Appointment ${updatedStatus}`, notification_body, appointment_id, "appointment", branch_id);
      }
    }

    // 3. Notify & Email Assigned Doctor
    if (doctor_id && doctors.length > 0) {
      await sendNotification(doctors[0].id, `Appointment ${updatedStatus}`, notification_body, appointment_id, "appointment", branch_id);
      if (doctors[0].email && doctors[0].email.includes('@') && !emailedAddresses.has(doctors[0].email.toLowerCase().trim())) {
        emailedAddresses.add(doctors[0].email.toLowerCase().trim());
        try {
          const docMail = staffAppointmentCancellationEmail({
            email: doctors[0].email.trim(),
            recipientName: doctors[0].full_name,
            patientName: userName,
            appointmentId,
            appointmentDateTime,
            appointment_time_slot,
            clinicName,
            doctorName,
            cancelledBy: getName.full_name,
          });
          await sendEmail(docMail);
        } catch (dMailErr) {
          console.error(`Error sending cancel email to doctor ${doctors[0].email}:`, dMailErr.message);
        }
      }
    }

    // 4. Notify Patient via In-App Notification
    await sendNotification(users_id, `Appointment ${updatedStatus}`, `Your ` + notification_body, appointment_id, "appointment", branch_id);

    // 5. Notify & Email Clinic Admins
    if (branch_id) {
      const [adminUsers] = await db.query(
        `SELECT u.id, u.email, u.full_name FROM clinic_admins ca 
         JOIN users u ON u.id = ca.user_id 
         WHERE (ca.branch_id = ? OR ca.clinic_id = ?) AND u.status = 0 AND u.delete_status = 0
         UNION
         SELECT u.id, u.email, u.full_name FROM clinics c
         JOIN clinics mc ON c.clinic_id = mc.branch_id
         JOIN clinic_admins ca ON mc.id = ca.branch_id
         JOIN users u ON u.id = ca.user_id
         WHERE c.id = ? AND u.status = 0 AND u.delete_status = 0`,
        [branch_id, branch_id, branch_id]
      );
      for (const a of adminUsers) {
        if (a.id) {
          try {
            await sendNotification(a.id, `Appointment ${updatedStatus}`, notification_body, appointment_id, "appointment", branch_id);
          } catch (errNotif) {
            console.error(`Error sending cancel notification to clinic admin ${a.id}:`, errNotif.message);
          }
        }
        if (a.email && a.email.includes('@') && !emailedAddresses.has(a.email.toLowerCase().trim())) {
          emailedAddresses.add(a.email.toLowerCase().trim());
          try {
            const adminMail = staffAppointmentCancellationEmail({
              email: a.email.trim(),
              recipientName: a.full_name,
              patientName: userName,
              appointmentId,
              appointmentDateTime,
              appointment_time_slot,
              clinicName,
              doctorName,
              cancelledBy: getName.full_name,
            });
            await sendEmail(adminMail);
          } catch (aMailErr) {
            console.error(`Error sending cancel email to clinic admin ${a.email}:`, aMailErr.message);
          }
        }
      }
    }

    // 6. Notify & Email Super Admin (1), Executive (6), Customer Care (8)
    const [staffUsers] = await db.query(
      `SELECT id, email, full_name, role_id FROM users WHERE role_id IN (1, 6, 8) AND status = 0 AND delete_status = 0`
    );
    for (const s of staffUsers) {
      if (s.id) {
        try {
          await sendNotification(s.id, `Appointment ${updatedStatus}`, notification_body, appointment_id, "appointment", branch_id);
        } catch (errNotif) {
          console.error(`Error sending cancel notification to user ${s.id}:`, errNotif.message);
        }
      }
      if (s.email && s.email.includes('@') && !emailedAddresses.has(s.email.toLowerCase().trim())) {
        emailedAddresses.add(s.email.toLowerCase().trim());
        try {
          const staffMail = staffAppointmentCancellationEmail({
            email: s.email.trim(),
            recipientName: s.full_name,
            patientName: userName,
            appointmentId,
            appointmentDateTime,
            appointment_time_slot,
            clinicName,
            doctorName,
            cancelledBy: getName.full_name,
          });
          await sendEmail(staffMail);
        } catch (sMailErr) {
          console.error(`Error sending cancel email to staff user ${s.email}:`, sMailErr.message);
        }
      }
    }
  } catch (err) {
    console.error("Background task error in cancel notifications/emails:", err);
  }
})();
      return res
        .status(200)
        .json({ success: true, message: "Appointment cancelled succesfully " });
    } else if(currentStatus === 2 && status ==1){
      await db.query(`UPDATE appointments SET status = 4 WHERE id = ?`, [
        appointment_id,
      ]);
    }
    else {
      await db.query(`UPDATE appointments SET status = ? WHERE id = ?`, [
        status,
        appointment_id,
      ]);
    }
    if(status==1){
      if(currentStatus==1){
        return res.status(200).json({success:true,message:"Appointment already marked as completed"})
      }
       let medications = [];
      const [rows] = await db.query(`SELECT t.id,t.medication_name,
        u.full_name AS doctor_name,p.full_name  AS patient_name
         FROM treatment_medications t
      LEFT JOIN clinic_treatment_types ct ON t.treatment_id = ct.id
      LEFT JOIN appointments a ON t.appointment_id= a.id
      LEFT JOIN doctors d ON a.doctor_id = d.id
      LEFT JOIN users u ON u.id=d.user_id
      LEFT JOIN users p ON a.user_id = p.id
      WHERE t.appointment_id = ? `, [appointment_id]);
      const [[user]] = await db.query(`SELECT 
        u.full_name AS doctor_name,p.full_name  AS patient_name,p.email,p.id
         FROM appointments a
      LEFT JOIN doctors d ON a.doctor_id = d.id
      LEFT JOIN users u ON u.id=d.user_id
      LEFT JOIN users p ON a.user_id = p.id
      WHERE a.id = ? `, [appointment_id]);
      if(rows.length>0){
      medications = rows.map((row) => {
        try {
          if (row.dosage_intake_timing) {
            row.dosage_intake_timing = JSON.parse(row.dosage_intake_timing);
          }
          row.created_at = formatLocalDate(row.created_at);
        } catch (_) {}
        return row;
      });
      const medemail = user.email;
      const meduser = user.patient_name;
      const meddoc = user.doctor_name;
      if(medemail){
      const sendmedemail = newMedicationsAddedEmail({
  medemail,
  meduser,
  medications,
  meddoc,
});
 ;setTimeout(async () => {
  try {
    
const res = await sendEmail(sendmedemail);
await sendNotification(user.id,"Medications Added","New Medications Added to your records" ,null,"medications",branch_id);
 } catch (err) {
    console.error("Background task error:", err);
  }
},0);
      }

    }
  };
 ;setTimeout(async () => {
  try {
     if(receptionists.length>0){
           for (const user of receptionists){
                await sendNotification(user.id,"Appointment Status Updated",notification_body,appointment_id,"appointment",branch_id);
          }
          }
          if(doctor_id && doctors.length>0){
            await sendNotification(doctors[0].id,"Appointment Status Updated",notification_body,appointment_id,"appointment",branch_id); 
          }
          await sendNotification(users_id,"Appointment Status Updated",`Your `+notification_body,appointment_id,"appointment",branch_id);

          // Notify Super Admin (1), Executive (6), Customer Care (8)
          const [staffUsers] = await db.query(
            `SELECT id FROM users WHERE role_id IN (1, 6, 8) AND status = 0 AND delete_status = 0`
          );
          for (const s of staffUsers) {
            if (s.id) {
              try {
                await sendNotification(s.id, "Appointment Status Updated", notification_body, appointment_id, "appointment", branch_id);
              } catch (errNotif) {
                console.error(`Error sending status notification to user ${s.id}:`, errNotif.message);
              }
            }
          }

    response = await sendEmail(emailData);
     } catch (err) {
    console.error("Background task error:", err);
  }
},0);
    return res
      .status(200)
      .json({ success: true, message: "Appointment status updated" });
  } catch (error) {
    console.error("Error updating appointment status:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  }
};
const appointmentReschedule = async (req, res,next) => {
  const incomingAppointmentId = req.body.appointment_id;
  const rescheduled_date = req.body.rescheduled_date || req.body.reschedule_date;
  const rescheduled_time_slot = req.body.rescheduled_time_slot || req.body.reschedule_time_slot;
  if (!incomingAppointmentId || !rescheduled_date || !rescheduled_time_slot) {
    return res
      .status(200)
      .json({ success: false, message: "Required feilds are missing" });
  }
  try {
    let doctor_id = "";
    if (!incomingAppointmentId) {
      return res
        .status(400)
        .json({ message: "Missing appointment_id for rescheduling" });
    }

    const [existingAppointment] = await db.query(
      "SELECT * FROM appointments WHERE id = ? AND status IN(0,2)",
      [incomingAppointmentId]
    );

    if (
      existingAppointment.length === 0 ||
      existingAppointment[0].check_in_status === 1 ||
      existingAppointment[0].check_in_status === 2
    ) {
      return res
        .status(200)
        .json({ message: "Appointment cannot be rescheduled" });
    }
    doctor_id = req.body.doctor_id || existingAppointment[0].doctor_id;

    const [existingReschedules] = await db.query(
      "SELECT * FROM appointments_reschedule WHERE appointment_id = ? AND status=0 AND delete_status = 0 ORDER BY created_at DESC LIMIT 1",
      [incomingAppointmentId]
    );

    if (existingReschedules.length > 0) {
      await db.query(
        "UPDATE appointments_reschedule SET status = 2 WHERE id = ?",
        [existingReschedules[0].id]
      );
    } else {
      await db.query("UPDATE appointments SET status = 2 WHERE id = ?", [
        incomingAppointmentId,
      ]);
    }

    await db.query(
      `INSERT INTO appointments_reschedule
         (appointment_id, branch_id, user_id, doctor_id, status, rescheduled_date, rescheduled_time_slot)
         VALUES (?, ?, ?, ?, 0, ?, ?)`,
      [
        incomingAppointmentId,
        existingAppointment[0].branch_id,
        existingAppointment[0].user_id,
        doctor_id,
        rescheduled_date,
        rescheduled_time_slot,
      ]
    );

    let emailData;
    const [[patientInfo]] = await db.query(
      `SELECT a.appointment_id, a.appointment_date, a.appointment_time_slot,
              COALESCE(a.email, u.email) AS email, u.full_name
       FROM appointments a
       LEFT JOIN users u ON a.user_id = u.id
       WHERE a.id = ?`,
      [incomingAppointmentId]
    );
    if (patientInfo && patientInfo.email) {
      const rescheduledDateTime = formatLocalDate(rescheduled_date) + "," + convertTo12HourFormat(rescheduled_time_slot);
      emailData = appointmentStatusUpdateEmail({
        email: patientInfo.email,
        userName: patientInfo.full_name,
        appointmentId: patientInfo.appointment_id || incomingAppointmentId,
        appointmentDateTime: formatLocalDate(patientInfo.appointment_date),
        appointment_time_slot: convertTo12HourFormat(patientInfo.appointment_time_slot),
        rescheduledDateTime,
        updatedStatus: "Scheduled"
      });
    }

    (async () => {
      try {
        let rescheduledByName = req.user?.full_name || req.user?.name;
        if (!rescheduledByName && req.user?.id) {
          try {
            const [u] = await db.query("SELECT full_name FROM users WHERE id = ?", [req.user.id]);
            if (u[0]) rescheduledByName = u[0].full_name;
          } catch (uErr) {}
        }
        await broadcastRescheduleNotificationsAndEmails({
          incomingAppointmentId,
          appointmentId: existingAppointment[0].appointment_id || incomingAppointmentId,
          patientUserId: existingAppointment[0].user_id,
          patientName: patientInfo?.full_name || "Patient",
          patientEmail: patientInfo?.email,
          originalDateTime: `${formatLocalDate(patientInfo?.appointment_date)}, ${convertTo12HourFormat(patientInfo?.appointment_time_slot)}`,
          rescheduledDateTime: `${formatLocalDate(rescheduled_date)}, ${convertTo12HourFormat(rescheduled_time_slot)}`,
          doctorId: doctor_id,
          branchId: existingAppointment[0].branch_id,
          rescheduledByName: rescheduledByName || "Clinic Staff",
          emailData,
        });
      } catch (bgErr) {
        console.error("Background reschedule notification error:", bgErr);
      }
    })();

    return res.status(200).json({
      success: true,
      message: "Appointment rescheduled successfully",
    });
  } catch (error) {
    console.error("Error rescheduling appointment:", error);
    // return res.status(500).json({ message: "Internal server error." });
    error.module = "appointments";
    next(error);
  }
};

// Follow Up Appointments
// follow_up_status 0:no_follow_Ups
//                  1:Has Follow Ups
//                  2 :Is a follow Up
// status in followups table
//                  0:pending
//                  1:appointment_booked
//                  2:no_show
//                  3:completed

 const appointmentStatusUpdateEmail = ({
  email,
  userName,
  appointmentId,
  appointmentDateTime,
  rescheduledDateTime = null,
  appointment_time_slot,
  updatedStatus
}) => {
  const emailSubject = rescheduledDateTime
    ? "Appointment Re-Scheduled – ATIDI NRI CARE"
    : updatedStatus === "Cancelled"
    ? "Appointment Cancelled – ATIDI NRI CARE"
    : updatedStatus
    ? `Appointment ${updatedStatus} – ATIDI NRI CARE`
    : "Appointment Status Updated – ATIDI NRI CARE";

  return {
    to: email,
    subject: emailSubject,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <p>Hello <strong>${userName}</strong>,</p>

        
        ${rescheduledDateTime
          ? `<p>Your appointment has been Re-scheuled.</p>`
          :`<p>The status of your appointment has been updated.</p>`}
        <p><strong>Updated Appointment Details:</strong></p>
        <ul>
          <li><strong>Appointment ID:</strong> ${appointmentId}</li>
          <li><strong>Appointment Date:</strong> ${appointmentDateTime}</li>
          <li><strong>Appointment Time Slot:</strong> ${appointment_time_slot}</li>
          ${
            rescheduledDateTime
              ? `<li><strong>Rescheduled Date & Time:</strong> ${rescheduledDateTime}</li>`
              : ""
          }
          <li><strong>Status:</strong> ${updatedStatus}</li>
        </ul>

        <p>If you have any questions regarding this update, please reach out to our support team.</p>

        <p>
          📞 Support: ${process.env.BREVO_SUPPORT_CONTACT_NUMBER || "7075703124"}<br>
          📧 Email: <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL || "support@atidinricare.com"}">${process.env.BREVO_SUPPORT_EMAIL || "support@atidinricare.com"}</a>
        </p>

        <p>Thank you for choosing ATIDI NRI CARE,<br>

        <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
      </div>
    `
  };
};

const staffAppointmentCancellationEmail = ({
  email,
  recipientName,
  patientName,
  appointmentId,
  appointmentDateTime,
  appointment_time_slot,
  clinicName,
  doctorName,
  cancelledBy,
}) => {
  return {
    to: email,
    subject: `Appointment Cancelled - ${appointmentId} (${patientName}) – ATIDI NRI CARE`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333; max-width: 600px; margin: 0 auto; border: 1px solid #e5e7eb; border-radius: 8px; padding: 20px;">
        <h2 style="color: #dc2626; margin-top: 0;">Appointment Cancelled</h2>
        <p>Hello <strong>${recipientName || "Team"}</strong>,</p>
        <p>An appointment has been cancelled. Below are the details:</p>
        
        <table style="width: 100%; border-collapse: collapse; margin: 15px 0;">
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280; width: 40%;"><strong>Appointment ID:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; font-weight: bold; color: #111827;">${appointmentId}</td>
          </tr>
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Patient Name:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; font-weight: bold; color: #111827;">${patientName}</td>
          </tr>
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Appointment Date:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${appointmentDateTime}</td>
          </tr>
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Time Slot:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${appointment_time_slot}</td>
          </tr>
          ${clinicName ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Clinic / Hospital:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${clinicName}</td>
          </tr>` : ""}
          ${doctorName ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Doctor:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #111827;">${doctorName}</td>
          </tr>` : ""}
          ${cancelledBy ? `
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Cancelled By:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #dc2626; font-weight: bold;">${cancelledBy}</td>
          </tr>` : ""}
          <tr>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #6b7280;"><strong>Status:</strong></td>
            <td style="padding: 8px; border-bottom: 1px solid #f3f4f6; color: #dc2626; font-weight: bold;">Cancelled</td>
          </tr>
        </table>

        <p style="margin-top: 20px; color: #6b7280; font-size: 13px;">This is an automated notification from ATIDI NRI CARE portal.</p>
        <p style="margin-bottom: 0;">Regards,<br><strong>ATIDI NRI CARE Team</strong></p>
      </div>
    `
  };
};

const newMedicationsAddedEmail = ({
  medemail,
  meduser,
  medications = [],
  meddoc
}) => {
  const medicationList = medications
    .map((med, index) => `<li><strong>${index + 1}. ${med.medication_name}</strong></li>`)
    .join("");

  return {
    to: medemail,
    subject: "New Medications Added – ATIDI NRI CARE",
    htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <p>Hello <strong>${meduser}</strong>,</p>

        <p>New medications have been added to your records:</p>

        <ul style="background:#f9f9f9; padding:12px; border-radius:6px; border:1px solid #ddd;">
          ${medicationList}
        </ul>

        <p><strong>Added By:</strong> ${meddoc}</p>

        <p>Please review your updated medication details in your patient account.</p>
        <p>If you have any questions, feel free to reach out to your healthcare provider.</p>

        <p>
          📞 Support: ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
          📧 Email: <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a>
        </p>

        <p>Stay healthy,<br>
        
        <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
      </div>
    `,
  };
};

//Analytics

//Doctor reports

const getAllDoctorAppointmentReports = async (req, res,next) => {
  const currentUser = req.user;
  const {
    patient_search = "",
    status,
    checked_in_status,
    doctor_id,
    date_range,
    branch_id = null,
  } = req.body;
  try {
    const params = [];
    let baseCondition = "a.delete_status = 0";
    // Role-based filtering
    if ((currentUser.role_id === 1 || currentUser.role_id === 6 ) && branch_id) {
      baseCondition += " AND a.branch_id = ?";
      params.push(branch_id);
    } else if (currentUser.role_id === 2) {
      baseCondition += " AND a.branch_id = ?";
      params.push(currentUser.branch_id);
    } else if (currentUser.role_id === 3) {
      baseCondition += " AND a.branch_id = ?";
      params.push(currentUser.branch_id);
    } else if (currentUser.role_id === 5) {
      baseCondition += " AND a.branch_id = ?";
      params.push(currentUser.branch_id);
    } else{
      return res.status(401).json({success:false,message:"unauthorized"});
    }
    // else if (currentUser.role_id === 4) {
    //   const [getdoctorId] = await db.query(
    //     `SELECT id FROM doctors WHERE user_id =?`,
    //     [currentUser.id]
    //   );
    //   baseCondition += " AND a.doctor_id = ?";
    //   params.push(getdoctorId[0].id);
    // }

    if (patient_search && patient_search.trim()) {
      baseCondition +=
        " AND (p.full_name LIKE ? OR p.email LIKE ? OR p.phone_number LIKE ? OR a.appointment_id LIKE ?)";
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }
    if (status !== null && status !== undefined && status !== "") {
      baseCondition += " AND a.status = ?";
      params.push(status);
    }
    if (
      checked_in_status !== null &&
      checked_in_status !== undefined &&
      checked_in_status !== ""
    ) {
      baseCondition += " AND a.checked_in_status = ?";
      params.push(checked_in_status);
    }
    if (doctor_id ) {
      baseCondition += " AND a.doctor_id = ?";
      params.push(doctor_id);
    }

    
        const now = new Date();
const curDate = now.toISOString().slice(0, 10);
const curTime = now.toTimeString().slice(0, 5);
let startDate='1970-01-01', endDate=curDate;
// console.log("s",startDate,"e",endDate);

// console.log("Current Date:", curDate); 
// console.log("Current Time:", curTime)

    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      }
      else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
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
) ` ;
        params.push(start, end, start, end);
      }
     // console.log(startDate,endDate);
    }
    //  else {
    //   const todayStr = new Date().toISOString().split("T")[0];
    //   baseCondition += ` AND DATE(IFNULL(ar.rescheduled_date, a.appointment_date)) BETWEEN  ? AND ?`;
    //   params.push(startDate,todayStr);
    // }
  

   
    let recordcountquery = `
      SELECT 
        COUNT(a.id) AS record_count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      WHERE  ${baseCondition}
    `;
    const [[recordcount]] = await db.query(recordcountquery,params);
   // console.log(recordcount);
    let query = `
      SELECT 
        a.id, a.appointment_id, a.status, a.checked_in_status,a.appointment_type,a.follow_up_status,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id,a.doctor_id) AS doctor_id,
        a.reason_to_visit, a.user_id, a.branch_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      WHERE  ${baseCondition}
      ORDER BY 
    CASE 
        WHEN (a.status IN (0,2)) 
             AND (CASE WHEN a.status=2 THEN ar.rescheduled_date ELSE a.appointment_date END) >= CURDATE()
        THEN 0
        ELSE 1
    END,
    appointment_date ASC,
    appointment_time_slot ASC
    `;

      const [appointmentscount] = await db.query(query, params);
    const [appointments] = await db.query(query, params);
   // console.log("applen",appointments.length)
    let scheduledCount = 0;
    let checkInCount = 0;
    let engagedCount = 0;
    let completedCount = 0;
    let noShowCount = 0;
    let cancelledCount = 0;
    const formattedAppointmentscount = await Promise.all(
      appointmentscount.map(async (appt) => {

        // Scheduled count: appointments with status = 0 and checked_in_status = 0
        if ( (appt.status === 0 || appt.status === 2) && (appt.checked_in_status !== 1 && appt.checked_in_status !== 2 )) {
          scheduledCount++;
        }

        // Check-in count: if checked_in_status is 1
        if (appt.checked_in_status === 1) {
          checkInCount++;
        }

        // Engaged count: if checked_in_status is 2
        if (appt.status == 0 && appt.checked_in_status === 2) {
          engagedCount++;
        }

        // Completed count: if status is 1
        if (appt.status === 1 || appt.status === 4) {
          completedCount++;
        }

        // No-show count: check rescheduled appointments
        if (appt.status === 3) {
          noShowCount++;
        }
        if (appt.status === 5) {
          cancelledCount++; //cancelled
        }

        
      })
    );
    const formattedAppointments = await Promise.all(
      appointments.map(async (appt) => {
        const user = await getUsersByIds([appt.user_id]);
        const doctor = await getDoctor({ doctor_id: appt.doctor_id });
        const branch = await getClinics({ id: appt.branch_id });

        let current_status = "";
        if (appt.status === 0 && appt.checked_in_status === 0) {
          current_status = "scheduled"; //scheduled
        } else if (appt.status === 0 && appt.checked_in_status === 1) {
          current_status = "checked_in"; //checked_in
        } else if (appt.status === 0 && appt.checked_in_status === 2) {
          current_status = "engaged"; //engaged
        } else if (checked_in_status === 1) {
          current_status = "checked_in"; //checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 0) {
          current_status = "rescheduled"; //rescheduled but not checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 1) {
          current_status = "checked_in"; //rescheduled & checked_in
        } else if (appt.status === 2 && appt.checked_in_status === 2) {
          current_status = "engaged"; //rescheduled & engaged
        } else if (appt.status === 4) {
          current_status = "completed"; //rescheuled & completed
        } else if (appt.status === 5) {
          current_status = "cancelled"; //cancelled
        } else if (appt.status === 1) {
          current_status = "completed"; //completed
        } else if (appt.status === 3) {
          current_status = "No Show";
        } else {
          current_status = "others";
        }
        let appointmentType = "Old";

        if (appt.follow_up_status === 2) {
          appointmentType = "Running";
        } else {
          const [history] = await db.query(
            `SELECT COUNT(*) as count 
     FROM appointments 
     WHERE user_id = ? AND branch_id = ? AND delete_status = 0 AND id < ?`,
            [appt.user_id, appt.branch_id, appt.id]
          );

          if (history[0].count === 0) {
            appointmentType = "New";
          }
        }
        return {
          appointmentDetails: {
            id: appt.id,
            appointment_id: appt.appointment_id,
            appointment_date: appt.appointment_date,
            appointment_time_slot: appt.appointment_time_slot,
            appointment_type: appt.appointment_type,
            reason_to_visit: appt.reason_to_visit,
            checked_in_status: current_status,
            pending_billing: 0,
            type: appointmentType,
          },
          user,
          doctor,
          branch,
        };
      })
    );

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Appointments');
 worksheet.columns = [
      { header: 'APT ID', key: 'apt_id', width: 25 },
      { header: 'Patient Name', key: 'patient_name', width: 15 },
      { header: 'Patient Phone Number', key: 'patient_phone_number', width: 15 },
      { header: 'Appointment Date & Time', key: 'appointment_datetime', width: 12 },
      { header: 'Status', key: 'status', width: 12 },
      { header: 'Doctor Name', key: 'doctor_name', width: 12 },
    ];
formattedAppointments.forEach(apt => {
  //console.log(apt.appointmentDetails.checked_in_status);
  worksheet.addRow({
    apt_id: apt.appointmentDetails.appointment_id,
    patient_name: apt.user?.[0]?.full_name || "-",
    patient_phone_number: apt.user?.[0]?.phone_number || "-",
    appointment_datetime: `${apt.appointmentDetails.appointment_date} ${","} ${apt.appointmentDetails.appointment_time_slot || ""}`,
    
    status: apt.appointmentDetails.checked_in_status, // already human readable
    doctor_name: apt.doctor?.[0]?.full_name || "-"
  });
});
    // return res.status(200).json({
    //   success: true,
    //   message: "data fetched successfully",
    //   page_count:recordcount.record_count?Math.ceil(recordcount.record_count/10):0,
    //   data: formattedAppointments,
    //   counts: {
    //     scheduled_count: scheduledCount,
    //     check_in_count: checkInCount,
    //     engaged_count: engagedCount,
    //     completed_count: completedCount,
    //     no_show_count: noShowCount,
    //     cancelled_count: cancelledCount,
    //     total_count:
    //       scheduledCount +
    //       checkInCount +
    //       engagedCount +
    //       completedCount +
    //       noShowCount +
    //       cancelledCount,
    //   },
    // });
     res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename=appointments_report.xlsx');

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Error fetching appointments:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "analytics";
    next(error);
  }
};

module.exports = {
  appointmentStatusUpdateEmail,
  addOrUpdateAppointment,
  deleteAppointment,
  getAppointment,
  getAllAppointments,
  updateAppointmentStatus,
  updateDiagnosis,
  aptCompleted,
  appointmentReschedule,
  getFollowupAppointmentDetails,
  appointmentStatusUpdateEmail,
  getAllDoctorAppointmentReports,
  bookAppointment
};
