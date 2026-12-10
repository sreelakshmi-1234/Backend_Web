const jwt = require("jsonwebtoken");
require("dotenv").config();
const db = require("../../db");
const path = require("path");
const fs = require("fs");
const bcrypt = require("bcrypt");
const generateOTP = require("../../utils/otpGenerator");
const sendOtpToUser = require("../../utils/sendOtpToUser");
const { configureUpload } = require("../../utils/imageUpload");
const generateAndStoreAuthToken = require("../../utils/authToken");
const { formatLocalDate } = require("../../utils/timeChange");
const { sendNotification } = require('../../utils/sendNotification');
const { sendMsg91Otp } = require("../../utils/msg91");
const { Country, State, City } = require('country-state-city');
const {
  singleImageUpload,
  multipleImagesUpload,
  deleteFileFromS3,
  uploadToS3,
  moveFileOnS3,
} = require("../../utils/s3Bucket");
const multer = require("multer");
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
const axios = require("axios");
const { checkBeneficiaryStatus, addBeneficiary, verifyBeneficiary, getBeneficiaryStatus } = require('../cashfree/clinicAccountsController');
const { fetchGoogleRating } = require("../automation/autmationController")
function getIndiaDateTime() {
  const now = new Date();


  const indiaTimeString = now.toLocaleString("en-US", { timeZone: "Asia/Kolkata" });
  const indiaDate = new Date(indiaTimeString);


  const date = indiaDate.getFullYear() + "-" +
    String(indiaDate.getMonth() + 1).padStart(2, "0") + "-" +
    String(indiaDate.getDate()).padStart(2, "0");


  const time = String(indiaDate.getHours()).padStart(2, "0") + ":" +
    String(indiaDate.getMinutes()).padStart(2, "0") + ":" +
    String(indiaDate.getSeconds()).padStart(2, "0");

  return { date, time };
}
const deleteFileIfExists = (relativePath) => {
  if (!relativePath) return;
  const fullPath = path.join(__dirname, "..", "..", "uploads", relativePath);
  if (fs.existsSync(fullPath)) {
    fs.unlink(fullPath, (err) => {
      if (err && err.code !== "ENOENT") console.error("Delete failed:", err);
    });
  }
};

const getDefaultClinicLanguages = (country, state) => {
  const c = (country || '').toLowerCase();
  const s = (state || '').toLowerCase();
  if (c.includes('united states') || c === 'usa' || c === 'us') {
    return ['English', 'Spanish'];
  }
  if (c.includes('indonesia')) {
    return ['Indonesian', 'English'];
  }
  if (s.includes('telangana') || s.includes('andhra')) {
    return ['Telugu', 'English', 'Hindi'];
  }
  if (s.includes('karnataka')) {
    return ['Kannada', 'English', 'Hindi'];
  }
  if (s.includes('tamil nadu')) {
    return ['Tamil', 'English'];
  }
  if (s.includes('kerala')) {
    return ['Malayalam', 'English'];
  }
  if (s.includes('maharashtra')) {
    return ['Marathi', 'Hindi', 'English'];
  }
  if (s.includes('west bengal')) {
    return ['Bengali', 'English', 'Hindi'];
  }
  if (s.includes('gujarat')) {
    return ['Gujarati', 'Hindi', 'English'];
  }
  if (s.includes('punjab')) {
    return ['Punjabi', 'Hindi', 'English'];
  }
  return ['English', 'Hindi'];
};

const parseClinicLanguages = (raw) => {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [raw];
    } catch {
      return raw.split(',').map(s => s.trim()).filter(Boolean);
    }
  }
  return [];
};

//S3 Bucket
const addOrUpdateClinic = async (req, res, next) => {
  const currentUser = req.user;
  const uploadedS3Keys = [];

  if (!currentUser || ![1, 2, 3, 6, 8].includes(currentUser.role_id)) {
    return res
      .status(403)
      .json({
        message:
          "Access denied.",
      });
  }

  const {
    email,
    phone_country_code = '+91',
    phone_number,
    password,
    clinic_name,
    branch_name = null,
    clinic_location,
    clinic_city,
    clinic_state,
    clinic_zip_code,
    latitude,
    longitude,
    address,
    clinic_country,
    clinic_timezone,
    person_email,
    person_phone_number,
    person_phone_country_code = "+91",
    parent_clinic_id,
    description,
    is_a_doctor = 0,
  } = req.body;

  let parsedLanguages = null;
  if (req.body.languages !== undefined && req.body.languages !== null) {
    const langArr = parseClinicLanguages(req.body.languages);
    if (langArr.length > 0) {
      parsedLanguages = JSON.stringify(langArr);
    }
  }

  const person_name = req.body.person_name ? req.body.person_name : "";
  let approved_by = req.body.approved_by ? req.body.approved_by : null;
  if (currentUser.role_id === 1) {
    approved_by = currentUser.id;
  }
  const requiredFields = [
    email,
    phone_number,
    clinic_name,
    clinic_city,
    clinic_state,
    clinic_zip_code,
    clinic_country,
    clinic_timezone,
  ];

  if (latitude !== undefined && latitude !== null && latitude !== "") {
    const latNum = Number(latitude);
    if (isNaN(latNum) || latNum < -90 || latNum > 90) {
      return res.status(400).json({
        success: false,
        message: "Latitude must be a valid number between -90 and 90.",
      });
    }
  }
  if (longitude !== undefined && longitude !== null && longitude !== "") {
    const lngNum = Number(longitude);
    if (isNaN(lngNum) || lngNum < -180 || lngNum > 180) {
      return res.status(400).json({
        success: false,
        message: "Longitude must be a valid number between -180 and 180.",
      });
    }
  }

  const fileLogo = req.files?.clinic_logo?.[0];
  const filePhoto = req.files?.admin_photo?.[0];
  const fileImages = req.files?.clinic_photos || [];
  const fileLetter = req.files?.letter_head?.[0];

  let connection;

  const cleanupUploads = async () => {
    for (const key of uploadedS3Keys) {
      try {
        await deleteFileFromS3(key);
      } catch (e) {
        console.error("Error deleting file:", key, e.message);
      }
    }
  };

  try {
    connection = await db.getConnection();
    await connection.beginTransaction();

    let logoUrl = null;
    let adminPhotoUrl = null;
    let imageUrls = [];
    let letterheadUrl = null;
    const MAX_SIZE = 10 * 1024 * 1024;
    // Upload files to S3
    if (fileLogo) {
      console.log(fileLogo)
      if (fileLogo.size > MAX_SIZE) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Clinic logo must be less than 10MB.",
        });
      }
      if (!["image/jpeg", "image/jpg", "image/png"].includes(fileLogo.mimetype)) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Clinic logo must be JPG/JPEG/PNG image only.",
        });
      }
      const uploaded = await uploadToS3(
        fileLogo.buffer,
        "clinic_logo",
        fileLogo.originalname
      );
      logoUrl = uploaded?.file_name || null;
      if (logoUrl) uploadedS3Keys.push(logoUrl);
    }
    if (filePhoto) {
      const uploaded = await uploadToS3(
        filePhoto.buffer,
        "clinic_admin",
        filePhoto.originalname
      );
      adminPhotoUrl = uploaded?.file_name || null;
      if (adminPhotoUrl) uploadedS3Keys.push(adminPhotoUrl);
    }
    if (fileLetter) {
      const uploaded = await uploadToS3(
        fileLetter.buffer,
        "letter_head",
        fileLetter.originalname
      );
      letterheadUrl = uploaded?.file_name || null;
      if (letterheadUrl) uploadedS3Keys.push(letterheadUrl);
    }
    for (const img of fileImages) {
      if (img.size > MAX_SIZE) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Every Clinic Image must be less than 10MB.",
        });
      }
      if (!["image/jpeg", "image/jpg", "image/png"].includes(img.mimetype)) {
        await cleanupUploads();
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Clinic photos must be JPG/JPEG/PNG images only.",
        });
      }
    }
    for (const img of fileImages) {
      const uploaded = await uploadToS3(
        img.buffer,
        "clinic_images",
        img.originalname,
        img.mimetype
      );
      if (uploaded?.file_name) {
        imageUrls.push(uploaded.file_name);
        uploadedS3Keys.push(uploaded.file_name);
      }
    }

    let clinic_id = "";
    if (currentUser.role_id === 2 || currentUser.role_id === 3) {
      clinic_id = req.body.clinic_id
        ? req.body.clinic_id
        : currentUser.branch_id;
    }
    if (currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) {
      clinic_id = req.body.clinic_id || null;
    }


    if (
      clinic_id &&
      !parent_clinic_id &&
      [1, 2, 3, 6, 8].includes(currentUser.role_id)
    ) {
      const [clinicRows] = await connection.query(
        `SELECT clinics.*, users.profile 
         FROM clinics LEFT JOIN users ON users.id = clinics.user_id 
         WHERE clinics.id = ?`,
        [clinic_id]
      );
      if (clinicRows.length === 0) {

        await cleanupUploads();
        if (connection) await connection.rollback();
        return res
          .status(404)
          .json({ success: false, message: "Clinic not found" });
      }

      const existingClinic = clinicRows[0];
      const [conflictUsers] = await connection.query(
        `SELECT id FROM clinics WHERE (email = ? OR mobile_number = ?) AND id != ?`,
        [email, phone_number, clinic_id]
      );
      // if (conflictUsers.length > 0) {
      //   await cleanupUploads();
      //   if (connection) await connection.rollback();
      //   return res
      //     .status(409)
      //     .json({
      //       message:
      //         "Email or phone number already exists for another clinic/branch.",
      //     });
      // }


      if (logoUrl && existingClinic.clinic_logo)
        await deleteFileFromS3(existingClinic.clinic_logo.slice(1));
      if (adminPhotoUrl && existingClinic.profile)
        await deleteFileFromS3(existingClinic.profile.slice(1));
      if (letterheadUrl && existingClinic.letter_head)
        await deleteFileFromS3(existingClinic.letter_head.slice(1));

      if (logoUrl) {
        const newLogoKey = `atidi-files/clinics/${clinic_id}/logo/${path.basename(
          logoUrl
        )}`;
        logoUrl = await moveFileOnS3(logoUrl, newLogoKey);
        logoUrl = logoUrl.split(".com/")[1];
      }
      if (adminPhotoUrl) {
        const newPhotoKey = `atidi-files/clinics/${clinic_id}/clinic_admin/profile/${path.basename(
          adminPhotoUrl
        )}`;
        adminPhotoUrl = await moveFileOnS3(adminPhotoUrl, newPhotoKey);
        adminPhotoUrl = adminPhotoUrl.split(".com/")[1];
      }
      if (letterheadUrl) {
        const newLetterKey = `atidi-files/clinics/${clinic_id}/letter_head/${path.basename(
          letterheadUrl
        )}`;
        letterheadUrl = await moveFileOnS3(letterheadUrl, newLetterKey);
        letterheadUrl = letterheadUrl.split(".com/")[1];
      }
      const imgarr = [];
      for (const img of imageUrls) {
        const newImgKey = `atidi-files/clinics/${clinic_id}/images/${path.basename(
          img
        )}`;
        const movedImgUrl = await moveFileOnS3(img, newImgKey);
        imgarr.push("/" + movedImgUrl.split(".com/")[1]);
      }

      const updateFields = [];
      const updateValues = [];
      if (person_name) {
        updateFields.push("person_name = ?");
        updateValues.push(person_name);
      }
      if (email) {
        updateFields.push("email = ?");
        updateValues.push(email);
      }
      if (phone_number) {
        updateFields.push("mobile_number = ?");
        updateValues.push(phone_number);
      }
      if (phone_country_code) {
        updateFields.push("phone_country_code = ?");
        updateValues.push(phone_country_code);
      }
      if (clinic_name) {
        updateFields.push("clinic_name = ?");
        updateValues.push(clinic_name);
      }

      updateFields.push("branch_name = ?");
      updateValues.push(branch_name);

      if (clinic_location) {
        updateFields.push("clinic_location = ?");
        updateValues.push(clinic_location);
      }
      if (clinic_city) {
        updateFields.push("clinic_city = ?");
        updateValues.push(clinic_city);
      }
      if (clinic_state) {
        updateFields.push("clinic_state = ?");
        updateValues.push(clinic_state);
      }
      if (clinic_zip_code) {
        updateFields.push("clinic_zip_code = ?");
        updateValues.push(clinic_zip_code);
      }
      if (clinic_country) {
        updateFields.push("clinic_country = ?");
        updateValues.push(clinic_country);
      }
      if (clinic_timezone) {
        updateFields.push("clinic_timezone = ?");
        updateValues.push(clinic_timezone);
      }
      if (latitude) {
        updateFields.push("latitude = ?");
        updateValues.push(latitude);
      }
      if (longitude) {
        updateFields.push("longitude = ?");
        updateValues.push(longitude);
      }
      if (address) {
        updateFields.push("address = ?");
        updateValues.push(address);
      }
      if (logoUrl) {
        updateFields.push("clinic_logo = ?");
        updateValues.push("/" + logoUrl);
      }
      if (letterheadUrl) {
        updateFields.push("letter_head = ?");
        updateValues.push("/" + letterheadUrl);
      }

      updateFields.push("brief = ?");
      updateValues.push(description);

      if (parsedLanguages !== null) {
        updateFields.push("languages = ?");
        updateValues.push(parsedLanguages);
      }


      if (updateFields.length > 0) {
        updateValues.push(clinic_id);
        await connection.query(
          `UPDATE clinics SET ${updateFields.join(", ")} WHERE id = ?`,
          updateValues
        );
      }

      if (imgarr.length > 0) {
        // await connection.query(`DELETE FROM clinic_images WHERE clinic_id = ?`, [clinic_id]);
        const newImageValues = imgarr.map((url) => [clinic_id, url]);
        await connection.query(
          `INSERT INTO clinic_images (clinic_id, clinic_images) VALUES ?`,
          [newImageValues]
        );
      }
      if (clinic_name && (clinic_location || clinic_city)) {
        const { rating, total, place_id, timings } = await fetchGoogleRating(clinic_name, clinic_location ? clinic_location : clinic_city);
        await connection.query(
          `UPDATE clinics SET rating = ?, user_ratings_total = ?,google_place_id=?,google_timings=? WHERE id = ? `,
          [rating, total, place_id,
            timings?.weekday_text ? JSON.stringify(timings.weekday_text) : null,
            clinic_id]
        );
      }
      await connection.commit();
      return res
        .status(200)
        .json({
          success: true,
          message: "Clinic updated successfully",
          clinic_id,
        });
    }


    else {
      if (![1, 2, 6, 8].includes(currentUser.role_id)) {
        await cleanupUploads();
        if (connection) await connection.rollback();
        return res
          .status(403)
          .json({
            message:
              "Access denied. Only superadmin, clinic_admin and executive can add clinic",
          });
      }
      if (requiredFields.some((field) => !field)) {
        await cleanupUploads();
        if (connection) await connection.rollback();
        return res
          .status(400)
          .json({ success: false, message: "Missing required fields" });
      }

      const hashedPassword = password ? await bcrypt.hash(password, 10) : null;
      let status = 0;
      if (currentUser.role_id === 2) {
        status = 3;
      } else {
        status = 1;
      }
      let userId = null;
      if (person_email && person_phone_number) {
        const [existingUsers] = await connection.query(
          `SELECT id FROM users WHERE delete_status=0 AND (email = ? OR (phone_number = ? AND phone_country_code=?))`,
          [person_email, person_phone_number, person_phone_country_code]
        );
        if (existingUsers.length > 0) {
          await cleanupUploads();
          if (connection) await connection.rollback();
          return res
            .status(409)
            .json({ message: "Email or Phone Number already exists" });
        }

        const [userResult] = await connection.query(
          `INSERT INTO users (full_name, email, phone_number, role_id, password,is_a_doctor,phone_country_code)
         VALUES (?, ?, ?, ?, ?,?,?)`,
          [
            person_name,
            person_email,
            person_phone_number,
            parent_clinic_id ? 3 : 2,
            hashedPassword,
            is_a_doctor,
            person_phone_country_code
          ]
        );
        userId = userResult.insertId;
      }

      const [clinicExists] = await connection.query(
        `SELECT id FROM clinics WHERE (email = ? OR mobile_number = ?)`,
        [email, phone_number]
      );
      // if (clinicExists.length > 0) {
      //   await cleanupUploads();
      //   if (connection) await connection.rollback();
      //   return res
      //     .status(409)
      //     .json({ message: "Email or phone_number already exists" });
      // }

      let generatedClinicId;
      while (true) {
        const tempId = "C" + Math.floor(100000 + Math.random() * 900000);
        const [existing] = await connection.query(
          `SELECT id FROM clinics WHERE clinic_id = ?`,
          [tempId]
        );
        if (existing.length === 0) {
          generatedClinicId = tempId;
          break;
        }
      }

      const branchId = parent_clinic_id
        ? (
          await connection.query(
            `SELECT clinic_id FROM clinics WHERE id = ?`,
            [parent_clinic_id]
          )
        )[0][0]?.clinic_id
        : generatedClinicId;

      let insertLanguages = parsedLanguages;
      if (!insertLanguages) {
        insertLanguages = JSON.stringify(getDefaultClinicLanguages(clinic_country, clinic_state));
      }

      const [clinicResult] = await connection.query(
        `INSERT INTO clinics 
        (user_id, clinic_id, branch_id, person_name, email,phone_country_code, mobile_number, clinic_name, branch_name, clinic_location,
         clinic_city, clinic_state, clinic_zip_code, clinic_country, clinic_timezone, created_by, status, latitude, longitude,address,brief,languages,approved_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,?, ?,?,?,?)`,
        [
          userId,
          branchId,
          generatedClinicId,
          person_name,
          email,
          phone_country_code,
          phone_number,
          clinic_name,
          branch_name,
          clinic_location,
          clinic_city,
          clinic_state,
          clinic_zip_code,
          clinic_country,
          clinic_timezone,
          currentUser.id,
          status,
          latitude,
          longitude,
          address,
          description,
          insertLanguages,
          approved_by
        ]
      );
      const newClinicDbId = clinicResult.insertId;
      console.log("adkmfadkdswkm", userId, is_a_doctor);
      if (userId && Number(is_a_doctor) === 1) {
        console.log("doctor");
        await connection.query(`INSERT INTO doctors(user_id,clinic_id,branch_id) 
                                               VALUES(?,?,?)`, [userId, parent_clinic_id ? parent_clinic_id : newClinicDbId, newClinicDbId])
      }
      // Move uploaded files
      if (logoUrl) {
        const newLogoKey = `atidi-files/clinics/${newClinicDbId}/logo/${path.basename(
          logoUrl
        )}`;
        logoUrl = await moveFileOnS3(logoUrl, newLogoKey);
        logoUrl = logoUrl.split(".com/")[1];
        await connection.query(`UPDATE clinics SET clinic_logo=? WHERE id=?`, [
          "/" + logoUrl,
          newClinicDbId,
        ]);
      }
      if (letterheadUrl) {
        const newLetterKey = `atidi-files/clinics/${newClinicDbId}/letter_head/${path.basename(
          letterheadUrl
        )}`;
        letterheadUrl = await moveFileOnS3(letterheadUrl, newLetterKey);
        letterheadUrl = letterheadUrl.split(".com/")[1];
        await connection.query(`UPDATE clinics SET letter_head=? WHERE id=?`, [
          "/" + letterheadUrl,
          newClinicDbId,
        ]);
      }
      const imgarr1 = [];
      for (const img of imageUrls) {
        const newImgKey = `atidi-files/clinics/${newClinicDbId}/images/${path.basename(
          img
        )}`;
        const movedImgUrl = await moveFileOnS3(img, newImgKey);
        imgarr1.push("/" + movedImgUrl.split(".com/")[1]);
      }
      if (adminPhotoUrl && userId) {
        const newPhotoKey = `atidi-files/clinics/${clinic_id}/clinic_admin/profile/${path.basename(
          adminPhotoUrl
        )}`;
        adminPhotoUrl = await moveFileOnS3(adminPhotoUrl, newPhotoKey);
        adminPhotoUrl = "/" + adminPhotoUrl.split(".com/")[1];
      }
      if (userId) {
        await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
          adminPhotoUrl,
          userId,
        ]);
      }
      if (parent_clinic_id) {
        await connection.query(
          `INSERT INTO clinic_relations (clinic_id, branch_id, created_at, updated_at)
         VALUES (?, ?, NOW(), NOW())`,
          [parent_clinic_id, newClinicDbId]
        );
      }
      if (imgarr1.length > 0) {
        const imgValues = imgarr1.map((url) => [newClinicDbId, url]);
        await connection.query(
          `INSERT INTO clinic_images (clinic_id, clinic_images) VALUES ?`,
          [imgValues]
        );
      }
      if (userId) {
        await connection.query(
          `INSERT INTO clinic_admins (clinic_id, branch_id, user_id) VALUES (?, ?, ?)`,
          [parent_clinic_id || newClinicDbId, newClinicDbId, userId]
        );
      }
      await connection.commit();

      res
        .status(201)
        .json({
          success: true,
          message: "Clinic created successfully",
          clinic_id: newClinicDbId,
        });
      // if(clinic_name && (clinic_location || clinic_city)){
      //  const { rating, total,place_id,timings } = await fetchGoogleRating(clinic_name, clinic_location?clinic_location:clinic_city);
      //  await db.query(
      //          `UPDATE clinics SET rating = ?, user_ratings_total = ?,google_place_id=?,google_timings=? WHERE id = ? `,
      //          [rating, total,place_id,
      //            timings?.weekday_text?JSON.stringify(timings.weekday_text):null,
      //             newClinicDbId]
      //        );
      // }
      await db.query(
        `INSERT INTO prefix(branch_id,type,prefix,suffix) 
       VALUES(?,'appointment','APT','${newClinicDbId}'),(?,'examination','COM','001'), (?,'invoice','INV','001')`,
        [newClinicDbId, newClinicDbId, newClinicDbId, newClinicDbId]
      );
      const [getmeds] = await db.query(
        `SELECT * FROM medications WHERE status=0`
      );
      for (const med of getmeds) {
        await db.query(
          `INSERT INTO clinic_medications(main_catalog_id,clinic_id,medication_name,price) VALUES(?,?,?,?)`,
          [med.id, newClinicDbId, med.medication_name, med.price]
        );
      }
      const [getchiefs] = await db.query(
        `SELECT * FROM chief_complaints WHERE delete_status=0`
      );
      for (const chief of getchiefs) {
        await db.query(
          `INSERT INTO clinic_chief_complaints(main_catalog_id,clinic_id,chief_name) VALUES(?,?,?)`,
          [chief.id, newClinicDbId, chief.chief_name]
        );
      }
      const [gettreatmentTypes] = await db.query(
        `SELECT * FROM treatment_types WHERE delete_status=0`
      );
      for (const treat of gettreatmentTypes) {
        await db.query(
          `INSERT INTO clinic_treatment_types(main_catalog_id,clinic_id,treatment_name,price) VALUES(?,?,?,?)`,
          [treat.id, newClinicDbId, treat.treatment_name, treat.price]
        );
      }
      const [getdiagnosisTypes] = await db.query(
        `SELECT * FROM diagnosis_type WHERE delete_status=0`
      );
      for (const diog of getdiagnosisTypes) {
        await db.query(
          `INSERT INTO clinic_diagnosis_type(main_catalog_id,clinic_id,diagnosis_name) VALUES(?,?,?)`,
          [diog.id, newClinicDbId, diog.diagnosis_name]
        );
      }
      const [getmedicalhistoryoptions] = await db.query(
        `SELECT * FROM medical_history_options WHERE delete_status=0`
      );
      for (const medhis of getmedicalhistoryoptions) {
        await db.query(
          `INSERT INTO clinic_medical_history_options(main_catalog_id,clinic_id,name,severity_status) VALUES(?,?,?,?)`,
          [medhis.id, newClinicDbId, medhis.name, medhis.severity_status]
        );
      }
      await db.query(
        `INSERT INTO clinic_slot_durations(clinic_id,duration_time) VALUES(?,?)`,
        [newClinicDbId, 15]
      );
      await db.query(
        `INSERT INTO clinic_schedule_slots 
             (clinic_id, week_name, start_time, end_time) 
             VALUES 
                 (${newClinicDbId},'Monday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Tuesday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Wednesday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Thursday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Friday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Saturday','09:00:00','22:00:00'),
                 (${newClinicDbId},'Sunday','09:00:00','22:00:00')
        `
      );

      let response;
      const { date, time } = getIndiaDateTime();
      const now = formatLocalDate(date) + " " + time + "IST";
      if (parent_clinic_id && status != 3) {
        const [[parent_clinic]] = await db.query(`SELECT c.user_id,c.person_name,u.email,
              c.clinic_name,c.email AS clinic_email FROM clinics c
              LEFT JOIN clinic_admins ca ON c.id= ca.branch_id 
              LEFT JOIN users u ON ca.user_id = u.id

               WHERE c.id = ? AND u.status=0 
               ORDER BY u.created_at`, [parent_clinic_id]);

        const [[created_by]] = await db.query(`SELECT full_name FROM users WHERE id=?`, [req.user.id]);

        response = await sendEmail({
          to: parent_clinic.email, // recipient email
          subject: "New Branch Created – ATIDI NRI CARE ",
          htmlContent: `
          <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
            <p>Hello <strong>${person_name}</strong>,</p>

            <p>A new hospital branch has been successfully created in the system. Below are the details:</p>

            <ul>
              <li><strong>Branch Name:</strong> ${branch_name}</li>
              <li><strong>Address:</strong> ${address}</li>
              <li><strong>Contact Number:</strong> ${phone_number}</li>
              <li><strong>Email:</strong> ${email}</li>
              <li><strong>Created By:</strong> ${created_by.full_name}</li>
              <li><strong>Creation Date:</strong> ${now}</li>
            </ul>

            <p>Please review the branch information and ensure all required configurations are completed before the branch goes live for patient appointments.</p>

            <p>If any updates are needed, you can make them through the <strong>Admin Panel</strong>.</p>

            <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


            <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
          </div>
        `,
        });

      }
      else {
        response = await sendEmail({
          to: person_email, // recipient email
          subject: "New Clinic Created – Login Details Inside",
          htmlContent: `
              <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
                <p>Hello <strong>${person_name}</strong>,</p>

                <p>Your clinic has been successfully created in our system under <strong${process.env.BREVO_ATIDI_NAME}</strong>.</p>

                <p><strong>Clinic Details:</strong></p>
                <ul>
                  <li><strong>Clinic Name:</strong> ${clinic_name}</li>
                  <li><strong>Address:</strong> ${clinic_location}</li>
                  <li><strong>Contact Number:</strong> ${phone_number}</li>
                </ul>

                <p><strong>Login Credentials:</strong></p>
                <ul>
                  <li><strong>Portal URL:</strong> <a href="${process.env.BREVO_ATIDI_LINK}" target="_blank">${process.env.BREVO_ATIDI_LINK_TEXT}</a></li>
                  <li><strong>Login Mail:</strong> ${person_email}</li>
                  <li><strong> Password:</strong> ${password}</li>
                </ul>

                <p>🔹 For security reasons, please change your password by clicking forgot password.<br>
                🔹 You can manage staff, services, and schedules from your clinic dashboard.</p>

                <p><strong>Need Help?</strong><br>
                 <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


                <p>Welcome aboard,<br>

                <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
              </div>
            `,
        });
      }
      if (response.success) {
        console.log(
          "  Email sent successfully. Message ID:",
          response.messageId
        );
      } else {
        console.error("  Failed to send email:", response.error);
      }
      if (parent_clinic_id && status == 3) {
        const [getusers] = await db.query(`SELECT id FROM users WHERE role_id=1 AND status=0 AND delete_status=0`);
        if (getusers.length > 0) {
          for (const user of getusers) {
            await sendNotification(user.id, "Branch Request", "New Branch Creation Request", newClinicDbId, "branch", parent_clinic_id);
          }
        }
      }

    }
  } catch (error) {
    console.error(error);
    if (connection) await connection.rollback();
    await cleanupUploads();
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "clinics";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};


const deleteClinicImages1 = async (req, res, next) => {
  const { imagepath } = req.body;
  try {
    const deleteFileIfExists = (relativePath) => {
      if (!relativePath) return;
      const fullPath = path.join(__dirname, "..", "..", relativePath);
      if (fs.existsSync(fullPath)) {
        fs.unlink(fullPath, (err) => {
          if (err && err.code !== "ENOENT")
            console.error("Delete failed:", err);
        });
      }
    };
    deleteFileIfExists(imagepath);
    const [removeImage] = await db.query(
      `DELETE FROM clinic_images WHERE clinic_images = ?`,
      [imagepath]
    );
    if (removeImage.affectedRows === 0) {
      return res
        .status(200)
        .json({ success: false, message: "image not found for deletion" });
    } else {
      return res.status(200).json({ success: true, message: "Image deleted" });
    }
  } catch (error) {
    console.error("  Error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
//S3 Bucket
const deleteClinicImages = async (req, res, next) => {
  const { imagepath, type, user_id } = req.body;
  try {
    let newPath2 = imagepath.substring(1);
    const deleteFileIfExists = (relativePath) => {
      if (!relativePath) return;
      deleteFileFromS3(relativePath);
    };
    deleteFileIfExists(newPath2);
    if (type == "clinic_image") {
      const [removeImage] = await db.query(
        `DELETE FROM clinic_images WHERE clinic_images = ?`,
        [imagepath]
      );
      // if (removeImage.affectedRows === 0) {
      //   return res
      //     .status(200)
      //     .json({ success: false, message: "image not found for deletion" });
      // } 
    }
    if (type == "clinic_logo") {
      const [removeLogo] = await db.query(
        `UPDATE clinics SET clinic_logo= NULL WHERE clinic_logo=?`,
        [imagepath]
      );
    }
    if (type == "profile") {
      if (!user_id) {
        return res.status(400).json({ message: "user Id required" });
      }
      await db.query(
        `UPDATE users SET profile= NULL WHERE id=?`,
        [user_id]
      );
    }
    return res.status(200).json({ success: true, message: "Image deleted" });
  } catch (error) {
    console.error("  Error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "clinics";
    next(error);
  }
};
//getallclincswithbranches
const getAllClinics = async (req, res, next) => {

  try {
    const currentUser = req.user;

    if (!currentUser || ![2, 3].includes(currentUser.role_id)) {
      return res
        .status(403)
        .json({ success: false, message: "Unauthorized access" });
    }


    let clinicIds = [];

    const [[row]] = await db.query(
      `SELECT clinic_id FROM clinics WHERE user_id = ? LIMIT 1`,
      [currentUser.user_id]
    );
    if (!row) {
      return res
        .status(200)
        .json({ success: true, message: "Clinic not found" });
    }
    clinicIds = [row.clinic_id];

    if (!clinicIds.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }

    const [mainClinics] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        c.created_at,
        c.updated_at,
        u.id AS user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        u.phone_number AS user_phone,
        u.role_id AS user_role,
        u.profile AS profile_photo,
        GROUP_CONCAT(ci.clinic_images) AS clinic_images
      FROM clinics c
      JOIN users u ON c.user_id = u.id
      LEFT JOIN clinic_images ci ON ci.clinic_id = c.id AND ci.status = 0
      WHERE c.clinic_id IN (?) AND c.branch_id = c.clinic_id
      GROUP BY c.id
      ORDER BY c.created_at DESC
    `,
      [clinicIds]
    );

    const [branches] = await db.query(
      `
      SELECT 
        c.id AS branch_id,
        c.clinic_id,
        c.branch_id AS branch_branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        c.created_at,
        c.updated_at,
        u.id AS user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        u.phone_number AS user_phone,
        u.role_id AS user_role,
        u.profile AS profile_photo
      FROM clinics c
      JOIN users u ON c.user_id = u.id
      WHERE c.clinic_id IN (?) AND c.branch_id != c.clinic_id
      ORDER BY c.created_at DESC
    `,
      [clinicIds]
    );

    const branchesByClinic = {};
    for (const branch of branches) {
      const clinicId = branch.clinic_id;
      if (!branchesByClinic[clinicId]) branchesByClinic[clinicId] = [];
      branchesByClinic[clinicId].push({
        branch_id: branch.branch_id,
        clinic_id: branch.clinic_id,
        person_name: branch.person_name,
        email: branch.email,
        mobile_number: branch.mobile_number,
        clinic_name: branch.clinic_name,
        clinic_location: branch.clinic_location,
        clinic_city: branch.clinic_city,
        clinic_state: branch.clinic_state,
        clinic_zip_code: branch.clinic_zip_code,
        clinic_country: branch.clinic_country,
        clinic_timezone: branch.clinic_timezone,
        clinic_logo: branch.clinic_logo,
        status: branch.status,
        created_at: branch.created_at,
        updated_at: branch.updated_at,
        user: {
          user_id: branch.user_id,
          full_name: branch.user_name,
          email: branch.user_email,
          phone_number: branch.user_phone,
          role: branch.user_role,
          profile_photo: branch.profile_photo,
        },
      });
    }


    const formattedClinics = mainClinics.map((clinic) => {
      const branches = branchesByClinic[clinic.main_clinic_id] || [];
      return {
        id: clinic.clinic_id,
        clinic_id: clinic.main_clinic_id,
        branch_id: clinic.branch_id,
        is_main_clinic: true,
        branch_count: branches.length,
        person_name: clinic.person_name,
        email: clinic.email,
        mobile_number: clinic.mobile_number,
        clinic_name: clinic.clinic_name,
        clinic_location: clinic.clinic_location,
        clinic_city: clinic.clinic_city,
        clinic_state: clinic.clinic_state,
        clinic_zip_code: clinic.clinic_zip_code,
        clinic_country: clinic.clinic_country,
        clinic_timezone: clinic.clinic_timezone,
        clinic_logo: clinic.clinic_logo,
        status: clinic.status,
        created_at: clinic.created_at,
        updated_at: clinic.updated_at,
        user: {
          user_id: clinic.user_id,
          full_name: clinic.user_name,
          email: clinic.user_email,
          phone_number: clinic.user_phone,
          role: clinic.user_role,
          profile_photo: clinic.profile_photo,
        },
        clinic_images: clinic.clinic_images
          ? clinic.clinic_images.split(",").map((img) => img.trim())
          : [],
        branches,
      };
    });


    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      clinics: formattedClinics,
    });
  } catch (error) {
    console.error("Error fetching clinics:", error);

    // return res.status(500).json({ message: "Internal server error" });
    error.module = "clinics";
    next(error);
  }
};

// const getallClinicsData = async (req, res,next) => {
//   const { latitude, longitude, city, search ,type } = req.body;

//   if (((!latitude || !longitude) && !city) && !type=='super_admin') {
//     return res
//       .status(400)
//       .json({
//         message: "Latitude, longitude, and clinic_id Or city  are required",
//       });
//   }

//   try {
//     if(type=='super_admin'){
//           const [allclinics] = await db.query( `SELECT * FROM clinics WHERE status IN(0,1) AND delete_status=0
//                   ORDER BY clinic_name ASC`);
//                   res.status(200).json({
//         success: true,
//         message: "clinics feteched successfully",
//         allclinics,
//       });
//     }
//     else{
//     if (!city) {
//       const radiusInKm = 30;
//       let query = `SELECT 
//   c.*,
//   ROUND(
//     (6371 * acos(
//       cos(radians(?)) * cos(radians(latitude)) *
//       cos(radians(longitude) - radians(?)) +
//       sin(radians(?)) * sin(radians(latitude))
//     )),
//     2
//   ) AS distance
// FROM clinics c `;
//       query+=` WHERE status=0 `;
//       let params = [latitude, longitude, latitude];
//       if (search) {
//         query += ` AND  clinic_name LIKE ? `;
//         let searchTerm = `%${search.trim()}%`;
//         params.push(searchTerm);
//       }
//       query += ` ORDER BY (distance IS NULL), distance ASC;`;
//       // query+=` HAVING distance <= ?
//       // ORDER BY distance ASC;`
//       //params.push(radiusInKm);
//       const [clinics] = await db.query(query, params);

//       res.status(200).json({
//         success: true,
//         message: "clinics feteched successfully",
//         clinics,
//       });
//     } else {
//       let querys = `SELECT *  `;
//       if(latitude && longitude){
//         querys+= ` ,ROUND(
//     (6371 * acos(
//       cos(radians(?)) * cos(radians(latitude)) *
//       cos(radians(longitude) - radians(?)) +
//       sin(radians(?)) * sin(radians(latitude))
//     )),
//     2
//   ) AS distance  `
//    paramss.push(latitude,longitude);
//       }
//       querys+=` FROM clinics WHERE clinic_city=? AND status=0 `
//       let paramss = [city];
//       if (search) {
//         querys += ` AND clinic_name LIKE ? `;
//         let searchTermss = `%${search}%`;
//         paramss.push(searchTermss);
//       }
//       if(latitude && longitude){
//       querys += ` ORDER BY (distance IS NULL), distance ASC;`;
//       }
//       const [allclinics] = await db.query(querys, paramss);

//       res.status(200).json({
//         success: true,
//         message: "clinics feteched successfully",
//         clinics: allclinics,
//       });
//     }
//   }
//   } catch (error) {
//     console.error("Error fetching clinics:", error);
//     // res.status(500).json({ message: "Internal server error" });
//     error.module = "clinics";
//     next(error);
//   }
// };

const GOOGLE_MAPS_API_KEY = process.env.GOOGLE_API_KEY;
const chunkArray = (arr, size) => {
  const chunks = [];
  for (let i = 0; i < arr.length; i += size) chunks.push(arr.slice(i, i + size));
  return chunks;
};
// const getallClinicsData = async (req, res, next) => {
//   const { latitude, longitude, city, search, type,state,limit=20,offset=1 } = req.body;
//   const offsett= (offset-1)*limit;
//   if (((!latitude || !longitude) ) && type !== 'super_admin') {
//     return res.status(400).json({
//       message: "Latitude, longitude required",
//     });
//   }

//   try {
//     if (type === 'super_admin') {
//       const [allclinics] = await db.query(
//         `SELECT * FROM clinics WHERE status IN(0,1) AND delete_status=0
//          ORDER BY clinic_name ASC`
//       );
//       return res.status(200).json({
//         success: true,
//         message: "clinics fetched successfully",
//         allclinics,
//       });
//     }

//     // Non-super-admin users
//     let clinics = [];
//     let params = [];
//     let query = `SELECT 
//         c.*,
//         ROUND(
//           (6371 * acos(
//             cos(radians(?)) * cos(radians(latitude)) *
//             cos(radians(longitude) - radians(?)) +
//             sin(radians(?)) * sin(radians(latitude))
//           )),
//           2
//         ) AS approx_distance
//       FROM clinics c
//       WHERE status=0 AND delete_status=0`;

//     params = [latitude, longitude, latitude];

//     if (city) {
//       query += ` AND clinic_city = ?`;
//       params.push(city);
//     }
//     if (state) {
//       query += ` AND clinic_state = ?`;
//       params.push(state)
//     }

//     if (search) {
//       query += ` AND clinic_name LIKE ?`;
//       params.push(`%${search.trim()}%`);
//     }

//     // Limit to top 25 closest by straight-line to reduce cost
//     query += ` ORDER BY (approx_distance IS NULL), approx_distance ASC `;
//     query+= ` LIMIT ? OFFSET ?`
//     params.push(limit,offsett)
//     const [dbClinics] = await db.query(query, params);

//     if (dbClinics.length === 0) {
//       return res.status(200).json({
//         success: true,
//         message: "clinics fetched successfully",
//         clinics: [],
//       });
//     }


//     const destinations = dbClinics
//       .map(c => `${c.latitude},${c.longitude}`)
//       .join('|');
//     const origin = `${latitude},${longitude}`;

//     const clinicChunks = chunkArray(dbClinics, 25); // Google API limit: 25 destinations max
//     let updatedClinics = [];

//     for (const chunk of clinicChunks) {
//       // const destinations = chunk.map(c => `${c.latitude},${c.longitude}`).join("|");
//       const destinations = chunk
//   .filter(c => c.approx_distance < 200)
//   .map(c => `${c.latitude},${c.longitude}`)
//   .join('|');

//       const url = `https://maps.googleapis.com/maps/api/distancematrix/json?origins=${origin}&destinations=${destinations}&key=${GOOGLE_MAPS_API_KEY}&mode=driving`;
//       //  console.log(chunk)
//        console.log(chunk.approx_distance,typeof(chunk.approx_distance))

//       const { data } = await axios.get(url);

//       if (data.status !== "OK") {
//         console.error("Google Distance Matrix error:", data);
//         throw new Error("Failed to fetch real distances from Google API");
//       }

//       chunk.forEach((clinic, i) => {
//         const element = data.rows[0].elements[i];
//         if (element?.status === "OK") {
//           clinic.distance = element.distance.value / 1000; // meters → km
//           clinic.duration_text = element.duration.text;
//         } else {
//           clinic.distance = null;
//           clinic.duration_text = null;
//         }
//       });

//       updatedClinics = updatedClinics.concat(chunk);
//     }

//     // Sort by actual distance
//     updatedClinics.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));

//     return res.status(200).json({
//       success: true,
//       message: "clinics fetched successfully",
//       // clinics: updatedClinics,
//       clinics:dbClinics,
//     });

//   } catch (error) {
//     console.error("Error fetching clinics:", error);
//     error.module = "clinics";
//     next(error);
//   }
// };

const getallClinicsData = async (req, res, next) => {
  const {
    latitude,
    longitude,
    city,
    state,
    country,
    search,
    language,
    type,
    limit = 20,
    offset = 1
  } = req.body;
  const pageSize = Number(limit);
  const offsett = (offset - 1) * limit;

  try {
    if (type === 'super_admin') {
      let Query = `SELECT c.*
         FROM clinics c
         WHERE c.status IN (0,1)
           AND c.delete_status = 0 `
      let Params = []
      if (city) {
        Query += ` AND LOWER(TRIM(c.clinic_city)) = LOWER(TRIM(?)) `;
        Params.push(city);
      }

      if (state) {
        Query += ` AND LOWER(TRIM(c.clinic_state)) = LOWER(TRIM(?)) `;
        Params.push(state);
      }

      if (country) {
        Query += ` AND c.clinic_country = ? `;
        Params.push(country);
      }

      const langList = Array.isArray(language)
        ? language.filter(Boolean)
        : typeof language === "string" && language && language !== "all"
        ? language.split(",").map((l) => l.trim()).filter(Boolean)
        : [];

      if (langList.length > 0) {
        const orClauses = langList
          .map(() => "(JSON_CONTAINS(c.languages, JSON_QUOTE(?)) OR LOWER(c.languages) LIKE LOWER(?))")
          .join(" OR ");
        Query += ` AND (${orClauses}) `;
        langList.forEach((l) => Params.push(l, `%${l}%`));
      }

      Query += ` ORDER BY c.clinic_name ASC `
      const [allclinics] = await db.query(Query, Params);
      allclinics.forEach((clinic) => {
        clinic.languages = parseClinicLanguages(clinic.languages);
      });
      return res.status(200).json({
        success: true,
        message: "clinics fetched successfully",
        clinics: allclinics
      });
    }

    let countQuery = `
      SELECT COUNT(*) AS totalCount
      FROM clinics c
      WHERE c.status = 0
        AND c.delete_status = 0
    `;

    const countParams = [];

    if (city) {
      countQuery += ` AND LOWER(TRIM(c.clinic_city)) = LOWER(TRIM(?))`;
      countParams.push(city);
    }

    if (state) {
      countQuery += ` AND LOWER(TRIM(c.clinic_state)) = LOWER(TRIM(?))`;
      countParams.push(state);
    }

    if (country) {
      countQuery += ` AND LOWER(TRIM(c.clinic_country)) = LOWER(TRIM(?))`;
      countParams.push(country);
    }

    const patientLangList = Array.isArray(language)
      ? language.filter(Boolean)
      : typeof language === "string" && language && language !== "all"
      ? language.split(",").map((l) => l.trim()).filter(Boolean)
      : [];

    if (patientLangList.length > 0) {
      const orClauses = patientLangList
        .map(() => "(JSON_CONTAINS(c.languages, JSON_QUOTE(?)) OR LOWER(c.languages) LIKE LOWER(?))")
        .join(" OR ");
      countQuery += ` AND (${orClauses})`;
      patientLangList.forEach((l) => countParams.push(l, `%${l}%`));
    }

    if (search) {
      countQuery += ` AND (LOWER(c.clinic_name) LIKE LOWER(?) OR LOWER(c.branch_name) LIKE LOWER(?) OR LOWER(c.clinic_location) LIKE LOWER(?) OR LOWER(c.address) LIKE LOWER(?))`;
      const term = `%${search.trim()}%`;
      countParams.push(term, term, term, term);
    }

    const [[{ totalCount }]] = await db.query(countQuery, countParams);
    let query = ` SELECT c.* `;
    const params = [];
    const hasCoordinates = Number.isFinite(Number(latitude)) &&
      Number.isFinite(Number(longitude));

    if (hasCoordinates) {
      query += `,
	    ROUND(
	      (6371 * acos(
	        cos(radians(?)) * cos(radians(c.latitude)) *
	        cos(radians(c.longitude) - radians(?)) +
	        sin(radians(?)) * sin(radians(c.latitude))
	      )),
	      2
	    ) AS approx_distance
	  `;
      params.push(latitude, longitude, latitude);
    }

    query += `
	  FROM clinics c
	  WHERE c.status = 0
	    AND c.delete_status = 0
	`;

    if (city) {
      query += ` AND LOWER(TRIM(c.clinic_city)) = LOWER(TRIM(?))`;
      params.push(city);
    }

    if (state) {
      query += ` AND LOWER(TRIM(c.clinic_state)) = LOWER(TRIM(?))`;
      params.push(state);
    }

    if (country) {
      query += ` AND LOWER(TRIM(c.clinic_country)) = LOWER(TRIM(?))`;
      params.push(country);
    }

    if (patientLangList.length > 0) {
      const orClauses = patientLangList
        .map(() => "(JSON_CONTAINS(c.languages, JSON_QUOTE(?)) OR LOWER(c.languages) LIKE LOWER(?))")
        .join(" OR ");
      query += ` AND (${orClauses})`;
      patientLangList.forEach((l) => params.push(l, `%${l}%`));
    }

    if (search) {
      query += ` AND (LOWER(c.clinic_name) LIKE LOWER(?) OR LOWER(c.branch_name) LIKE LOWER(?) OR LOWER(c.clinic_location) LIKE LOWER(?) OR LOWER(c.address) LIKE LOWER(?))`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    if (hasCoordinates) {
      query += `
    		ORDER BY (approx_distance IS NULL), approx_distance ASC
  		`;
    } else {
      query += ` ORDER BY c.created_at ASC `;
    }
    query += ` LIMIT ? OFFSET ?`;
    params.push(pageSize, offsett);


    const [dbClinics] = await db.query(query, params);

    dbClinics.forEach((clinic) => {
      clinic.languages = parseClinicLanguages(clinic.languages);
    });

    if (!dbClinics.length) {
      return res.status(200).json({
        success: true,
        message: "clinics fetched successfully",
        clinics: []
      });
    }
    if (!hasCoordinates) {
      return res.status(200).json({
        success: true,
        message: "clinics fetched successfully",
        clinics: dbClinics,
        pageCount: Math.ceil(totalCount / pageSize),
      });
    }

    // ================= FILTER < 200 KM =================
    // If search is provided, keep all clinics and only route clinics with coordinates to distance matrix.
    // Otherwise, apply the < 200 km cutoff.
    const nearbyClinics = search
      ? dbClinics.filter(c => c.latitude && c.longitude)
      : dbClinics.filter(c => c.approx_distance != null && c.approx_distance < 200);

    if (!nearbyClinics.length) {
      dbClinics.forEach((clinic) => {
        clinic.distance = clinic.distance != null ? Number(clinic.distance) : (clinic.approx_distance != null ? Number(clinic.approx_distance) : 0);
        clinic.duration_text = clinic.duration_text || null;
      });
      return res.status(200).json({
        success: true,
        message: "clinics fetched successfully",
        clinics: dbClinics,
        pageCount: Math.ceil(totalCount / pageSize)
      });
    }

    // ================= DISTANCE CALCULATION (FREE SQL HAVERSINE) =================
    // Use approx_distance computed in SQL instead of calling Google Distance Matrix per search
    let updatedClinics = [...dbClinics];

    // Ensure all clinics in updatedClinics have distance and duration_text populated
    updatedClinics.forEach((clinic) => {
      clinic.distance = clinic.distance != null ? Number(clinic.distance) : (clinic.approx_distance != null ? Number(clinic.approx_distance) : 0);
      clinic.duration_text = clinic.duration_text || null;
    });

    // ================= FINAL SORT =================
    updatedClinics.sort(
      (a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity)
    );

    return res.status(200).json({
      success: true,
      message: "clinics fetched successfully",
      clinics: updatedClinics,
      pageCount: Math.ceil(totalCount / pageSize),
    });

  } catch (error) {
    console.error("Error fetching clinics:", error);
    error.module = "clinics";
    next(error);
  }
};

const getClinicByUserId = async (req, res, next) => {
  const currentUser = req.user;

  const user_id = currentUser.id;
  const branch_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  if (!branch_id) {
    return res
      .status(400)
      .json({ success: false, message: "Branch ID is missing in token" });
  }


  try {

    let mainClinicName = null;

    if (currentUser.role_id === 3) {
      const [mainClinicRows] = await db.query(
        `SELECT clinic_id FROM clinics WHERE id = ? LIMIT 1`,
        [currentUser.branch_id]
      );

      if (mainClinicRows.length > 0) {
        const mainClinicId = mainClinicRows[0].clinic_id;

        const [mainClinicNameRows] = await db.query(
          `SELECT clinic_name AS main_clinic_name FROM clinics WHERE clinic_id = ? AND branch_id = ? LIMIT 1`,
          [mainClinicId, mainClinicId]
        );

        if (mainClinicNameRows.length > 0) {
          mainClinicName = mainClinicNameRows[0].main_clinic_name;
        }
      }
    }

    const [clinics] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_id AS clinic_unique_id,
        c.branch_id AS branch_id,
        c.branch_name,
        c.person_name,
        c.email,
        c.mobile_number,
        c.phone_country_code,
        c.clinic_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        c.brief AS description,
        c.medication_billing_status,
        c.treatment_billing_status,
        c.currency,
        c.languages,
        c.created_at,
        c.updated_at,
        GROUP_CONCAT(ci.clinic_images) AS clinic_images
      FROM clinics c
      LEFT JOIN clinic_images ci ON ci.clinic_id = c.id AND ci.status = 0
      WHERE c.id = ?
      GROUP BY c.id
    `,
      [branch_id]
    );



    if (clinics.length === 0) {
      return res
        .status(404)
        .json({ message: "Clinic not found for this user" });
    }

    const clinic = clinics[0];

    clinic.languages = parseClinicLanguages(clinic.languages);

    clinic.clinic_images = clinic.clinic_images
      ? clinic.clinic_images.split(",").map((img) => img.trim())
      : [];

    if (mainClinicName) {
      clinic.main_clinic_name = mainClinicName;
    }

    res.status(200).json({
      success: true,
      message: "clinics feteched successfully",
      clinic,
    });
  } catch (error) {
    console.error("Error fetching clinic by user id:", error);
    // res.status(500).json({ message: "Internal server error" });
    error.module = "clinics";
    next(error);
  }
};
const getallpatientsandappointmentscount = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || ![2, 3, 4, 5].includes(currentUser.role_id)) {
    return res.status(403).json({
      message:
        "Access denied. Only branch_admin or clinic_admin can access this data.",
    });
  }

  try {

    let doctor_id = "";
    if (currentUser.role_id === 4) {
      const [getdoctorId] = await db.query(
        `SELECT id FROM doctors WHERE user_id =?`,
        [currentUser.id]
      );
      doctor_id = getdoctorId[0].id;
    }
    const branch_id = currentUser.branch_id;
    // Get today's date string in 'YYYY-MM-DD' format (UTC)
    const today = new Date();
    const todayStr = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())
    )
      .toISOString()
      .split("T")[0];

    let acQuery = `
      SELECT COUNT(*) AS todays_appointments_count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar
        ON a.status IN (2,3,5,4) AND ar.appointment_id = a.id AND ar.status IN (0,1,3,5) AND ar.delete_status = 0
      WHERE a.branch_id = ?
        AND a.delete_status = 0
        AND 
          IFNULL(ar.rescheduled_date, a.appointment_date) = ?
      `;
    let acParams = [branch_id, todayStr];
    if (doctor_id) {
      acQuery += ` AND (a.doctor_id=? OR ar.doctor_id =?)`;
      acParams.push(doctor_id, doctor_id);
    }
    // Count today's appointments considering reschedules
    const [appointmentCountResult] = await db.query(acQuery, acParams);

    let pcQuery = `
      SELECT COUNT(DISTINCT user_id) AS patients_count
      FROM appointments
      WHERE branch_id = ? AND delete_status = 0 AND status IN (0,1,2,4,3,5) 
      `;
    let pcParams = [branch_id];
    if (doctor_id) {
      pcQuery += ` AND (doctor_id=?)`;
      pcParams.push(doctor_id);
    }
    // Count distinct patients in the branch
    const [patientsCountResult] = await db.query(pcQuery, pcParams);

    // count new patients count
    let ncQuery = ` SELECT COUNT(DISTINCT a.user_id) AS new_patients_count
      FROM appointments a
      WHERE a.branch_id = ?
        AND a.delete_status = 0
        AND MONTH(a.created_at) = MONTH(CURRENT_DATE())
        AND YEAR(a.created_at) = YEAR(CURRENT_DATE())
        AND NOT EXISTS (
          SELECT 1
          FROM appointments b
          WHERE b.user_id = a.user_id
            AND b.created_at < DATE_FORMAT(CURRENT_DATE(), '%Y-%m-01')
            AND b.delete_status = 0
          ) `;
    let ncParams = [branch_id];
    if (doctor_id) {
      ncQuery += ` AND a.doctor_id=?`;
      ncParams.push(doctor_id);
    }
    const [newPatientsCount] = await db.query(ncQuery, ncParams);

    let query = `SELECT SUM(total_amount) AS total_amount FROM bills  WHERE clinic_id=?`;
    let params = [branch_id];
    if (doctor_id) {
      query += `  AND created_by=? `;
      params.push(req.user.id);
    }
    const [totalamount] = await db.query(query, params);
    let balancequery = `SELECT SUM(due_amount) AS total_amount FROM bills  WHERE clinic_id=? `;
    let balanceparams = [branch_id];
    if (doctor_id) {
      balancequery += `  AND created_by=? `;
      balanceparams.push(req.user.id);
    }
    const [balanceamount] = await db.query(balancequery, balanceparams);
    let reQuery = ``;
    reQuery = `SELECT SUM(clinic_share) AS revenue_today FROM clinic_payments_cashfree WHERE clinic_id=? AND status='captured' 
                                           AND DATE(created_at)=?`
    let reparams = [branch_id, todayStr];
    if (doctor_id) {
      reQuery = `SELECT SUM(cp.clinic_share) AS revenue_today 
                    FROM clinic_payments_cashfree cp
                    LEFT JOIN bills b on b.id=cp.bill_id
                    WHERE cp.clinic_id=? AND cp.status='captured' 
                                           AND DATE(cp.created_at)=?
                                           AND b.created_by=?`;

      reparams = [branch_id, todayStr, req.user.id];
    }

    const [[revenuetoday]] = await db.query(reQuery, reparams);

    const [[activet]] = await db.query(`SELECT COUNT(id) AS act_t FROM user_treatments WHERE branch_id=? AND status='inprogress'`, [branch_id]);
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: {
        todays_appointments_count:
          appointmentCountResult[0].todays_appointments_count,
        patients_count: patientsCountResult[0].patients_count,
        new_patients_count: newPatientsCount[0].new_patients_count,
        revenue_today: revenuetoday.revenue_today ? revenuetoday.revenue_today : 0,
        active_treatments: activet.act_t || 0,
        pending_payments: balanceamount[0].total_amount || 0,
        total_payments: totalamount[0].total_amount || 0,
      },
    });
  } catch (error) {
    console.error("Error fetching counts:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "clinics";
    next(error);
  }
};
// const getallPatients = async (req, res,next) => {
//   const currentUser = req.user;

//   // Check if the user has the right role (branch_admin, clinic_admin, or receptionist)
//   if (!currentUser || ![2, 3,4, 5].includes(currentUser.role_id)) {
//     return res.status(403).json({ message: 'Access denied. Only branch_admin, clinic_admin, or receptionist can access this data.' });
//   }

//   const branch_id = currentUser.branch_id;

//   try {
//     let query = ` SELECT DISTINCT  u.id AS user_id,
//                u.full_name,
//                u.email,
//                u.phone_number,
//                u.gender,
//                u.dob,
//                TIMESTAMPDIFF(YEAR, STR_TO_DATE(CONCAT('01/', u.dob), '%d/%m/%Y'), CURDATE())
//     - (DATE_FORMAT(CURDATE(), '%m') < DATE_FORMAT(STR_TO_DATE(CONCAT('01/', u.dob), '%d/%m/%Y'), '%m'))
//     AS age,
//                u.status,
//                u.created_at
//         FROM appointments a
//         LEFT JOIN users u ON a.user_id = u.id
//         WHERE u.delete_status = 0
//           AND a.delete_status = 0
//           AND a.branch_id = ?
//           AND a.status IN(0,1,2,4)
//       `;
//       let params=[branch_id];
//       // if(currentUser.role_id===4){
//       //   const[getdocotorId] = await db.query(`SELECT id FROM doctors WHERE user_id =?`,[currentUser.id]);
//       // query += ' AND a.doctor_id = ?';
//       // params.push(getdocotorId[0].id);
//       // }
//       query+=` ORDER BY u.created_at ASC`;

//       const [patients] = await db.query(query,params);

//     // Check if patients data is returned
//     if (patients.length > 0) {
//       return res.status(200).json({ success: true, patients: patients });
//     } else {
//       return res.status(200).json({ success: false, message: "No patients found." });
//     }

//   } catch (error) {
//     console.error('Error fetching patients:', error);
//  // return res.status(500).json({ message: 'Internal server error' });
// error.module = "patients";
// next(error);
//   }
// };

const getallPatients1 = async (req, res, next) => {
  const currentUser = req.user;
  const branch_id = req.body?.branch_id ?? req.user?.branch_id ?? null;
  const {
    doctor_id = null,
    date = null,
    treatment_id = null,
    patient_search = null,
    status = 0,
    limit = 10,
    offset = 1,
  } = req.body || {};
  const offsett = (offset - 1) * limit;
  try {
    const params = [];
    let query = `
      SELECT DISTINCT  
        u.id AS user_id,
        u.full_name,
        u.email,
        u.phone_number,
        u.alternate_phone_number,
        u.gender,
        u.dob,
        u.status,
        u.created_at
      FROM users u
    `;

    let whereClause = ` u.role_id=7 AND u.delete_status = 0 AND u.status = 0`;
    let recordcountquery = `SELECT   
        COUNT(DISTINCT u.id) AS record_count
      FROM users u`;
    // === CASE: Only treatment_id provided ===
    if (treatment_id && !doctor_id && !date) {
      query += `
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      whereClause += ` AND t.delete_status = 0 AND t.treatment_type = ? AND t.branch_id = ?`;
      params.push(treatment_id, branch_id);
      recordcountquery += `
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;;
    } else {
      // Appointments and Treatments
      query += `
        LEFT JOIN appointments a ON a.user_id = u.id
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      whereClause += ` AND (
        (
          a.delete_status = 0 AND a.branch_id = ? AND a.status IN (0,1,3,2,4,5)
      `;
      params.push(branch_id);
      recordcountquery += `
        LEFT JOIN appointments a ON a.user_id = u.id
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      if (doctor_id) {
        whereClause += ` AND a.doctor_id = ?`;
        params.push(doctor_id);
      }

      if (date) {
        whereClause += ` AND DATE(a.appointment_date) = ?`;
        params.push(date);
      }

      whereClause += `)`;

      // Include treatments if doctor or treatment_id is provided
      if (doctor_id || treatment_id) {
        whereClause += ` OR (
          t.delete_status = 0 AND t.branch_id = ?`;
        params.push(branch_id);

        if (doctor_id) {
          whereClause += ` AND t.doctor_id = ?`;
          params.push(doctor_id);
        }

        if (treatment_id) {
          whereClause += ` AND t.treatment_type = ?`;
          params.push(treatment_id);
        }

        whereClause += `)`;
      }

      whereClause += ` )`; // end outer OR
    }

    if (patient_search && patient_search.trim()) {
      whereClause += `  AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ? OR u.alternate_phone_number LIKE ?) `;
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }


    query += `
      WHERE ${whereClause}
      ORDER BY u.created_at ASC LIMIT ? OFFSET ?
    `;
    params.push(limit, offsett);
    recordcountquery += ` WHERE ${whereClause} `;
    let [[recordcount]] = await db.query(recordcountquery, params);
    let [patients] = await db.query(query, params);
    let type = "";
    const today = new Date();
    const istToday = new Date(today.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const todayformat = istToday.toISOString().split("T")[0];
    let patientss = await Promise.all(
      patients.map(async (item) => {
        let data_view_access = 0;

        const [medicalHistoryy] = await db.query(
          `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM user_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.user_id = ? AND umh.delete_status=0;
                    `,
          [item.user_id]);
        const [[gettreatmentscounts]] = await db.query(
          `SELECT COUNT(id) AS treatments_count 
                 FROM user_treatments WHERE user_id=? AND type=1 AND branch_id=? AND delete_status=0`,
          [item.user_id, branch_id]
        );

        const [[getappointements]] = await db.query(
          `SELECT count(id) AS count FROM appointments 
                           WHERE status IN(0,2) AND user_id =? AND branch_id =?`,
          [item.user_id, branch_id]
        );
        const [[getappointementss]] = await db.query(
          `SELECT count(id) AS count FROM appointments 
                           WHERE status IN(1,4) AND user_id =? AND branch_id =?`,
          [item.user_id, branch_id]
        );
        if (getappointements.count >= 0 && getappointementss.count === 0) {
          type = "new";
        } else if (getappointementss.count > 0) {
          type = "old";
        }

        item.age = item.dob ? formatDob(item.dob) : 0;

        let visitparams = [item.user_id];
        let lastvisitquery = `
      SELECT 
          a.id,
       IFNULL(
  CASE 
    WHEN a.status IN (2,3,4,5) THEN ar.rescheduled_date 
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
) AS appointment_time_slot
FROM appointments a
LEFT JOIN appointments_reschedule ar 
    ON ar.appointment_id = a.id 
   AND ar.status IN (0,1) 
    AND a.status IN(1,4)
   AND ar.delete_status = 0
LEFT JOIN users p 
    ON a.user_id = p.id
WHERE a.delete_status = 0 AND a.status IN (1,4) AND a.user_id=?

           `;
        if (branch_id) {
          // console.log("branch_id",branch_id);
          lastvisitquery += ` AND a.branch_id =?`;
          visitparams.push(branch_id);
          const [viewaccess] = await db.query(`SELECT id FROM patient_data_access WHERE user_id=? AND branch_id=? AND date >=?`,
            [item.user_id, branch_id, String(todayformat)]);
          if (viewaccess.length > 0) {
            data_view_access = 1;
          }
          else {
            const [getexams] = await db.query(`SELECT id FROM user_examinations WHERE user_id=? AND branch_id !=? AND delete_status=0`,
              [item.user_id, branch_id]);
            const [gettreats] = await db.query(`SELECT id FROM user_treatments WHERE user_id=? AND branch_id !=? AND delete_status=0`,
              [item.user_id, branch_id]);

            const [getmeds] = await db.query(`SELECT tm.id FROM user_treatments ut 
              JOIN treatment_medications tm ON ut.id = tm.treatment_id
              WHERE ut.user_id=? AND ut.branch_id !=? AND ut.delete_status=0`,
              [item.user_id, branch_id]);

            if (getexams.length > 0 || gettreats.length > 0 || getmeds.length > 0) {
              data_view_access = 0;
            }
            else {
              data_view_access = 1;
            }
          }
        }
        lastvisitquery += `  ORDER BY 
    appointment_date DESC`;
        const [[lastvisit]] = await db.query(lastvisitquery, visitparams);
        return {
          ...item,
          data_view_access: data_view_access,
          type: type,
          // apt_id:lastvisit.id,
          last_visit: lastvisit ? formatLocalDate(lastvisit.appointment_date) : null,
          treatments: gettreatmentscounts
            ? gettreatmentscounts.treatments_count
            : 0,
          medical_history: medicalHistoryy ? medicalHistoryy : [],
        };
      })
    );
    let whereClauses = ``;
    let searchTerms = ``;
    if (status === 1) {
      let paramss = [];
      let querys = `SELECT DISTINCT  
        id AS user_id,
        full_name,
        email,
        phone_number,
        alternate_phone_number,
        gender,
        dob,
        status,
        created_at
      FROM users `;
      let recordcountquerys = `SELECT COUNT(DISTINCT  
        id) AS record_count
      FROM users `;
      if (
        patient_search === null ||
        patient_search === undefined ||
        patient_search.length === 0
      ) {
        return res.status(200).json({
          success: false,

          message: "No patients found.",
        });
      }
      if (patient_search && patient_search.trim()) {
        whereClauses += ` AND(  full_name LIKE ? OR email LIKE ? OR phone_number LIKE ? OR alternate_phone_number LIKE ?)`;
        searchTerms = `%${patient_search.trim()}%`;
        paramss.push(searchTerms, searchTerms, searchTerms, searchTerms);
      }
      querys += `
      WHERE role_id=7 ${whereClauses}  
      ORDER BY created_at ASC
    `;
      recordcountquerys += `
      WHERE role_id=7 ${whereClauses}  
    `;
      [[recordcount]] = await db.query(recordcountquerys, paramss);
      [patients] = await db.query(querys, paramss);

      patientss = await Promise.all(
        patients.map(async (item) => {
          const [medicalHistoryyy] = await db.query(
            `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM user_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.user_id = ? AND umh.delete_status=0;
                    `,
            [item.user_id, branch_id]);
          const [[gettreatmentscount]] = await db.query(
            `SELECT COUNT(id) AS treatments_count 
                 FROM user_treatments WHERE user_id=? AND type=1 AND branch_id=? AND delete_status=0`,
            [item.user_id, branch_id]
          );
          const [[getappointements]] = await db.query(
            `SELECT count(id) AS count FROM appointments 
                           WHERE status IN(0,2) AND user_id =? AND branch_id =?`,
            [item.user_id, branch_id]
          );
          const [[getappointementss]] = await db.query(
            `SELECT count(id) AS count FROM appointments 
                           WHERE status IN(1,4) AND user_id =? AND branch_id =?`,
            [item.user_id, branch_id]
          );
          if (getappointements.count >= 0 && getappointementss.count === 0) {
            type = "new";
          } else if (getappointementss.count > 0) {
            type = "old";
          }
          item.age = item.dob ? formatDob(item.dob) : null;
          let visittparams = [item.user_id];
          let lastvisittquery = `
      SELECT 
          a.id,
       IFNULL(
  CASE 
    WHEN a.status IN (2,3,4,5) THEN ar.rescheduled_date 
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
) AS appointment_time_slot
FROM appointments a
LEFT JOIN appointments_reschedule ar 
    ON ar.appointment_id = a.id 
   AND ar.status IN (0,1) 
    AND a.status IN(1,4)
   AND ar.delete_status = 0
LEFT JOIN users p 
    ON a.user_id = p.id
WHERE a.delete_status = 0 AND a.status IN (1,4) AND a.user_id=?

           `;
          if (branch_id) {
            lastvisittquery += ` AND a.branch_id =?`;
            visittparams.push(branch_id);
          }
          lastvisittquery += `  ORDER BY 
    appointment_date DESC`;
          const [[lastvisitt]] = await db.query(lastvisittquery, visittparams);
          return {
            ...item,
            type: type,
            // apt_id:lastvisitt.id,
            last_visit: lastvisitt ? formatLocalDate(lastvisitt.appointment_date) : null,
            treatments: gettreatmentscount
              ? gettreatmentscount.treatments_count
              : 0,
            medical_history: medicalHistoryyy ? medicalHistoryyy : []
          };
        })
      );
      return res.status(200).json({
        success: true,
        page_count: recordcount.record_count ? Math.ceil(recordcount.record_count / limit) : 0,
        success: patients.length > 0,
        ...(patients.length > 0
          ? { patientss }
          : { message: "No patients found." }),
      });
    }
    return res.status(200).json({
      success: true,
      page_count: recordcount.record_count ? Math.ceil(recordcount.record_count / limit) : 0,
      success: patients.length > 0,
      ...(patients.length > 0
        ? { patientss }
        : { message: "No patients found." }),
    });
  } catch (error) {
    console.error("Error fetching patients:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "patients";
    next(error);
  }
};
const getallPatients = async (req, res, next) => {
  const currentUser = req.user;
  const branch_id = req.body?.branch_id ?? req.user?.branch_id ?? null;
  const {
    doctor_id = null,
    date_range = null,
    treatment_id = null,
    patient_search = null,
    status = 0,
    limit = 10,
    offset = 1,
    patient_type,
  } = req.body || {};
  const offsett = (offset - 1) * limit;
  try {
    // === OPTIMIZED PATIENT SEARCH FOR APPOINTMENT BOOKING ===
    if (Number(status) === 1) {
      const term = (patient_search || "").trim();
      if (!term) {
        return res.status(200).json({
          success: true,
          patientss: [],
          message: "No patients found.",
        });
      }

      const contains = `%${term}%`;
      const startsWith = `${term}%`;
      const spaceStarts = `% ${term}%`;

      const isNumeric = /^\d+$/.test(term);
      const isEmailSearch = term.includes("@");

      let whereClauses = `role_id = 7 AND delete_status = 0`;
      let paramss = [];

      if (isNumeric) {
        whereClauses += ` AND (phone_number LIKE ? OR alternate_phone_number LIKE ?)`;
        paramss.push(contains, contains);
      } else if (isEmailSearch) {
        whereClauses += ` AND (email LIKE ? OR full_name LIKE ?)`;
        paramss.push(contains, contains);
      } else {
        whereClauses += ` AND (full_name LIKE ? OR email LIKE ? OR phone_number LIKE ? OR alternate_phone_number LIKE ?)`;
        paramss.push(contains, contains, contains, contains);
      }

      const querys = `
        SELECT DISTINCT  
          id AS user_id,
          full_name,
          email,
          phone_number,
          alternate_phone_number,
          gender,
          dob,
          status,
          created_at
        FROM users
        WHERE ${whereClauses}
        ORDER BY 
          CASE 
            WHEN full_name LIKE ? THEN 1
            WHEN full_name LIKE ? THEN 2
            WHEN full_name LIKE ? THEN 3
            ELSE 4
          END,
          full_name ASC
        LIMIT 50
      `;

      const allParams = [...paramss, startsWith, spaceStarts, contains];
      const [patients] = await db.query(querys, allParams);

      const today = new Date();
      const istToday = new Date(today.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
      const todayformat = istToday.toISOString().split("T")[0];

      const patientss = await Promise.all(
        patients.map(async (item) => {
          let type = "new";
          const [medicalHistoryyy] = await db.query(
            `SELECT mho.id, umh.id AS umh_id, mho.name, mho.severity_status
             FROM user_medicalhistory umh
             JOIN medical_history_options mho ON umh.medical_history = mho.id
             WHERE umh.user_id = ? AND umh.delete_status = 0`,
            [item.user_id]
          );

          let treatmentsCount = 0;
          let lastVisit = null;
          if (branch_id) {
            const [[gettreatmentscount]] = await db.query(
              `SELECT COUNT(id) AS treatments_count 
               FROM user_treatments 
               WHERE user_id = ? AND type = 1 AND branch_id = ? AND delete_status = 0`,
              [item.user_id, branch_id]
            );
            treatmentsCount = gettreatmentscount ? gettreatmentscount.treatments_count : 0;

            const [[getappointementss]] = await db.query(
              `SELECT count(a.id) AS count 
               FROM appointments a
               LEFT JOIN appointments_reschedule ar ON a.id = ar.appointment_id
               WHERE a.user_id = ? AND a.branch_id = ? 
                 AND IFNULL(ar.rescheduled_date, a.appointment_date) < ?`,
              [item.user_id, branch_id, todayformat]
            );
            if (getappointementss && getappointementss.count > 0) {
              type = "old";
            }

            const [[lastvisitt]] = await db.query(
              `SELECT a.id,
                 IFNULL(CASE WHEN a.status IN (2,3,4,5) THEN ar.rescheduled_date ELSE a.appointment_date END, a.appointment_date) AS appointment_date
               FROM appointments a
               LEFT JOIN appointments_reschedule ar ON ar.appointment_id = a.id AND ar.status IN (0,1) AND a.status IN (1,4) AND ar.delete_status = 0
               WHERE a.delete_status = 0 AND a.status IN (1,4) AND a.user_id = ? AND a.branch_id = ?
               ORDER BY appointment_date DESC LIMIT 1`,
              [item.user_id, branch_id]
            );
            if (lastvisitt) {
              lastVisit = formatLocalDate(lastvisitt.appointment_date);
            }
          }

          return {
            ...item,
            type,
            last_visit: lastVisit,
            treatments: treatmentsCount,
            medical_history: medicalHistoryyy || [],
          };
        })
      );

      return res.status(200).json({
        success: true,
        page_count: 1,
        patientss,
      });
    }

    const params = [];
    let query = `
      SELECT DISTINCT  
        u.id AS user_id,
        u.full_name,
        u.email,
        u.phone_number,
        u.alternate_phone_number,
        u.gender,
        u.dob,
        u.status,
        u.created_at,
        u.profile
    `;

    let whereClause = ` u.role_id=7 AND u.delete_status = 0 `;
    query += `FROM users u`;
    let recordcountquery = `SELECT   
        COUNT(DISTINCT u.id) AS record_count
      FROM users u`;

    const now = new Date();
    const curDate = now.toISOString().slice(0, 10);
    const curTime = now.toTimeString().slice(0, 5);
    let startDate = '1970-01-01', endDate = curDate;
    // console.log("s",startDate,"e",endDate);

    // console.log("Current Date:", curDate); 
    // console.log("Current Time:", curTime)

    const today = new Date();
    const istToday = new Date(today.toLocaleString("en-US", { timeZone: "Asia/Kolkata" }));
    const todayformat = istToday.toISOString().split("T")[0];
    let start, end;
    // === CASE: Only treatment_id provided ===
    if (treatment_id && !doctor_id && !date_range && !patient_type) {
      query += `
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      whereClause += ` AND t.delete_status = 0 AND t.treatment_type = ? AND t.branch_id = ?`;
      params.push(treatment_id, branch_id);
      recordcountquery += `
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
    } else {
      // Appointments and Treatments
      query += `
        LEFT JOIN appointments a ON a.user_id = u.id
        LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      whereClause += ` AND (
        (
          a.delete_status = 0  AND a.status IN (0,1,3,2,4,5)
      `;
      if (branch_id) {
        whereClause += ` AND a.branch_id = ? `;
        params.push(branch_id);
      }
      recordcountquery += `
        LEFT JOIN appointments a ON a.user_id = u.id
        LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id
        LEFT JOIN user_treatments t ON t.user_id = u.id
      `;
      if (doctor_id) {
        whereClause += ` AND a.doctor_id = ? `;
        params.push(doctor_id);
      }
      if (treatment_id) {
        whereClause += ` AND t.delete_status = 0 AND t.treatment_type = ?`;
        params.push(treatment_id);
      }

      if (date_range) {
        const today = new Date();

        if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
          startDate = endDate = date_range;
          start = startDate;
        }
        else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
          const [starts, ends] = date_range.split(",");
          startDate = start;
          endDate = end;
          start = starts;
          end = ends;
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
          start =
            typeof startDate === "string"
              ? startDate
              : startDate.toISOString().split("T")[0];
          end =
            typeof endDate === "string"
              ? endDate
              : endDate.toISOString().split("T")[0];
          whereClause += `  AND (
  IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?
)`;

          params.push(start, end);
          startDate = start;
          //  console.log("Start",start)
          // console.log("End",end)
        }
      }

      let condition = "";
      if (patient_type === "old") {
        condition = `
    AND EXISTS (
      SELECT 1
      FROM appointments b
      LEFT JOIN appointments_reschedule br ON b.id=br.appointment_id
      WHERE b.user_id = u.id AND b.branch_id=?
        
        AND (
  IFNULL(br.rescheduled_date, b.appointment_date) < ?
)
    )
  `;
        params.push(branch_id, date_range ? start : todayformat);

      } else if (patient_type === "new") {
        condition = `
    AND NOT EXISTS (
      SELECT 1
      FROM appointments b
      LEFT JOIN appointments_reschedule br ON b.id=br.appointment_id
      WHERE b.user_id = u.id AND b.branch_id=?
       
        AND (
  IFNULL(br.rescheduled_date, b.appointment_date) < ?
)
    )
  `;
        params.push(branch_id, date_range ? start : todayformat);
      }
      // console.log(start)

      if (patient_type) {
        if (date_range && !(date_range === "today" || /^\d{4}-\d{2}-\d{2}$/.test(date_range))) {
          condition += `
    AND EXISTS (
      SELECT 1
      FROM appointments b
      LEFT JOIN appointments_reschedule br ON b.id=br.appointment_id
      WHERE b.user_id = u.id AND b.branch_id=?
        
        AND (
  IFNULL(br.rescheduled_date, b.appointment_date) BETWEEN ? AND ?
)
    )
  `;
          params.push(branch_id, start, end);
        }
      }
      //console.log("todayformat",todayformat);
      whereClause += condition;
      params.push()

      whereClause += `)`;

      // Include treatments if doctor or treatment_id is provided
      if (doctor_id || treatment_id) {
        // whereClause += ` AND (
        // t.delete_status = 0 AND t.branch_id = ?`;
        // params.push(branch_id);

        // if (doctor_id) {
        // whereClause += ` AND t.doctor_id = ?`;
        // params.push(doctor_id);
        // }

        if (treatment_id) {
          whereClause += ` AND t.treatment_type = ?`;
          params.push(treatment_id);
        }

        // whereClause += `)`;
      }

      whereClause += ` )`; // end outer OR
    }

    if (patient_search && patient_search.trim()) {
      whereClause += `  AND (u.full_name LIKE ?  `;
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm);
    }
    if ([1, 5, 6, 8].includes(req.user.role_id) && patient_search && patient_search.trim()) {
      whereClause += `  OR u.email LIKE ? OR u.phone_number LIKE ? OR u.alternate_phone_number LIKE ? `;
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm);
    } if (patient_search && patient_search.trim()) {
      whereClause += ` ) `
    }


    query += `
      WHERE ${whereClause}
      ORDER BY u.created_at ASC LIMIT ? OFFSET ?
    `;
    params.push(limit, offsett);
    recordcountquery += ` WHERE ${whereClause} `;

    let [[recordcount]] = await db.query(recordcountquery, params);
    // console.log(query);
    // console.log(params);
    let [patients] = await db.query(query, params);

    //  console.log(patients);
    let patientss = await Promise.all(
      patients.map(async (item) => {
        let data_view_access = 0;
        let type = "";
        if (patient_type) type = patient_type;
        const [medicalHistoryy] = await db.query(
          `SELECT mho.id,umh.id AS umh_id, mho.name,mho.severity_status
            FROM user_medicalhistory umh
            JOIN medical_history_options mho ON umh.medical_history = mho.id
            WHERE umh.user_id = ? AND umh.delete_status=0 
            ORDER BY mho.name ASC
                    `,
          [item.user_id]);
        const [[gettreatmentscounts]] = await db.query(
          `SELECT COUNT(id) AS treatments_count 
                 FROM user_treatments WHERE user_id=? AND type=1 AND branch_id=? AND delete_status=0`,
          [item.user_id, branch_id]
        );

        // const [[getappointements]] = await db.query(
        //   `SELECT count(id) AS count FROM appointments a
        //                    WHERE status IN(0,2) AND user_id =? AND branch_id =?`,
        //   [item.user_id, branch_id]
        // );

        let aptquery = `SELECT count(a.id) AS count FROM appointments  a
                         LEFT JOIN appointments_reschedule ar ON a.id=ar.appointment_id
                           WHERE  a.user_id =? AND a.branch_id =? 
                           AND IFNULL(ar.rescheduled_date, a.appointment_date) <?`
        let aptparams = [item.user_id, branch_id, todayformat];
        let newaptquery = aptquery;
        if (date_range) {
          //       aptquery+= `  AND (
          //   IFNULL(ar.rescheduled_date, a.appointment_date) < ?
          // )`;
          // aptparams.push(start);

          aptquery += ` AND EXISTS (
              SELECT 1
              FROM appointments b
              LEFT JOIN appointments_reschedule br ON b.id=br.appointment_id
              WHERE b.user_id = a.user_id AND b.branch_id=?
                
                AND (
          IFNULL(br.rescheduled_date, b.appointment_date) < ?
        )
            )`;

          aptparams.push(branch_id, date_range ? start : todayformat);
        }
        if (!patient_type) {
          const [[getappointementss]] = await db.query(aptquery, aptparams);
          //  console.log("user_id",item.user_id,getappointementss,getappointementss.count>0?"old":"new");
          if (getappointementss.count > 0) {
            type = "old";
          } else {

            type = "new";
          }
        }

        item.age = item.dob ? formatDob(item.dob) : "-";

        let visitparams = [item.user_id];
        let lastvisitquery = `
      SELECT 
          a.id,
       IFNULL(
  CASE 
    WHEN a.status IN (2,3,4,5) THEN ar.rescheduled_date 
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
) AS appointment_time_slot
FROM appointments a
LEFT JOIN appointments_reschedule ar 
    ON ar.appointment_id = a.id 
   AND ar.status IN (0,1) 
    AND a.status IN(1,4)
   AND ar.delete_status = 0
LEFT JOIN users p 
    ON a.user_id = p.id
WHERE a.delete_status = 0 AND a.status IN (1,4) AND a.user_id=?

           `;
        if (branch_id) {
          //  console.log("branch_id",branch_id);
          lastvisitquery += ` AND a.branch_id =?`;
          visitparams.push(branch_id);
          const [viewaccess] = await db.query(`SELECT id FROM patient_data_access WHERE user_id=? AND branch_id=? AND date >=?`,
            [item.user_id, branch_id, String(todayformat)]);
          if (viewaccess.length > 0) {
            data_view_access = 1;
          }
          else {
            const [getexams] = await db.query(`SELECT id FROM user_examinations WHERE user_id=? AND branch_id !=? AND delete_status=0`,
              [item.user_id, branch_id]);
            const [gettreats] = await db.query(`SELECT id FROM user_treatments WHERE user_id=? AND branch_id !=? AND delete_status=0`,
              [item.user_id, branch_id]);

            const [getmeds] = await db.query(`SELECT tm.id FROM user_treatments ut 
              JOIN treatment_medications tm ON ut.id = tm.treatment_id
              WHERE ut.user_id=? AND ut.branch_id !=? AND ut.delete_status=0`,
              [item.user_id, branch_id]);

            if (getexams.length > 0 || gettreats.length > 0 || getmeds.length > 0) {
              data_view_access = 0;
            }
            else {
              data_view_access = 1;
            }
          }
        }
        lastvisitquery += `  ORDER BY 
    appointment_date DESC`;
        const [[lastvisit]] = await db.query(lastvisitquery, visitparams);
        return {
          ...item,
          data_view_access: data_view_access,
          type: type,
          // apt_id:lastvisit.id,
          last_visit: lastvisit ? formatLocalDate(lastvisit.appointment_date) : null,
          treatments: gettreatmentscounts
            ? gettreatmentscounts.treatments_count
            : 0,
          medical_history: medicalHistoryy ? medicalHistoryy : [],
        };
      })
    );
    return res.status(200).json({
      success: true,
      page_count: recordcount.record_count ? Math.ceil(recordcount.record_count / limit) : 0,

      ...(patients.length > 0
        ? { patientss }
        : { message: "No patients found." }),
    });
  } catch (error) {
    console.error("Error fetching patients:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "patients";
    next(error);
  }
};
const senddataaccessOtp = async (req, res, next) => {
  const { user_id } = req.body;
  const clinic_id = req.user.branch_id;
  if (!user_id) {
    return res.status(400).json({
      success: false,
      message: " user_id is required",
    });
  }
  try {
    const otp = generateOTP();
    const now = new Date();
    let response;

    const [[getuser]] = await db.query(
      `SELECT id,phone_number,phone_country_code,email FROM users WHERE id=?`,
      [user_id]
    );
    const email = getuser.email;
    if (getuser.phone_country_code == "+91") {
      response = await sendMsg91Otp(getuser.phone_number, otp, getuser.phone_country_code);
    }
    const [[clinic]] = await db.query(`SELECT clinic_name,clinic_location FROM clinics WHERE id=?`, [clinic_id]);
    if (email) {
      const emailresponse = await sendEmail({
        to: email,
        subject: "Your OTP Code – ATIDI NRI CARE",
        htmlContent: `
  <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
    <p>Dear Patient,</p>
    <p>
      <strong>${clinic.clinic_name}</strong> located at <strong>${clinic.clinic_location}</strong> 
      has requested your consent to access your medical information stored across all hospitals 
      under <strong>ATIDI NRI CARE</strong>.
    </p>

    <p>To approve this request, please use the One-Time Password (OTP) below:</p>

    <h2 style="color: #007BFF; letter-spacing: 2px;">${otp}</h2>

    <p>
      By sharing this OTP, you authorize <strong>${clinic.clinic_name}</strong> to view and 
      access your medical data across the ATIDI NRI CARE network for treatment and care purposes.
    </p>

    <p style="color: #cc0000;">
        Do not share this OTP with anyone else. 
      <strong>ATIDI NRI CARE</strong> will never ask you for your OTP via phone, email, 
      or any other channel.
    </p>

    <p>
      If you did not request this access or believe this was sent in error, please ignore this message 
      or contact our support team immediately.
    </p>

    <p>
      <strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">
      ${process.env.BREVO_SUPPORT_EMAIL}</a>
    </p>

    <p>
      Stay Secure,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
      <small>This is an automated message — please do not reply.</small>
    </p>
  </div>
`,

      });
      if (!emailresponse.success) throw new Error("Email OTP sending failed");
    }
    await db.query(
      `INSERT INTO otp ( user_id,phone_number,email, otp,clinic_id,created_at) VALUES (?, ?,?, ?,?,?)`,
      [user_id, getuser.phone_number, email, otp, clinic_id, now]
    );


    return res
      .status(200)
      .json({ success: true, message: "Otp sent sent successfully" });
  } catch (error) {
    console.error("  Error Sending Otp", error);
    // return res

    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "patients";
    next(error);
  }
};
const verifydataaccessotp = async (req, res, next) => {
  const { otp, user_id } = req.body;
  const clinic_id = req.user.branch_id;

  if (!otp || !user_id) {
    return res
      .status(400)
      .json({ success: false, message: "Missing required fields" });
  }
  try {
    const [[getuser]] = await db.query(
      `SELECT id,phone_number,phone_country_code,email FROM users WHERE id=?`,
      [user_id]
    );
    if (!getuser.phone_number && !getuser.email) {
      return res
        .status(200)
        .json({ success: false, message: "No phonenumber and email for this user" });
    }
    const phone_number = getuser.phone_number;
    const email = getuser.email;
    let query = `SELECT * FROM otp WHERE (otp = ? OR otp = ?) AND clinic_id = ? AND status = 0 AND user_id = ?`;
    let params = [otp, parseInt(otp, 10) || 0, clinic_id, user_id];
    if (phone_number && email) {
      query += ` AND (phone_number = ? OR email = ?)`;
      params.push(phone_number, email);
    } else if (phone_number) {
      query += ` AND phone_number = ?`;
      params.push(phone_number);
    } else if (email) {
      query += ` AND email = ?`;
      params.push(email);
    }
    query += ` ORDER BY id DESC LIMIT 1`;
    const [otpResult] = await db.query(query, params);

    if (otpResult.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "Invalid or already used OTP" });
    }

    const otpEntry = otpResult[0];

    const otpCreatedAt = new Date(otpEntry.created_at);
    const now = new Date();
    const diffMinutes = Math.floor((now - otpCreatedAt) / 60000);

    if (diffMinutes > 10) {
      return res
        .status(400)
        .json({ message: "OTP has expired. Please request a new one." });
    }
    await db.query(
      `UPDATE otp SET status = 1 WHERE id = ?`,
      [otpEntry.id]
    );

    await db.query(
      `DELETE FROM patient_data_access WHERE user_id = ? AND branch_id=?`,
      [user_id, clinic_id]
    );
    // Get today's date in IST
    const today = new Date();
    const options = { timeZone: 'Asia/Kolkata' };
    const istToday = new Date(today.toLocaleString('en-US', options));

    const future = new Date(istToday);
    future.setDate(future.getDate() + 60);

    const sixtiethDayIST = future.toISOString().split("T")[0];

    await db.query(
      `INSERT INTO patient_data_access(user_id,branch_id,date) VALUES(?,?,?)`,
      [user_id, clinic_id, sixtiethDayIST]
    );
    return res
      .status(200)
      .json({ success: true, message: "OTP successfully Verified" });
  } catch (error) {
    console.error("Error verifying otp:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "patients";
    next(error);
  }
};
function formatDob(dobStr) {
  if (!dobStr || typeof dobStr !== "string") return null;

  const parts = dobStr.split("-");
  if (parts.length < 2) return null; // must at least have yyyy-mm

  const year = parseInt(parts[0], 10);
  const month = parts.length >= 2 ? parseInt(parts[1], 10) - 1 : 0; // JS months are 0-based
  const day = parts.length === 3 ? parseInt(parts[2], 10) : 1; // default = 1 if not given

  // Validate numbers
  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;

  const dob = new Date(year, month, day);
  if (isNaN(dob.getTime())) return null; // invalid date

  const today = new Date();
  let age = today.getFullYear() - dob.getFullYear();

  // Adjust if birthday hasn’t occurred yet this year
  if (
    today.getMonth() < dob.getMonth() ||
    (today.getMonth() === dob.getMonth() && today.getDate() < dob.getDate())
  ) {
    age--;
  }

  return age >= 0 ? age : null;
}


const adminLogin = async (req, res, next) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res
      .status(400)
      .json({ success: false, message: "Email and password are required" });
  }


  try {

    //      Fetch user by email with role in ('clinic_admin', 'branch_admin')
    const [userRows] = await db.query(
      `SELECT id,password,role_id FROM users WHERE email = ? AND role_id IN (2,3)`,
      [email]
    );

    if (userRows.length === 0) {
      return res
        .status(404)
        .json({ message: "No admin user found with this email" });
    }

    const user = userRows[0];
    const role = user.role;

    //     Check password
    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res
        .status(401)
        .json({ success: false, message: "Invalid password" });
    }

    //   If branch_admin → find their clinic_id and return token
    if (role === "3") {
      const [branchClinicRows] = await db.query(
        `SELECT id FROM clinics WHERE user_id = ?`,
        [user.id]
      );

      if (branchClinicRows.length === 0) {
        connection.release();
        return res
          .status(404)
          .json({ message: "No clinic associated with this branch admin" });
      }

      const branchClinicId = branchClinicRows[0].id;

      const auth_token = await generateAndStoreAuthToken(
        connection,
        user.id,
        3,
        branchClinicId
      );

      return res.status(200).json({
        success: true,
        message: "Branch admin logged in successfully",
        auth_token,
      });
    }

    //    If clinic_admin → fetch main clinic
    const [mainClinicRows] = await db.query(
      `SELECT * FROM clinics WHERE user_id = ?`,
      [user.id]
    );

    if (mainClinicRows.length === 0) {

      return res
        .status(404)
        .json({ message: "No main clinic associated with this clinic admin" });
    }

    const mainClinic = mainClinicRows[0];

    //   Fetch branches
    const [branchRows] = await connection.query(
      `SELECT * FROM clinics WHERE clinic_id = ? AND id != ?`,
      [mainClinic.clinic_id, mainClinic.id]
    );

    //   If no branches → directly generate auth token for main clinic
    if (branchRows.length === 0) {
      const auth_token = await generateAndStoreAuthToken(
        connection,
        user.id,
        2,
        mainClinic.id
      );

      connection.release();

      return res.status(200).json({
        success: true,
        message: "Clinic admin logged in successfully (no branches)",
        auth_token,
      });
    }

    //   If has branches → generate token for main clinic (default) and return clinics list
    const auth_token = await generateAndStoreAuthToken(
      connection,
      user.id,
      2,
      mainClinic.id
    );

    connection.release();

    return res.status(200).json({
      success: true,
      message: "Select clinic or branch to continue",
      auth_token,
      main_clinic: { ...mainClinic },
      branches: branchRows,
    });
  } catch (error) {
    if (connection) connection.release();
    console.error("  Error in adminLogin:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const branchSelect = async (req, res, next) => {
  const { selected_branch_id, selected_user_id } = req.body;
  const userId = req.user.id; // from middleware
  const self_user_id = req.user.id;
  if (!selected_branch_id && !selected_user_id) {
    return res
      .status(400)
      .json({
        success: false,
        message: "Selected branch ID or selected_user_id is required.",
      });
  }

  try {
    if (selected_branch_id) {
      console.log(req.user)
      //    Find main clinic for this user
      const [mainClinicRows] = await db.query(
        `SELECT id, clinic_id
       FROM clinics
       WHERE clinic_id = (
           SELECT clinic_id FROM clinics WHERE id = ?
       )
       AND branch_id = (
           SELECT clinic_id FROM clinics WHERE id = ?
       )
       `,
        [selected_branch_id, selected_branch_id, userId]
      );

      if (mainClinicRows.length === 0) {
        return res
          .status(404)
          .json({ success: false, message: "No main clinic found for user." });
      }

      const mainClinicId = mainClinicRows[0].id;
      const [[selClinic]] = await db.query(
        `SELECT currency FROM clinics WHERE id = ?`,
        [selected_branch_id]
      );
      const branchCurrency = selClinic?.currency || 'INR';

      //   Check if selected clinic is main clinic
      if (
        selected_branch_id === mainClinicId &&
        req.user.branch_id === selected_branch_id
      ) {
        return res.status(200).json({
          success: true,
          branch_id: selected_branch_id,
          currency: branchCurrency,
          message: "Main clinic selected successfully.",
          auth_token: req.header('Authorization')?.split(' ')[1] || req.body?.token,
        });
      } else if (selected_branch_id === mainClinicId &&
        req.user.branch_id != selected_branch_id) {
        const newToken = await generateAndStoreAuthToken(

          userId,
          2,
          selected_branch_id
        );
        return res.status(200).json({
          success: true,
          branch_id: selected_branch_id,
          currency: branchCurrency,
          message: "Main clinic selected successfully.",
          auth_token: newToken,
        });
      }

      //     Else check if selected clinic is a branch of main clinic
      const [branchRows] = await db.query(
        `SELECT branch_id,user_id FROM clinics WHERE clinic_id = ? AND id = ?`,
        [mainClinicRows[0].clinic_id, selected_branch_id]
      );

      if (branchRows.length === 0) {
        return res.status(403).json({
          success: false,
          message: "Selected clinic is not a valid branch of this user.",
        });
      }

      //   Valid branch → generate token
      const newToken = await generateAndStoreAuthToken(

        userId,
        2,
        selected_branch_id
      );

      return res.status(200).json({
        success: true,
        message: "Branch selected successfully.",
        selected_branch: selected_branch_id,
        currency: branchCurrency,
        auth_token: newToken,
      });
    }
    if (selected_user_id) {
      // Check selected user relation
      const [selectedUsers] = await db.query(
        `SELECT relation,email,phone_number FROM users WHERE id = ?`,
        [selected_user_id]
      );

      if (selectedUsers.length === 0) {
        return res
          .status(200)
          .json({ success: true, message: "Selected user not found." });
      }

      const relation = selectedUsers[0].relation;

      if (relation === "self") {
        return res.status(200).json({
          success: true,
          message: "Main clinic selected successfully.",

          role: "patient",
          role_id: 7,
        });
      } else {
        const auth_token = await generateAndStoreAuthToken(

          selected_user_id,
          7
        );

        return res.status(200).json({
          success: true,
          message: "Branch selected successfully.",

          auth_token,
          role: "patient",
          role_id: 7,
        });
      }
    }
  } catch (error) {
    console.error("  Error in branchSelect:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    error.module = "login";
    next(error);
  }
};
const updatePrefix = async (req, res, next) => {
  try {
    const { type, prefix, suffix } = req.body;
    const branch_id = req.user.branch_id;
    const user_id = req.user.id;
    if (!type) {
      return res
        .status(400)
        .json({ success: false, message: "type is required" });
    }

    // Build dynamic SET clause
    const fields = [];
    const values = [];

    if (prefix !== undefined) {
      const upperPrefix = prefix.toUpperCase();
      fields.push("prefix = ?");
      values.push(upperPrefix);
    }

    if (suffix !== undefined) {
      fields.push("suffix = ?");
      values.push(suffix);
    }

    // Always update updated_by and updated_at
    fields.push("updated_by = ?");
    values.push(user_id);

    // Final WHERE clause
    const whereClause = "WHERE type = ? AND branch_id = ?";
    values.push(type, branch_id);

    if (fields.length === 1) {
      // only updated_by, no real update fields
      return res.status(400).json({
        success: false,
        message: "At least one of prefix or suffix must be provided",
      });
    }

    const sql = `
      UPDATE prefix 
      SET ${fields.join(", ")}, updated_at = CURRENT_TIMESTAMP
      ${whereClause}
    `;

    const [result] = await db.query(sql, values);

    if (result.affectedRows === 0) {
      return res.status(404).json({
        success: false,
        message: "No matching record found to update",
      });
    }

    return res
      .status(200)
      .json({ success: true, message: "Prefix updated successfully" });
  } catch (error) {
    console.error("Error updating prefix:", error);
    // return res.status(500).json({
    //   success: false,
    //   message: "An error occurred while updating prefix",
    //   error: error.message,
    // });
    error.module = "administration";
    next(error);
  }
};
const getPrefixByBranch = async (req, res, next) => {
  try {
    const { branch_id } = req.user;
    const [rows] = await db.query(
      `SELECT prefix.id, prefix.type, prefix.prefix, prefix.suffix, prefix.updated_by, 
      prefix.created_at, prefix.updated_at,users.full_name
       FROM prefix
       LEFT JOIN users  ON users.id =  prefix.updated_by 
       WHERE prefix.branch_id = ?`,
      [branch_id]
    );

    if (rows.length === 0) {
      return res.status(201).json({
        success: true,
        message: "No prefix records found for this branch",
      });
    }
    const rowss = rows.map((item) => ({
      id: item.id,
      type: item.type,
      prefix: item.prefix,
      suffix: item.suffix,
      updated_by: item.updated_by,
      created_at: formatLocalDate(item.created_at),
      updated_at: formatLocalDate(item.updated_at),
      full_name: item.full_name,
    }));

    return res.status(200).json({
      success: true,
      data: rowss,
    });
  } catch (error) {
    console.error("Error fetching prefix records:", error);
    // return res.status(500).json({
    //   success: false,
    //   message: "An error occurred while fetching prefix records",
    //   error: error.message,
    // });
    error.module = "administration";
    next(error);
  }
};

const searchappointmentanduser = async (req, res, next) => {
  const { search_name } = req.body;

  try {
    const currentUser = req.user;
    const branchId = currentUser.branch_id;

    if (!search_name) {
      return res
        .status(400)
        .json({ success: false, message: "search_name is required" });
    }

    // 1. Get appointments that match appointment_id and belong to this branch
    const [appointmentResults] = await db.query(
      `SELECT a.*, u.full_name, u.phone_number, 'appointment' AS search_type
       FROM appointments a
       JOIN users u ON u.id = a.user_id
       WHERE a.branch_id = ? AND a.appointment_id LIKE ?`,
      [branchId, `%${search_name}%`]
    );

    // 2. Get users whose full_name matches and who have at least one appointment in this branch
    const [userResults] = await db.query(
      `SELECT u.*, 'patient' AS search_type
       FROM users u
       WHERE u.full_name LIKE ?
       AND EXISTS (
         SELECT 1 FROM appointments a WHERE a.user_id = u.id AND a.branch_id = ?
       )`,
      [`%${search_name}%`, branchId]
    );

    // 3. Remove sensitive fields from userResults
    const safeUserResults = userResults.map((user) => {
      const { password, auth_token, ...safeUser } = user;
      return safeUser;
    });

    // 4. Combine and respond
    return res.json({
      success: true,
      data: [...appointmentResults, ...safeUserResults],
    });
  } catch (error) {
    console.error("Error in searchappointmentanduser:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Server error", error: error.message });
    next(error);
  }
};


const addAdmin = async (req, res, next) => {
  const currentUser = req.user;

  if (![1, 2, 8, 6].includes(currentUser.role_id)) {
    return res
      .status(400)
      .json({
        success: false,
        message: "Only super_admin & clinic_admin can access",
      });
  }

  const {
    id,
    full_name,
    email,
    phone_number,
    phone_country_code = "+91",
    password,
    address,
    type,
    dob,
    gender,
  } = req.body;

  const isUpdate = Boolean(id);
  let branch_id;
  if (currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) {
    branch_id = req.body.branch_id ? req.body.branch_id : null;
  }
  else {
    branch_id = currentUser.branch_id;
  }
  const connection = await db.getConnection();

  try {
    await connection.beginTransaction();

    if (!isUpdate) {
      if (!full_name || !email || !phone_number || !password) {
        if (connection) await connection.rollback();
        return res
          .status(400)
          .json({ success: false, message: "Missing required fields" });
      }


      const [existing] = await connection.query(
        `SELECT id FROM users WHERE email = ? OR phone_number = ?`,
        [email, phone_number]
      );

      if (existing.length > 0) {
        if (connection) await connection.rollback();
        return res.status(400).json({
          success: false,
          message: "Email or phone number already exists",
        });
      }
      let clinic_id;
      if (!branch_id) {
        if (connection) await connection.rollback();
        return res.status(400).json({ success: false, message: "missing branch_id" });
      }
      const [[getclinic]] = await connection.query(`SELECT clinic_id  FROM clinics WHERE id=?`, [branch_id]);
      const [[mainclinic]] = await connection.query(`SELECT id FROM clinics WHERE clinic_id=? AND branch_id=?`, [getclinic.clinic_id, getclinic.clinic_id]);
      clinic_id = mainclinic.id;
      const hashedPassword = await bcrypt.hash(password, 10);

      const userData = {
        full_name,
        email,
        phone_number,
        phone_country_code,
        address: address || null,
        password: hashedPassword,
        role_id: 2,
        dob: dob,
        gender: gender,
        status: 0,
      };

      Object.keys(userData).forEach((key) => {
        if (userData[key] === undefined) delete userData[key];
      });

      const [userResult] = await connection.query(
        `INSERT INTO users SET ?`,
        userData
      );
      const newUserId = userResult.insertId;

      await connection.query(
        `INSERT INTO clinic_admins (clinic_id, branch_id, user_id) VALUES (?, ?, ?)`,
        [clinic_id, clinic_id, newUserId]
      );
      const [[clinic]] = await connection.query(
        `SELECT clinic_name,branch_name FROM clinics WHERE id=?`,
        [branch_id]
      );
      const response = await sendEmail({
        to: email, // recipient email
        subject: "New Clinic User , – Login Details",
        htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${full_name}</strong>,</p>

      <p>Your user account has been successfully created for <strong>${clinic.clinic_name}</strong> under <strong>${process.env.BREVO_ATIDI_NAME}</strong>. You can now log in and start using our platform.</p>

      <h3>User Details:</h3>
      <ul>
        <li><strong>Name:</strong> ${full_name}</li>
        <li><strong>Role:</strong> Admin</li>
        <li><strong>Clinic:</strong> ${clinic.clinic_name}</li>
        <li><strong>Contact Number:</strong> ${phone_number}</li>
      </ul>

      <h3>Login Credentials:</h3>
      <ul>
            <li><strong>Portal URL:</strong> <a href="${process.env.BREVO_ATIDI_LINK}" target="_blank">${process.env.BREVO_ATIDI_LINK_TEXT}</a></li>
        <li><strong>Username:</strong> ${email}</li>
        <li><strong>Temporary Password:</strong> ${password}</li>
      </ul>

      <p>🔹 For security purposes, please change your password immediately after your first login.<br>
      🔹 Your account gives you access to features and permissions assigned by your clinic administrator.</p>

      <p><strong>If you face any issues logging in, our support team is here to help:</strong><br>
       <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


      <p>Welcome to the team,<br>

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
      await connection.commit();

      const [[createdUser]] = await connection.query(
        `SELECT id, full_name, email, phone_number, phone_country_code, profile, role_id, status, created_at FROM users WHERE id = ?`,
        [newUserId]
      );

      return res.status(201).json({
        success: true,
        message: "Admin registered successfully",
        user: createdUser,
      });
    } else {
      const [[existingUser]] = await connection.query(
        `SELECT * FROM users WHERE id = ?`,
        [id]
      );
      if (!existingUser) {
        return res
          .status(404)
          .json({ success: false, message: "User not found" });
      }

      // Only check conflict if phone/email is being changed
      if (
        (email && email !== existingUser.email) ||
        (phone_number && phone_number !== existingUser.phone_number)
      ) {
        const [conflict] = await connection.query(
          `SELECT id FROM users WHERE (email = ? OR phone_number = ?) AND id != ?`,
          [email || "", phone_number || "", id]
        );
        if (conflict.length > 0) {
          return res.status(400).json({
            success: false,
            message: "Email or phone number already exists",
          });
        }
      }

      const updateData = {
        full_name,
        email,
        phone_number,
        phone_country_code,
        address,
      };

      if (password) {
        updateData.password = await bcrypt.hash(password, 10);
      }
      if (gender) {
        updateData.gender = gender;
      }

      // Clean up undefined fields
      Object.keys(updateData).forEach((key) => {
        if (updateData[key] === undefined) delete updateData[key];
      });

      if (Object.keys(updateData).length > 0) {
        await connection.query(`UPDATE users SET ? WHERE id = ?`, [
          updateData,
          id,
        ]);
      }

      await connection.commit();

      const [[updatedUser]] = await connection.query(
        `SELECT id, full_name, email, phone_number, phone_country_code, profile, role_id, status, created_at FROM users WHERE id = ?`,
        [id]
      );

      return res.status(200).json({
        success: true,
        message: "Admin updated successfully",
        user: updatedUser,
      });
    }
  } catch (error) {
    if (connection) await connection.rollback();
    console.error("Admin create/update error:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    error.module = "administration";
    next(error);
  } finally {
    if (connection) connection.release();
  }
};

const getAllAdmins = async (req, res, next) => {
  const currentUser = req.user;

  // Ensure user is authorized
  if (!currentUser || ![1, 2].includes(currentUser.role_id)) {
    return res.status(403).json({ success: false, message: "Access denied." });
  }

  const clinic_id = currentUser.branch_id || req.body.branch_id;

  if (!clinic_id) {
    return res
      .status(200)
      .json({ success: true, message: "Clinic ID not found" });
  }

  try {
    const [allAdmins] = await db.query(
      `SELECT 
        c.clinic_name,
        c.id AS clinic_id,
        c.status,
        u.role_id,
        u.full_name,
       u.phone_number,
        u.email,
        u.gender,
         u.status AS user_status
      FROM clinic_admins ca 
      LEFT JOIN users u ON ca.user_id = u.id 
      LEFT JOIN clinics c ON ca.branch_id = c.id 
      WHERE ca.clinic_id = ?`,
      [clinic_id]
    );

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: allAdmins,
    });
  } catch (error) {
    console.error("Get admins error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const showdoctorsforapointments = async (req, res, next) => {
  const branch_id = req.user.branch_id;
  const { status } = req.body;
  try {
    await db.query(`UPDATE clinics SET doctors_apt_show=? WHERE id=?`, [
      status,
      branch_id,
    ]);
    return res.status(200).json({
      success: true,
      message: "status updated successfully",
    });
  } catch (error) {
    console.error("Update status error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};
const getshowdoctorsforapointmentsstatus = async (req, res, next) => {
  const branch_id = req.user.branch_id;
  try {
    const [getstatus] = await db.query(
      `SELECT id,clinic_id,branch_id,doctors_apt_show AS show_doctors_for_appointment FROM clinics  WHERE id=?`,
      [branch_id]
    );
    return res.status(200).json({
      success: true,
      message: "status Fetched successfully",
      data: getstatus,
    });
  } catch (error) {
    console.error("Update status error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "appointments";
    next(error);
  }
};

//analytics 

//treatment reports
const gettreatmentreports = async (req, res, next) => {
  const { search, id } = req.body;
  const branch_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  if (!branch_id) {
    return res.status(400).json({ success: true, message: "Branch_id is required" });
  }
  try {
    let query = `SELECT ut.id,ut.user_id,ut.doctor_id,ut.tooth_id,ut.treatment_id,ut.treatment_name,ut.amount,ut.status,
      ut.treatment_type,a.appointment_id,ut.appointment_id AS apt_id,u.full_name AS doctor_name,d.designation,ut.created_at,
      p.full_name AS patient_name
      FROM user_treatments ut
      LEFT JOIN appointments a ON ut.appointment_id = a.id
      LEFT JOIN doctors d ON ut.doctor_id = d.id
      LEFT JOIN users u ON d.user_id=u.id
      LEFT JOIN users p ON ut.user_id = p.id 
      WHERE ut.branch_id = ? AND ut.delete_status=0 AND ut.status='completed'`;
    let params = [branch_id];
    if (id) {
      query += ` AND ut.id=?`
      params.push(id);
    }
    if (search && search.trim()) {
      query +=
        `  AND (a.appointment_id LIKE ? OR p.full_name LIKE ? OR ut.treatment_name LIKE ? OR u.full_name LIKE ?) `;
      const searchTerm = `%${search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }
    query += ` ORDER BY ut.created_at DESC`
    const [gettreatments] = await db.query(query, params);
    const formatted = gettreatments.map(item => {
      return {
        ...item,
        created_at: formatLocalDate(item.created_at)

      }
    })
    return res.status(200).json({
      success: true,
      message: "status Fetched successfully",
      data: formatted,
    });
  } catch (error) {
    console.error("Update status error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "analytics";
    next(error);
  }
};
const getAlldoctors = async (req, res, next) => {

  try {
    const currentUser = req.user;
    const { name, email, phone_number, clinic_name, appointment_id } =
      req.body || {};
    let branch_id = req.body?.branch_id ?? req.user?.branch_id ?? null;

    if (!branch_id && appointment_id) {
      const [[apt]] = await db.query(
        `SELECT branch_id FROM appointments WHERE id = ? OR appointment_id = ?`,
        [appointment_id, appointment_id]
      );
      if (apt && apt.branch_id) {
        branch_id = apt.branch_id;
      }
    }

    if (!branch_id) {
      if ([1, 6, 8].includes(currentUser.role_id)) {
        const [doctors] = await db.query(
          `SELECT 
            d.id AS doctor_id,
            d.designation,
            d.branch_id,
            u.id AS user_id,
            u.full_name,
            u.email,
            u.phone_number,
            u.status
          FROM doctors d
          JOIN users u ON d.user_id = u.id
          WHERE u.delete_status = 0 
          ORDER BY u.full_name ASC`
        );
        return res.status(200).json({
          success: true,
          message: "data fetched successfully",
          doctors_visible_status: 1,
          doctors,
        });
      }
      return res
        .status(200)
        .json({ success: true, message: "No branches found", doctors_visible_status: 0, doctors: [] });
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
      FROM doctors d
       JOIN users u ON d.user_id = u.id
      ${includeClinicName ? "LEFT JOIN clinics c ON d.branch_id = c.id" : ""}
      WHERE d.branch_id IN (?)  AND u.delete_status = 0 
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
    let doctorsVisibleVal = 0;
    if (branch_id) {
      const [[doctors_visible_status]] = await db.query(`SELECT id,doctors_apt_show FROM clinics WHERE id=?`, [branch_id]);
      if (doctors_visible_status && doctors_visible_status.doctors_apt_show !== undefined) {
        doctorsVisibleVal = doctors_visible_status.doctors_apt_show;
      }
    }
    return res.status(200).json({
      success: true,
      message: "data fetched successfully",
      doctors_visible_status: doctorsVisibleVal,
      doctors: result,
    });
  } catch (error) {
    console.error("Error in getDoctors:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "analytics";
    next(error);
  }
};
const getCatalogHistory = async (req, res, next) => {
  const { id, type } = req.body;
  const clinic_id = req.body?.clinic_id ?? req.user?.branch_id ?? null;
  if (!id || !type) {
    return res.status(400).json({
      success: false,
      message: "id and type are required",
    });
  }
  try {
    let data = [];
    if (clinic_id) {
      [data] = await db.query(`SELECT c.*,u.full_name,u.role_id FROM catalog_update_history c
          LEFT JOIN users u ON c.user_id = u.id
           WHERE catalog_id=? AND catalog_type='clinic' AND type=?
           ORDER BY created_at DESC`, [id, type]);
    } else {
      [data] = await db.query(`SELECT c.*,u.full_name,u.role_id FROM catalog_update_history c
          LEFT JOIN users u ON c.user_id = u.id
           WHERE catalog_id=? AND catalog_type='super_admin' AND type=?
           ORDER BY created_at DESC`, [id, type]);
    }
    const formatted = data.map(item => {
      return {
        ...item,
        created_at: formatLocalDate(item.created_at)
      }
    })
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: formatted,
    });
  } catch (error) {
    console.error("Error in retrieving history:", error);
    // return res.status(500).json({ message: "Internal server error" });
    error.module = "catalog";
    next(error);
  }
};

//Administration
const requestAddBankAccount = async (req, res, next) => {
  try {
    const { clinic_name, account_name, account_number, ifsc, email, phone, commission_percent } = req.body;
    if (![2, 3, 5].includes(req.user.role_id)) {
      return res.status(401).json({ success: false, message: "unauthorized" })
    }
    const clinic_id = req.user.branch_id;
    if (!clinic_id || !clinic_name || !account_name ||
      !account_number || !ifsc || !email || !phone || !commission_percent) {
      return res.status(400).json({ success: false, message: "Required feilds missing" });
    }
    let verification_status = 'pending';
    const [acc] = await db.query(`SELECT id FROM clinic_accounts WHERE clinic_id=? AND status=3`, [clinic_id]);
    if (acc.length > 1) {
      return res.status(400).json({ success: false, message: "Pending Requests available ,cannot request new one" });
    }
    await db.query(
      `INSERT INTO clinic_accounts 
        (clinic_id, name,email,phone, bank_account_name, bank_account_number, bank_ifsc, commission_percent,verification_status,status) 
       VALUES (?,?,?,?,?,?,?,?,?,3) 
      `,
      [
        clinic_id, clinic_name, email, phone, account_name, account_number, ifsc, commission_percent, verification_status,
      ]
    );

    res.json({
      success: true,
      message: "requested successfully",
    });

  } catch (error) {
    console.error("  Error onboarding clinic:", error.response?.data || error.message);
    // res.status(500).json({ success: false, error: err.response?.data || err.message });
    error.module = "administration";
    next(error);
  }
};
const getCountries = async (req, res) => {
  try {
    const countries = Country.getAllCountries();
    const countryNames = countries.map(c => c.name);
    res.status(200).json({
      status: true,
      data: countryNames
    });
  } catch (err) {
    res.status(500).json({ status: false, message: err.message });
  }
};
const getStates = (req, res) => {
  try {
    const { country_name } = req.body;

    // find country by name (case-insensitive)
    const country = Country.getAllCountries().find(
      c => c.name.toLowerCase() === country_name.toLowerCase()
    );

    if (!country) {
      return res.status(404).json({
        status: false,
        message: 'Country not found'
      });
    }

    const states = State.getStatesOfCountry(country.isoCode);

    res.status(200).json({
      status: true,
      data: states.map(s => ({
        name: s.name,
        code: s.isoCode
      }))
    });
  } catch (err) {
    res.status(500).json({
      status: false,
      message: err.message
    });
  }
};
const getCities = async (req, res) => {
  try {
    const { country_name, state_name } = req.body;

    if (!country_name || !state_name) {
      return res.status(400).json({
        status: false,
        message: 'country_name and state_name are required'
      });
    }

    //    find country by name
    const country = Country.getAllCountries().find(
      c => c.name.toLowerCase() === country_name.toLowerCase()
    );

    if (!country) {
      return res.status(404).json({
        status: false,
        message: 'Country not found'
      });
    }

    //   find state by name within country
    const state = State.getStatesOfCountry(country.isoCode).find(
      s => s.name.toLowerCase() === state_name.toLowerCase()
    );

    if (!state) {
      return res.status(404).json({
        status: false,
        message: 'State not found'
      });
    }

    //     get cities
    const cities = City.getCitiesOfState(country.isoCode, state.isoCode);

    res.status(200).json({
      status: true,
      data: cities.map(c => c.name) // only city names
    });

  } catch (err) {
    res.status(500).json({
      status: false,
      message: err.message
    });
  }
};


module.exports = {
  addOrUpdateClinic,
  deleteClinicImages,
  getallClinicsData,
  getAllClinics,
  getClinicByUserId,
  getallpatientsandappointmentscount,
  getallPatients,
  senddataaccessOtp,
  verifydataaccessotp,
  adminLogin,
  branchSelect,
  updatePrefix,
  getPrefixByBranch,
  searchappointmentanduser,
  addAdmin,
  getAllAdmins,
  showdoctorsforapointments,
  getshowdoctorsforapointmentsstatus,
  gettreatmentreports,
  getAlldoctors,
  getCatalogHistory,
  requestAddBankAccount,
  getCountries,
  getStates,
  getCities,
};
