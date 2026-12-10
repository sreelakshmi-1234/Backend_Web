const db = require("../../db");
require("dotenv").config();
const {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
} = require("../../utils/brevoService");
const {generateTodayAppointmentsPDF} = require("../../utils/invoiceHelper");
const {sendNotification} = require('../../utils/sendNotification');
const { formatLocalDate } = require("../../utils/timeChange");
const { sendMsg91SMS } = require("../../utils/msg91");
const fs = require("fs");
const path = require("path");
const axios = require('axios');
const moment = require("moment");
function getIndiaDateTime() {
  const now = new Date();

  // Convert to IST
  const indiaTimeString = now.toLocaleString("en-US", {
    timeZone: "Asia/Kolkata",
  });
  const indiaDate = new Date(indiaTimeString);

  // Format date as YYYY-MM-DD
  const date =
    indiaDate.getFullYear() +
    "-" +
    String(indiaDate.getMonth() + 1).padStart(2, "0") +
    "-" +
    String(indiaDate.getDate()).padStart(2, "0");

  // Format time as HH:mm:ss
  const time =
    String(indiaDate.getHours()).padStart(2, "0") +
    ":" +
    String(indiaDate.getMinutes()).padStart(2, "0") +
    ":" +
    String(indiaDate.getSeconds()).padStart(2, "0");

  return { date, time };
}
const getnoshowappointments = async () => {
  try {
    const { date: todaydate } = getIndiaDateTime();
    const [getnoshow] = await db.query(
      `SELECT u.id,u.email,a.id  as aptid,u.full_name,a.appointment_id as appointment_id,
IFNULL(ar.rescheduled_date, a.appointment_date) AS apt_date,  
IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) as time_slot,follow_up_status
 FROM  appointments a
          LEFT JOIN appointments_reschedule ar 
              ON a.status = 2
            AND ar.appointment_id = a.id
            AND ar.status = 0 
            AND ar.delete_status = 0
         LEFT JOIN users u ON u.id = a.user_id
          WHERE 
             a.delete_status = 0
            AND a.status IN(0,2) AND a.checked_in_status=0
            AND IFNULL(ar.rescheduled_date, a.appointment_date) < ?
               `,
      [todaydate]
    );
    for (const item of getnoshow) {
      if (item.email) {
        const response = await sendEmail({
          to: item.email, // recipient email
          subject: "Appointment Status Updated – ATIDI NRI CARE",
          htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${item.full_name}</strong>,</p>

      <p>The status of your appointment has been updated.</p>

      <h3>Updated Appointment Details:</h3>
      <p><strong>Appointment ID:</strong> ${item.appointment_id}</p>
      <p><strong>Appointment Date & Time:</strong> ${formatLocalDate(
        item.apt_date
      )} ${item.time_slot} </p>
      <p><strong>Status:</strong>No Show</p>

      <p>If you have any questions regarding this update, please reach out to our support team.</p>

      <p><strong>📞 Support:</strong> ${
        process.env.BREVO_SUPPORT_CONTACT_NUMBER
      }<br>
      <strong>📧 Email:</strong> <a href="mailto:${
        process.env.BREVO_SUPPORT_EMAIL
      }">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

      <p>Thank you for choosing ATIDI NRI CARE,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
        });
      }
      if(item.follow_up_status===2){
        await db.query(`UPDATE followup SET appointment_id=NULL ,appointment_status=0 WHERE appointment_id=?`,[item.aptid])
      }
    }
      
    await db.query(
      `UPDATE appointments a
          LEFT JOIN appointments_reschedule ar
              ON a.status = 2
            AND ar.appointment_id = a.id
            AND ar.status = 0
            AND ar.delete_status = 0
          SET a.status = 3,ar.status = IF(ar.id IS NOT NULL, 3, ar.status)
          WHERE
             a.delete_status = 0
            AND a.status IN(0,2) AND a.checked_in_status=0
            AND
                  IFNULL(ar.rescheduled_date, a.appointment_date) < ?
               `,
      [todaydate]);
    return { success: true };
  } catch (err) {
    console.log("err message", err);
    return { success: true };
  }
};

// const followupaptmails = async () => {
//   try {
//     const { date: todaydate } = getIndiaDateTime();
//     const [getupcomingvisits] = await db.query(
//       `SELECT u.id,u.full_name,u.email,u.phone_number,ut.appointment_id,
//       du.full_name AS doctor_name,c.clinic_location,tv.visit_date
//        FROM treatment_visits tv
//        LEFT JOIN user_treatments ut ON tv.treatment_id = ut.id
//        LEFT JOIN clinics c ON ut.branch_id=c.id
//        LEFT JOIN doctors d ON d.id=ut.doctor_id
//        LEFT JOIN users du ON d.user_id = du.id
//        LEFT JOIN users u ON ut.user_id = u.id 
//        WHERE DATE(tv.visit_date) = DATE_ADD(DATE(?), INTERVAL 5 DAY) AND tv.status=0
//        `,
//       [todaydate]
//     );
//     if(getupcomingvisits.length>0){
//     for (const item of getupcomingvisits) {
//       if (item.email) {
//         const response = await sendEmail({
//           to: item.email, // recipient email
//           subject: "Follow-Up Visit Scheduled – ATIDI NRIES CARE",
//           htmlContent: `
//     <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
//       <p>Hello <strong>${item.full_name}</strong>,</p>

//       <p>The status of your appointment has been updated.</p>

//       <h3>Your follow-up visit has been scheduled.</h3>
//       <p><strong>Visit Date:</strong> ${item.visit_date}</p>
//       <p><strong>Doctor:</strong> ${item.doctor_name} </p>
//       <p><strong>Location:</strong>${item.clinic_location}</p>
//       <p>Purpose: Follow-up consultation for your ongoing treatment.</p>

//       <p>Please arrive 10–15 minutes early and bring any relevant reports, prescriptions, or test results.</p>

//       <p><strong>📞 Support:</strong> ${
//         process.env.BREVO_SUPPORT_CONTACT_NUMBER
//       }<br>
//       <strong>📧 Email:</strong> <a href="mailto:${
//         process.env.BREVO_SUPPORT_EMAIL
//       }">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

//       <p>Thank you for choosing ATIDI NRIES CARE,<br>
//       <strong>Team ATIDI NRIES CARE PRIVATE LIMITED</strong></p>
//     </div>
//   `,
//         });
//       }
//       if(item.id){
//         const notification_body = `Follow Up Appointment 
//  Date: ${item.visit_date}`;
//       await sendNotification(item.id,"Follow-Up-Appointment",notification_body,item.appointment_id,"appointment");
//       }
//     }
//    }
    
//     return { success: true };
//   } catch (err) {
//     console.log("err message", err);
//     return { success: true };
//   }
// };
const followupaptmails = async () => {
  try {
    const { date: todaydate } = getIndiaDateTime();
    const [getupcomingvisits] = await db.query(
      `SELECT u.id,u.full_name,u.email,u.phone_number,f.appointment_id,
      du.full_name AS doctor_name,c.clinic_location,f.follow_up_appointment_date,c.id AS clinic_id
       FROM followup f
        JOIN appointments a ON a.id=f.main_appointment_id
        JOIN clinics c ON a.branch_id=c.id
        JOIN doctors d ON d.id=a.doctor_id
        JOIN users du ON d.user_id = du.id
        JOIN users u ON a.user_id = u.id 
       WHERE DATE(f.follow_up_appointment_date) = DATE_ADD(DATE(?), INTERVAL 2 DAY) AND f.appointment_status IN (0,4)
       `,
      [todaydate]
    );
    if(getupcomingvisits.length>0){
    for (const item of getupcomingvisits) {
      if (item.email) {
        const response = await sendEmail({
          to: item.email, // recipient email
          subject: "Follow-Up Visit Scheduled – ATIDI NRI CARE",
          htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${item.full_name}</strong>,</p>


      <h3>Your follow-up visit has been scheduled.</h3>
      <p><strong>Visit Date:</strong> ${item.visit_date}</p>
      <p><strong>Doctor:</strong> ${item.doctor_name} </p>
      <p><strong>Location:</strong>${item.clinic_location}</p>
      <p>Purpose: Follow-up consultation for your ongoing treatment.</p>

      <p>Please arrive 10–15 minutes early and bring any relevant reports, prescriptions, or test results.</p>

      <p><strong>📞 Support:</strong> ${
        process.env.BREVO_SUPPORT_CONTACT_NUMBER
      }<br>
      <strong>📧 Email:</strong> <a href="mailto:${
        process.env.BREVO_SUPPORT_EMAIL
      }">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

      <p>Thank you for choosing ATIDI NRI CARE,<br>
      
      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
        });
      }
      if(item.id){
        const notification_body = `Follow Up Appointment 
 Date: ${item.visit_date}`;
      await sendNotification(item.id,"Follow-Up-Appointment",notification_body,item.appointment_id,"appointment",item.clinic_id);
      }
    }
   }
    
    return { success: true };
  } catch (err) {
    console.log("err message", err);
    return { success: true };
  }
};

function cleanFolder(folderPath) {
  if (!fs.existsSync(folderPath)) {
    console.log(`  Folder not found: ${folderPath}`);
    return;
  }

  const files = fs.readdirSync(folderPath);
  const now = Date.now();
  const twoHours = 2 * 60 * 60 * 1000;

  for (const file of files) {
    const filePath = path.join(folderPath, file);
    try {
      const stat = fs.statSync(filePath);

      if (stat.isFile()) {
        const fileAgeInMinutes = (now - stat.mtimeMs) / 1000 / 60; // age in minutes
        if (fileAgeInMinutes > 2) {
          fs.unlinkSync(filePath);
          console.log(` Deleted old file: ${filePath}`);
        }
      }

    } catch (err) {
      console.error(`  Error deleting ${filePath}:`, err.message);
    }
  }
}

const fetchGoogleRating = async (name, location, existingPlaceId = null) => {
  try {
    let placeId = existingPlaceId ? String(existingPlaceId).trim() : null;

    // Only call Find Place if google_place_id is not already stored
    if (!placeId) {
      const placeRes = await axios.get(
        "https://maps.googleapis.com/maps/api/place/findplacefromtext/json",
        {
          params: {
            input: `${name} ${location}`,
            inputtype: "textquery",
            fields: "place_id",
            key: process.env.GOOGLE_API_KEY,
          },
        }
      );
      placeId = placeRes.data?.candidates?.[0]?.place_id || null;
    }

    if (!placeId) return { rating: null, total: null, place_id: null, timings: null };
    const detailsRes = await axios.get(
      "https://maps.googleapis.com/maps/api/place/details/json",
      {
        params: {
          place_id: placeId,
          fields: "rating,user_ratings_total,opening_hours,current_opening_hours",
          key: process.env.GOOGLE_API_KEY,
        },
      }
    );

    const result = detailsRes.data?.result || {};
    return {
      rating: result.rating || null,
      total: result.user_ratings_total || null,
      place_id: placeId || null,
      timings: result.current_opening_hours || null,
    };

  } catch (error) {
    console.error("Google API error:", error.message);
    return { rating: null, total: null, place_id: existingPlaceId || null, timings: null };
  }
};

const updateClinicRating = async () => {
 

  try {
    // Fetch active clinics including saved google_place_id
    const [clinics] = await db.query(
      `SELECT id, clinic_name, clinic_city, clinic_location, google_place_id
       FROM clinics
       WHERE delete_status = 0 AND status = 0`
    );

    if (clinics.length === 0) {
      console.log("No clinics found.");
      return;
    }

    for (const clinic of clinics) {
      const { id, clinic_name, clinic_location, google_place_id } = clinic;

      // Fetch rating (reusing saved google_place_id when available)
      const { rating, total, place_id, timings } = await fetchGoogleRating(
        clinic_name,
        clinic_location,
        google_place_id
      );

      // console.log(`Clinic: ${clinic_name}, Rating: ${rating}, Total: ${total}`);

    
      await db.query(
        `UPDATE clinics SET rating = ?, user_ratings_total = ?,google_place_id=?,google_timings=? WHERE id = ? `,
        [rating, total,place_id,
          timings?.weekday_text?JSON.stringify(timings.weekday_text):null,
           id]
      );
    }

    console.log(" Google Rating Update Completed.");

  } catch (err) {
    console.error("Cron error:", err.message);
  }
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
const generateTodayAppointmentsPDFapi = async (req, res) => {
  try {
    const superAdminEmail = process.env.APPOINTMENTS_EMAIL;
    const todayDate = moment().format("YYYY-MM-DD");

    const query = `
      SELECT 
        a.id,
        a.appointment_id,
        a.clinic_id,
        a.branch_id,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        u.id AS user_id,
        u.full_name AS patient_name,
        u.email AS patient_email,
        CONCAT(u.phone_country_code, u.phone_number) AS patient_phone,
        IFNULL(du.full_name, 'Unassigned') AS doctor_name,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id, a.doctor_id) AS apt_doctor_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON ar.appointment_id = a.id 
        AND a.status IN (1,3,2,4,5) 
        AND ar.status IN (0,1,3,5) 
        AND ar.delete_status = 0
      JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN doctors d ON d.id = IFNULL(ar.doctor_id, a.doctor_id)
      LEFT JOIN users du ON d.user_id = du.id
      WHERE 
        IFNULL(ar.rescheduled_date, a.appointment_date) = ?
        AND a.status IN (0,2)
        AND a.checked_in_status = 0
      ORDER BY  a.clinic_id,a.branch_id ASC,IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) ASC 
    `;

    const [appointments] = await db.query(query, [todayDate]);

    if (!appointments.length) {
      console.log("No appointments found for today");
      return { success: true };
    }

const patientMap = {};

for (const appt of appointments) {
  if (!appt.patient_email || !appt.user_id) continue;

  if (!patientMap[appt.user_id]) {
    patientMap[appt.user_id] = {
      email: appt.patient_email,
      name: appt.patient_name,
      appointments: []
    };
  }

  patientMap[appt.user_id].appointments.push(appt);
}
for (const userId in patientMap) {
  const patientData = patientMap[userId];

  if (!patientData.email) continue;
  
  const appointmentListHTML = patientData.appointments.map(appt => `
      <li>
        <strong>Clinic:</strong> ${appt.clinic_name + (appt.branch_name ? ", " + appt.branch_name : "")}<br>
        <strong>Location:</strong> ${appt.clinic_location}<br>
        ${appt.doctor_name!=="Unassigned"?`<strong>Doctor:</strong> ${appt.doctor_name || "Unassigned"}<br>`:``}
        <strong>Time:</strong> ${formatTimeSlot(appt.appointment_time_slot)}
      </li>
      <br>
  `).join("");

  await sendEmail({
    to: patientData.email,
    subject: "Reminder: Your Appointment is Today – ATIDI NRI CARE",
    htmlContent: `
      <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
        <p>Hello <strong>${patientData.name}</strong>,</p>

        <p>This is a reminder that you have the following appointment(s) scheduled for <strong>today</strong>:</p>

        <ul>
          ${appointmentListHTML}
        </ul>

        <p>Please arrive at least <strong>15 minutes early</strong>.</p>

        <p>
          <strong>Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
          <strong>Email:</strong> ${process.env.BREVO_SUPPORT_EMAIL}
        </p>

        <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
      </div>
    `,
  });
}


   
    if (superAdminEmail) {
      await sendPDFEmail({
        email: superAdminEmail,
        appointments,
        date: todayDate,
        hidePatientContact: false,
      });
    }
const [getcustomercare] = await db.query(`SELECT id,email FROM users WHERE role_id=8 AND status=0 AND delete_status=0`);
if(getcustomercare.length>0){
  for(const user of getcustomercare){
    if(user.email){
      await sendPDFEmail({
        email: user.email,
        appointments,
        date: todayDate,
        hidePatientContact: false,
      });
    }
  }
}


    const clinicIds = [...new Set(appointments.map(a => a.clinic_id))];

    const [clinicAdmins] = await db.query(`
      SELECT ca.clinic_id, u.email
      FROM clinic_admins ca
      JOIN users u ON u.id = ca.user_id
      WHERE ca.user_id = (
          SELECT ca2.user_id
          FROM clinic_admins ca2
          JOIN users u2 ON u2.id = ca2.user_id
          WHERE ca2.clinic_id = ca.clinic_id
            AND u2.status = 0
            AND u2.delete_status = 0
          ORDER BY u2.created_at ASC
          LIMIT 1
      )
      AND ca.clinic_id IN (?)
    `, [clinicIds]);

    for (const admin of clinicAdmins) {
      if (!admin.email) continue;

      const clinicAppointments = appointments.filter(
        a => a.clinic_id === admin.clinic_id
      );

      if (!clinicAppointments.length) continue;

      await sendPDFEmail({
        email: admin.email,
        appointments: clinicAppointments,
        date: todayDate,
        hidePatientContact: true,
      });
    }

    console.log("All appointment PDFs sent successfully");
    return { success: true };

  } catch (error) {
    console.error("PDF generation error:", error);
    return { success: false };
  }
};

async function sendPDFEmail({ email, appointments, date, hidePatientContact }) {
  const filePath = await generateTodayAppointmentsPDF({
    appointments,
    date,
    hidePatientContact,
  });

  const pdfBuffer = fs.readFileSync(filePath);
  const pdfContent = pdfBuffer.toString("base64");

  await sendEmail({
    to: email,
    subject: `Today's Appointments Report`,
    htmlContent: `
      <div style="font-family: Arial, sans-serif;">
        <p>Please find attached today's appointment report.</p>
        <p><strong>Report Date:</strong> ${date} (as of 8:00 AM)</p>
      </div>
    `,
    attachments: [
      {
        name: `todays-appointments-${date}.pdf`,
        content: pdfContent,
      },
    ],
  });

  fs.unlinkSync(filePath);
}

//With Sms
const formatPhone = (code, number) => {
  return `${(code || "+91").replace("+", "")}${number}`;
};

const generateTodayAppointmentsPDFapiwithsms = async (req, res) => {
  try {
    const superAdminEmail = process.env.APPOINTMENTS_EMAIL;
    const todayDate = moment().format("YYYY-MM-DD");

    const query = `
      SELECT 
        a.id,
        a.appointment_id,
        a.clinic_id,
        a.branch_id,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        u.id AS user_id,
        u.full_name AS patient_name,
        u.email AS patient_email,
        CONCAT(u.phone_country_code, u.phone_number) AS patient_phone,
        u.phone_number AS patient_phone_number,
        IFNULL(du.full_name, 'Unassigned') AS doctor_name,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id, a.doctor_id) AS apt_doctor_id
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON ar.appointment_id = a.id 
        AND a.status IN (1,3,2,4,5) 
        AND ar.status IN (0,1,3,5) 
        AND ar.delete_status = 0
      JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN doctors d ON d.id = IFNULL(ar.doctor_id, a.doctor_id)
      LEFT JOIN users du ON d.user_id = du.id
      WHERE 
        IFNULL(ar.rescheduled_date, a.appointment_date) = ?
        AND a.status IN (0,2)
        AND a.checked_in_status = 0
      ORDER BY  a.clinic_id,a.branch_id ASC,IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) ASC 
    `;

    const [appointments] = await db.query(query, [todayDate]);

    if (!appointments.length) {
      console.log("No appointments found for today");
      return { success: true };
    }

const patientMap = {};

for (const appt of appointments) {
  if (!appt.patient_email || !appt.user_id) continue;

  if (!patientMap[appt.user_id]) {
    patientMap[appt.user_id] = {
      email: appt.patient_email,
      name: appt.patient_name,
      appointments: []
    };
  }

  patientMap[appt.user_id].appointments.push(appt);
}
for (const userId in patientMap) {
  const patientData = patientMap[userId];

  if (!patientData.email) continue;
  
  const appointmentListHTML = patientData.appointments.map(appt => `
      <li>
        <strong>Clinic:</strong> ${appt.clinic_name + (appt.branch_name ? ", " + appt.branch_name : "")}<br>
        <strong>Location:</strong> ${appt.clinic_location}<br>
        ${appt.doctor_name!=="Unassigned"?`<strong>Doctor:</strong> ${appt.doctor_name || "Unassigned"}<br>`:``}
        <strong>Time:</strong> ${formatTimeSlot(appt.appointment_time_slot)}
      </li>
      <br>
  `).join("");

  // await sendEmail({
  //   to: patientData.email,
  //   subject: "Reminder: Your Appointment is Today – ATIDI NRI CARE",
  //   htmlContent: `
  //     <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
  //       <p>Hello <strong>${patientData.name}</strong>,</p>

  //       <p>This is a reminder that you have the following appointment(s) scheduled for <strong>today</strong>:</p>

  //       <ul>
  //         ${appointmentListHTML}
  //       </ul>

  //       <p>Please arrive at least <strong>15 minutes early</strong>.</p>

  //       <p>
  //         <strong>Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
  //         <strong>Email:</strong> ${process.env.BREVO_SUPPORT_EMAIL}
  //       </p>

  //       <p>Regards,</p>
  //     <p>Team,</p>
  //     <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
  //     </div>
  //   `,
  // });

  const firstAppt = patientData.appointments[0];

  const phone = formatPhone(
    firstAppt.phone_country_code,
    firstAppt.patient_phone_number
  );
  const [start, end] = formatTimeSlot(firstAppt.appointment_time_slot)
  .split("-")
  .map(s => s.trim());
  // console.log(phone);
  if(firstAppt.phone_country_code == "+91"){
  await sendMsg91SMS({
    phone:phone,
    template_id: process.env.MSG91_TEMPLATE_ID_PATIENT,
    variables: {
      name: patientData.name,
      name2: firstAppt.clinic_name,
      date: todayDate,
      time: start,
    },
  });
}
}





    if (superAdminEmail) {
      await sendPDFEmail({
        email: superAdminEmail,
        appointments,
        date: todayDate,
        hidePatientContact: false,
      });
    }
const [getcustomercare] = await db.query(`SELECT id,email FROM users WHERE role_id=8 AND status=0 AND delete_status=0`);
if(getcustomercare.length>0){
  for(const user of getcustomercare){
    if(user.email){
      await sendPDFEmail({
        email: user.email,
        appointments,
        date: todayDate,
        hidePatientContact: false,
      });
    }
     const [ccUser] = await db.query(
    `SELECT phone_country_code, phone_number FROM users WHERE email=?`,
    [user.email]
  );
 const totalAppointments = appointments.length;

const totalClinics = new Set(
  appointments.map(a => a.clinic_id)
).size;
  if (ccUser.length) {
    const phone = formatPhone(
      ccUser[0].phone_country_code,
      ccUser[0].phone_number
    );
    // console.log(phone)
    if(ccUser[0].phone_country_code=="+91"){
    await sendMsg91SMS({
      phone:"phone",
      template_id: process.env.MSG91_TEMPLATE_ID_CUS_CARE,
      variables: {
        number: totalAppointments,
        number1: totalClinics,
        url: process.env.ADMIN_DASHBOARD_LINK,
      },
    })
  }
  }
}


    const clinicIds = [...new Set(appointments.map(a => a.clinic_id))];

    const [clinicAdmins] = await db.query(`
      SELECT ca.clinic_id, u.email
      FROM clinic_admins ca
      JOIN users u ON u.id = ca.user_id
      WHERE ca.user_id = (
          SELECT ca2.user_id
          FROM clinic_admins ca2
          JOIN users u2 ON u2.id = ca2.user_id
          WHERE ca2.clinic_id = ca.clinic_id
            AND u2.status = 0
            AND u2.delete_status = 0
          ORDER BY u2.created_at ASC
          LIMIT 1
      )
      AND ca.clinic_id IN (?)
    `, [clinicIds]);

    for (const admin of clinicAdmins) {
      if (!admin.email) continue;

      const clinicAppointments = appointments.filter(
        a => a.clinic_id === admin.clinic_id
      );

      if (!clinicAppointments.length) continue;

      await sendPDFEmail({
        email: admin.email,
        appointments: clinicAppointments,
        date: todayDate,
        hidePatientContact: true,
      });

       const count = clinicAppointments.length;
  const branchName = clinicAppointments[0].clinic_name+clinicAppointments[0].branch_name;

  const [adminUser] = await db.query(
    `SELECT full_name,phone_country_code, phone_number FROM users WHERE email=?`,
    [admin.email]
  );

  if (adminUser.length) {
    const phone = formatPhone(
      adminUser[0].phone_country_code,
      adminUser[0].phone_number
    );
    // console.log(phone)
    if(adminUser[0].phone_country_code=="+91"){
    await sendMsg91SMS({
      phone:"phone",
      template_id: process.env.MSG91_TEMPLATE_ID_ADMIN,
      variables: {
        name:adminUser[0].full_name,
        number:count,
        name2: branchName,
        url: process.env.ADMIN_DASHBOARD_LINK,
      },
    });
  }
    }

    console.log("All appointment PDFs sent successfully");
    return { success: true };
  }
  }} catch (error) {
    console.error("PDF generation error:", error);
    return { success: false };
  }
};

module.exports = { getnoshowappointments,
                   followupaptmails,
                   cleanFolder,
                   updateClinicRating,
                   fetchGoogleRating,
                   generateTodayAppointmentsPDFapi,
                  generateTodayAppointmentsPDFapiwithsms,
                };
