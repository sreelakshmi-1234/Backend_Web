const jwt = require("jsonwebtoken");
const db = require("../../db");
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');
const generateOTP = require('../../utils/otpGenerator');
const sendOtpToUser = require('../../utils/sendOtpToUser');
const { configureUpload } = require('../../utils/imageUpload');
const generateAndStoreAuthToken = require('../../utils/authToken');
const { getUsersByIds, getDoctor, getClinics } = require('../../services/getData');

const getallusersdata1 = async (req, res,next) => {
  try {
    const type = req.body.type || req.query.type || 'all'; // support both body and query

    let combinedRaw = [];
if (type === 'clinic_users' || type === 'all') {
  const search = req.body.search?.trim().toLowerCase() || '';
  const filterUserType = req.body.user_type?.toLowerCase() || ''; // 'doctor', 'receptionist', 'admin'

  // Fetch receptionists and doctors
  const [receptionists] = await db.query(`SELECT *, 'receptionist' AS user_type FROM receptionists `);
  const [doctors] = await db.query(`SELECT *, 'doctor' AS user_type FROM doctors`);
  const [clinics] = await db.query(`SELECT *, 'admin' AS user_type FROM clinics`);

  let combinedRaw = [...receptionists, ...doctors, ...clinics];

  // Apply user_type filter
  if (filterUserType) {
    combinedRaw = combinedRaw.filter(item => item.user_type === filterUserType);
  }

  // Collect IDs
  const userIds = combinedRaw.map(row => row.user_id);
  const clinicIds = Array.from(new Set(combinedRaw.flatMap(r => [r.clinic_id, r.branch_id])));

  const [allClinics] = await db.query(`SELECT * FROM clinics WHERE id IN (?)`, [clinicIds]);
  const clinicUserIds = allClinics.map(c => c.user_id);
  const allUserIds = Array.from(new Set([...userIds, ...clinicUserIds]));

  // Fetch all users
  const [users] = await db.query(`SELECT * FROM users WHERE delete_status=0 AND  id IN (?)`, [allUserIds]);

  // Create maps
  const userMap = new Map(users.map(u => [u.id, u]));
  const clinicMap = new Map(allClinics.map(c => [c.id, c]));
  const clinicUserMap = new Map(users.map(u => [u.id, u]));

  // Format response
  let formatted = combinedRaw.map(row => {
    const user = userMap.get(row.user_id) || null;

    let clinic_data = null;
    let branch_data = null;

    if (row.user_type === 'admin' && row.clinic_id !== row.branch_id) {
      const branch = clinicMap.get(row.branch_id);
      const matchedClinic = Array.from(clinicMap.values()).find(
        c => c.branch_id === row.clinic_id
      );

      clinic_data = matchedClinic
        ? {
            ...matchedClinic,
            get_clinic_user: clinicUserMap.get(matchedClinic.user_id) || null,
          }
        : null;

      branch_data = branch
        ? {
            ...branch,
            get_clinic_user: clinicUserMap.get(branch.user_id) || null,
          }
        : null;
    } else {
      const clinic = clinicMap.get(row.clinic_id) || null;
      const branch = row.branch_id && row.branch_id !== row.clinic_id ? clinicMap.get(row.branch_id) : null;

      clinic_data = clinic
        ? {
            ...clinic,
            get_clinic_user: clinicUserMap.get(clinic.user_id) || null,
          }
        : null;

      branch_data = branch
        ? {
            ...branch,
            get_clinic_user: clinicUserMap.get(branch.user_id) || null,
          }
        : null;
    }

    return {
      ...row,
      user,
      clinic_data,
      branch_data,
    };
  });

  // Apply search filter on full_name, email or clinic_name
  if (search) {
    formatted = formatted.filter(item => {
      const fullName = item.user?.full_name?.toLowerCase() || '';
      const email = item.user?.email?.toLowerCase() || '';
      const clinicName = item.clinic_data?.clinic_name?.toLowerCase() || '';
      return (
        fullName.includes(search) ||
        email.includes(search) ||
        clinicName.includes(search)
      );
    });
  }

  return res.status(200).json({ success: true,
    message:"data feteched successfully", data:  formatted.sort((a, b) => b.user_id - a.user_id) });
}

    // Patients only
   if (type === 'patients') {
  const search = req.body.search?.trim() || '';

  let query = `SELECT * FROM users WHERE role_id = 7 AND delete_status=0 ORDER BY created_at DESC`;
  let params = [];

  if (search) {
    query += ` AND (full_name LIKE ? OR email LIKE ? OR phone_number LIKE ?)`;
    const searchPattern = `%${search}%`;
    params.push(searchPattern, searchPattern,searchPattern);
  }

  const [patients] = await db.query(query, params);
  const userIds = patients.map(p => p.id);

  let appointmentsData = [];
  if (userIds.length > 0) {
    [appointmentsData] = await db.query(`
      SELECT 
        user_id,
        COUNT(*) AS appointments_count,
        MAX(created_at) AS latest_appointment_date
      FROM appointments
      WHERE user_id IN (?)
      GROUP BY user_id
    `, [userIds]);
     [treatmentData] = await db.query(`
      SELECT 
        user_id,
        COUNT(id) AS total_treatments
      FROM user_treatments
      WHERE delete_status = 0 AND type = 1 AND user_id IN (?)
      GROUP BY user_id
    `, [userIds]);
  }
  
  const appointmentMap = new Map(
    appointmentsData.map(item => [item.user_id, item])
  );
    const treatmentMap = new Map(treatmentData.map(item => [item.user_id, item.total_treatments]));
  
  const enrichedPatients = patients.map(p => {
    const appt = appointmentMap.get(p.id) || {};
    const totalTreatments = treatmentMap.get(p.id) || 0;
    return {
      ...p,
      appointments_count: appt.appointments_count || 0,
      latest_appointment_date: appt.latest_appointment_date || null,
      total_treatments: totalTreatments 
    };
  });

  return res.status(200).json({ success: true,message:"data feteched successfully", data: enrichedPatients });
}

    return res.status(400).json({ success: false, message: 'Invalid type parameter.' });

  } catch (error) {
    console.error('Error fetching data:', error);
    // return res.status(500).json({ message: 'Internal server error' });
next(error);
  }
};

const getallusersdata = async (req, res,next) => {
  try {
    const type = req.body.type || req.query.type || 'all'; // support both body and query
   const {limit=10,offset=1} = req.body;
   const offsett = (parseInt(offset) - 1) * limit;

    const { clinic_id,status } = req.body;
    let combinedRaw = [];
if (type === 'clinic_users' || type === 'all') {
  const search = req.body.search?.trim().toLowerCase() || '';
  const filterUserType = req.body.user_type?.toLowerCase() || '';

  // Fetch receptionists and doctors
  let recepquery = `SELECT r.*, 'receptionist' AS user_type FROM receptionists r JOIN users u ON r.user_id = u.id WHERE u.delete_status=0`;
  let recepparams = [];
  if(clinic_id) {
    recepquery += ` AND r.branch_id = ?`;
    recepparams.push(clinic_id);
  }
  if(status!==undefined && status!==null) {
    recepquery += ` AND u.status = ?`;
    recepparams.push(status);
  }
  const [receptionists] = await db.query(recepquery, recepparams);
  let docquery = `SELECT d.*, 'doctor' AS user_type FROM doctors d JOIN users u ON d.user_id = u.id AND u.is_a_doctor=0
                              WHERE u.delete_status=0`;
  let docparams = [];
  if(clinic_id) {
    docquery += ` AND d.branch_id = ?`;
    docparams.push(clinic_id);
  }
  if(status!==undefined && status!==null) {
    docquery += ` AND u.status = ?`;
    docparams.push(status);
  }
  const [doctors] = await db.query(docquery, docparams);
  let adminquery = `SELECT c.id,ca.clinic_id,ca.branch_id, 'admin' AS user_type, ca.user_id AS user_id
    FROM clinic_admins ca
    JOIN clinics c  ON ca.branch_id = c.id
    JOIN users u ON ca.user_id = u.id 
    WHERE u.delete_status=0`;
  let adminparams = [];
  if(clinic_id) {
    adminquery += ` AND c.id = ?`;
    adminparams.push(clinic_id);
  }
  if(status!==undefined && status!==null) {
    adminquery += ` AND u.status = ?`;
    adminparams.push(status);
  }
  
  const [clinics] = await db.query(adminquery, adminparams);
  let combinedRaw = [...receptionists, ...doctors, ...clinics];
 //  console.log(receptionists[0]);
 // console.log(doctors[0]);
 // console.log(clinics[0]);
  // Apply user_type filter
  if (filterUserType) {
    combinedRaw = combinedRaw.filter(item => item.user_type === filterUserType);
  }

  // Collect IDs
  const userIds = combinedRaw.map(row => row.user_id).filter(Boolean);

   const clinicIds = Array.from(new Set(combinedRaw.flatMap(r => [r.clinic_id, r.branch_id].filter(Boolean))));
   // const clinicIds = Array.from(new Set(combinedRaw.flatMap(r => [r.id].filter(Boolean))));
//console.log(clinicIds)

  const [allClinics] = await db.query(`SELECT c.*, ca.user_id AS user_id
                                       FROM clinic_admins ca
                                       LEFT JOIN clinics c  ON ca.branch_id = c.id 
                                       WHERE c.id IN (?) `, 
                         [clinicIds.length ? clinicIds : [0]]);
  const clinicUserIds = allClinics.map(c => c.user_id).filter(Boolean);
  const allUserIds = Array.from(new Set([...userIds, ...clinicUserIds]));

  // Fetch all users
  // const [users] = await db.query(`SELECT * FROM users WHERE  id IN (?)`, [allUserIds.length ? allUserIds : [0]]);
  const [users] = await db.query(`SELECT id,role_id,full_name,phone_number,email,phone_country_code,gender,dob,alternate_phone_number,
                                  alternate_phone_number_country_code,blood_group,profile,occupation,origin_country,country,address,
                                  permenant_address,is_nri,is_a_doctor,status
     FROM users WHERE  id IN (?)`, [allUserIds.length ? allUserIds : [0]]);

  // Create maps
  const userMap = new Map(users.map(u => [u.id, u]));
  const clinicMap = new Map(allClinics.map(c => [c.id, c]));
  const clinicUserMap = new Map(users.map(u => [u.id, u]));

  // Format response
  let formatted = combinedRaw.map(row => {
    const user = userMap.get(row.user_id) || null;

    let clinic_data = null;
    let branch_data = null;

    if (row.user_type === 'admin' && row.clinic_id !== row.branch_id) {
      const branch = clinicMap.get(row.branch_id);
      const matchedClinic = Array.from(clinicMap.values()).find(c => c.branch_id === row.clinic_id);

      clinic_data = matchedClinic
        ? { ...matchedClinic, get_clinic_user: clinicUserMap.get(matchedClinic.user_id) || null }
        : null;

      branch_data = branch
        ? { ...branch, get_clinic_user: clinicUserMap.get(branch.user_id) || null }
        : null;
    } else {
      // const clinic = clinicMap.get(row.clinic_id) || null;
      //const branch = row.branch_id && row.branch_id !== row.clinic_id ? clinicMap.get(row.branch_id) : null;
       const clinic = clinicMap.get(row.branch_id) || null;
      clinic_data = clinic
        ? { ...clinic, get_clinic_user: clinicUserMap.get(clinic.user_id) || null }
        : null;

      // branch_data = branch
      //   ? { ...branch, get_clinic_user: clinicUserMap.get(branch.user_id) || null }
      //   : null;
    }

    return { ...row, user, clinic_data, 
      // branch_data 
    };
  });

  // Apply search filter
  if (search) {
    formatted = formatted.filter(item => {
      const fullName = item.user?.full_name?.toLowerCase() || '';
      const email = item.user?.email?.toLowerCase() || '';
      const clinicName = item.clinic_data?.clinic_name?.toLowerCase() || '';
      return fullName.includes(search) || email.includes(search) || clinicName.includes(search);
    });
  }

  const totalRecords = formatted.length;
  const paginatedData = formatted
    .sort((a, b) => b.user_id - a.user_id)
    .slice(offsett, offsett + limit);

  return res.status(200).json({
    success: true,
    message: "data fetched successfully",
    page_count: totalRecords?Math.ceil(totalRecords/10):0,
    total_records: totalRecords,
    data: paginatedData
  });
}


    // Patients only
   if (type === 'patients') {
  const search = req.body.search?.trim() || '';
  const date_range = req.body.date_range || '';
          const now = new Date();
const curDate = now.toISOString().slice(0, 10);
const curTime = now.toTimeString().slice(0, 5);
let startDate='1970-01-01', endDate=curDate;
    
  let query = `SELECT DISTINCT a.user_id,u.* FROM appointments a 
  JOIN  users u ON u.id=a.user_id
  LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
  WHERE u.role_id = 7 AND u.delete_status=0 
  `;
  let params = [];
  // for pagenation
  let recordcountquery = `SELECT COUNT(DISTINCT a.user_id)  AS record_count FROM appointments a 
  LEFT JOIN  users u ON u.id=a.user_id
  LEFT JOIN appointments_reschedule ar 
        ON  ar.appointment_id = a.id AND a.status IN(3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
  WHERE u.role_id = 7 AND u.delete_status=0 `;
  if(clinic_id){
    query += ` AND a.branch_id = ? `;
    recordcountquery+=` AND a.branch_id = ? `;
    params.push(clinic_id);
  }
  if(status!==undefined && status!==null){
    query += ` AND u.status = ? `;
    recordcountquery+=` AND u.status = ? `;
    params.push(status);
  }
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
            query += ` AND (
      IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
    )`;
    recordcountquery+=` AND (
      IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
    )`;
    params.push(start, end);
      }
    }
    
  
  if (search) {
    query += ` AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)`;
    recordcountquery+=` AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)`;
    const searchPattern = `%${search}%`;  
    params.push(searchPattern, searchPattern,searchPattern);
  }
 recordcountquery+=`ORDER BY u.created_at DESC`
  const [[recordcount]]= await  db.query(recordcountquery,params);
  query+=`ORDER BY u.created_at DESC LIMIT ? OFFSET ? `;
  params.push(limit,offsett);
  const [patients] = await db.query(query, params);
  const userIds = patients.map(p => p.id);

  let appointmentsData = [];
  let treatmentData=[];
  if (userIds.length > 0) {
    [appointmentsData] = await db.query(`
      SELECT 
        user_id,
        COUNT(*) AS appointments_count,
        MAX(created_at) AS latest_appointment_date
      FROM appointments
      WHERE user_id IN (?)
      GROUP BY user_id
    `, [userIds]);
     [treatmentData] = await db.query(`
      SELECT 
        user_id,
        COUNT(id) AS total_treatments
      FROM user_treatments
      WHERE delete_status = 0 AND type = 1 AND user_id IN (?)
      GROUP BY user_id
    `, [userIds]);
    
  }
  
  const appointmentMap = new Map(
    appointmentsData.map(item => [item.user_id, item])
  );
    const treatmentMap = new Map(treatmentData.map(item => [item.user_id, item.total_treatments]));
  
  const enrichedPatients = await Promise.all( patients.map(async(p) => {
    const appt = appointmentMap.get(p.id) || {};
    const totalTreatments = treatmentMap.get(p.id) || 0;
    const [[relationcounts]] = await db.query(`
      SELECT COUNT(id) AS relations_count FROM relations WHERE parent_id=? `,[p.id])
    return {
      ...p,
      appointments_count: appt.appointments_count || 0,
      latest_appointment_date: appt.latest_appointment_date || null,
      total_treatments: totalTreatments ,
      relation_count:relationcounts?relationcounts.relations_count?relationcounts.relations_count:0:0,
    };
  }));

  return res.status(200).json({
           success: true,
           message:"data feteched successfully",
           page_count:recordcount.record_count?Math.ceil(recordcount.record_count/10):0,
           total_records: recordcount?.record_count || 0,
            data: enrichedPatients });
}

    return res.status(400).json({ success: false, message: 'Invalid type parameter.' });

  } catch (error) {
    console.error('Error fetching data:', error);
    // return res.status(500).json({ message: 'Internal server error' });
    next(error);
  }
};

const getalldatareports = async (req, res,next) => {
  const { date_range } = req.body;
  try {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');
    const formattedToday = `${yyyy}-${mm}-${dd}`;

    let startDate = null;
    let endDate = null;

    // Date range handling
    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        // specific date, fetch upto and including this date
        startDate = '1900-01-01';
        endDate = date_range;
      } else {
        switch (date_range) {
          case 'today': {
            const todayStr = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()))
              .toISOString().split('T')[0];
            startDate = endDate = todayStr;
            console.log(startDate);
            console.log(typeof(startDate));
            break;
          }
          case 'this_week': {
            const day = today.getUTCDay() || 7;
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - day + 1));
            endDate = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate() + 6));
            break;
          }
          case 'next_week': {
            const day = today.getUTCDay() || 7;
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - day + 8));
            endDate = new Date(Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate() + 6));
            break;
          }
          case 'this_month': {
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          }
          case 'last_month': {
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
            break;
          }
          default:
            return res.status(400).json({ message: 'Invalid date_range value' });
        }
        // Convert Date objects to string
        if(typeof(startDate)!= "string"){
        startDate = startDate.toISOString().split('T')[0];
        }
        if(typeof(endDate)!= "string"){
        endDate = endDate.toISOString().split('T')[0];
        }
      }
      //console.log(startDate);
    }
    // Total appointments with status = 1
    const [totalAppointments] = await db.query(
      `SELECT COUNT(*) AS total FROM appointments WHERE delete_status = 0 `,
      
    );

    // Today's appointments
    const [todayAppointments] = await db.query(
      `SELECT  COUNT(*) AS today FROM appointments a
      LEFT JOIN appointments_reschedule ar 
          ON ar.appointment_id = a.id 
          AND ar.status IN (0,1,3,5) 
         AND ar.delete_status = 0 WHERE a.status IN (0,2,3,4,5) AND IFNULL(ar.rescheduled_date, a.appointment_date) = ?`,
      [formattedToday]
    );

    // Active clinics
    const [activetotalClinics] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 AND delete_status=0 AND clinic_id IS NOT NULL AND branch_id IS NOT NULL ${startDate && endDate ? 'AND DATE(created_at) BETWEEN ? AND ?' : ''}`,
      startDate && endDate ? [startDate, endDate] : []
    );

    // All clinics
    const [getallClinics] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status IN (0,1) AND delete_status=0 `,
    );

    // Inactive clinics
    const [inactivetotalClinics] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status = 1 AND delete_status=0 AND clinic_id IS NOT NULL AND branch_id IS NOT NULL ${startDate && endDate ? 'AND DATE(created_at) BETWEEN ? AND ?' : ''}`,
      startDate && endDate ? [startDate, endDate] : []
    );
    //Newly Requested Clinics
    const [getallClinicsRequests] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status IN (3) `,
      
    );
    // Total patients (based on appointments)
    const [totalpatients] = await db.query(
      `SELECT COUNT(DISTINCT user_id) AS total FROM appointments WHERE delete_status = 0`,     
    );

    // Recently added clinics — always past 30 days only (no filter)
    const past30Days = new Date(today);
    past30Days.setDate(past30Days.getDate() - 30);
    const pastDate = past30Days.toISOString().split('T')[0];

    const [recentClinics] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status IN (0,1) AND delete_status=0 AND DATE(created_at) BETWEEN ? AND ?`,
      [pastDate, formattedToday]
    );
    const[[totalsignups]] = await db.query(`SELECT COUNT(id) AS total_signups FROM users WHERE role_id=7 AND (relation != 'others' OR relation IS NULL) `)
    //appointments booked today
    const [[apttoday]] = await db.query(`SELECT COUNT(id) AS today FROM appointments WHERE delete_status=0 AND DATE(created_at) = CURDATE() `,[])
    return res.status(200).json({
      success:true,
      message:"data feteched successfully",
      totalAppointments: totalAppointments[0].total,
      todayAppointments: todayAppointments[0].today,
      allclinicscount: getallClinics[0].total,
      activeclinic_count: activetotalClinics[0].total,
      newly_requested_clinics:getallClinicsRequests[0].total,
      inactiveclinic_count: inactivetotalClinics[0].total,
      totalpatients_count: totalpatients[0].total,
      recentlyaddedclinics_count: recentClinics[0].total,
      total_signups:totalsignups.total_signups || null,
      today_booked_appointments:apttoday.today|| 0,
    });

  } catch (error) {
    console.error('Error fetching data:', error);
    // return res.status(500).json({ message: 'Internal server error' });
    next(error);
  }
};



const getAllSuperAdminUserslist = async (req, res,next) => {
  const user_id = req.user.id;
  try {
    // const authUser = req.user;

    // // Optional: check access
    // if (!authUser || authUser.role_id !== 1) {
    //   return res.status(403).json({ message: 'Forbidden: Access denied' });
    // }

    const type = req.body?.type; // e.g., 'super_admin' or 'executives'

    // Build base query depending on filter type
    let rolesToFetch = [];
    if (type === 'super_admin') {
      rolesToFetch = [1];
    } else if (type === 'executives') {
      rolesToFetch = [6];
    }  else if (type === 'customercare') {
      rolesToFetch = [8];
    }else {
      rolesToFetch = [1, 6,8]; // default: both
    }

    // Fetch users with specified roles
    const [users] = await db.query(
      `SELECT id, full_name, phone_number, email, role_id, gender, phone_country_code, profile, status FROM users WHERE delete_status=0 AND role_id IN (${rolesToFetch.map(() => '?').join(',')}) ORDER BY created_at DESC`,
      rolesToFetch
    );

    // Get clinic counts
    const [clinicCounts] = await db.query(`
      SELECT created_by AS user_id, COUNT(*) AS clinic_count
      FROM clinics
      GROUP BY created_by
    `);
    const [[getallClinics]] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status IN (0,1) `,
    );
    // Map of user_id → clinic count
     const clinicCountMap = {};
     let superadmin_count=0;
     let executive_count=0;
     let active_users_count=0;
     let customer_care_count =0;
     let clinics_created_count=0;
    clinicCounts.forEach(row => {
      clinicCountMap[row.user_id] = row.clinic_count;
    });

    // Enrich user list
    const enrichedUsers = users.map(user => {
      user.role_id === 1 ? superadmin_count++ :user.role_id === 8 ?customer_care_count++: executive_count++;
      user.status === 0 ? active_users_count++ : null;
  const obj = {
    ...user,
    role_name: user.role_id === 1 ? 'super Admin' : user.role_id === 8 
    ? 'customer care' 
    : 'executive',
    clinic_count: clinicCountMap[user.id] || 0
  };

  if (user.id === user_id) {
    obj.current_user = "yes";
  }

  return obj;
});

    // Final response
    return res.status(200).json({
      success:true,
      message:"data feteched successfully",
      superadmin_count,
      executive_count,
      customer_care_count,
      active_users_count,
      clinics_created_count: getallClinics.total || 0,
      users: enrichedUsers,
    });

  } catch (error) {
    console.error('Error fetching users or clinics:', error);
    // return res.status(500).json({ message: 'Internal server error' });
    next(error);
  }
};

const getUserById = async (req, res,next) => {
  const currentUser = req.user;
  const user_id = req.body?.user_id;
  if (!currentUser) {
    return res.status(403).json({ message: 'Unauthorized access.' });
  }
  try {
      const [user] = await getUsersByIds([user_id]);
      if(user.length === 0) {
        return res.status(200).json({success:true, message: 'User not found.' });
      }

      return res.status(200).json({
        success: true,
        message: 'User retrieved successfully.',
        data: user,
      });
    }
  
  catch (error) {
    console.error('Error fetching user by id:', error);
    // return res.status(500).json({ message: 'Internal server error.' });
    next(error);
  }

}; 




module.exports = {getallusersdata, getalldatareports, getAllSuperAdminUserslist,getUserById};