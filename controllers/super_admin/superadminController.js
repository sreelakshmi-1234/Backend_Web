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
const { sendNotification } = require("../../utils/sendNotification");
const { addPermissions } = require("../../utils/roleModules");
const moment = require('moment-timezone');
const {
  getUsersByIds,
  getDoctor,
  getClinics,
} = require("../../services/getData");
const { formatLocalDate } = require("../../utils/timeChange");
const ExcelJS = require("exceljs");
const {
  singleImageUpload,
  multipleImagesUpload,
  deleteFileFromS3,
  moveFileOnS3,
  getFilesFromS3,
} = require("../../utils/s3Bucket");
const {
  sendEmail,
  sendTemplateEmail,
  sendSMS,
} = require("../../utils/brevoService");
const { notifyClinicUpdate } = require("../../utils/clinicEvents");
const PDFDocument = require("pdfkit");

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

// S3 Upload Middleware (folder = 'super_admin', field name = 'profile_photo', maxSize = 2MB)

const registerSuperAdmin = [
  ...singleImageUpload("atidi-files/super_admin/profile", "profile_photo", 10, {
    required: false,
  }),

  async (req, res, next) => {
    const {
      user_id,
      full_name,
      email,
      phone_number,
      phone_country_code = "+91",
      password,
      gender,
      age,
      alternate_phone_number,
      alternate_phone_number_country_code,
      occupation,
      origin_country,
      country,
      state,
      address,
    } = req.body;


    if (!user_id && (!full_name || !email || !phone_number || !password)) {
      if (req.fileData?.file_name)
        await deleteFileFromS3(req.fileData.file_name);
      return res
        .status(400)
        .json({ success: false, message: "Missing required fields." });
    }

    const uploadedKey = req.fileData?.file_path || null;
    const profilePath = req.fileData ? req.fileData.file_name : null;

    let connection;
    let userId = user_id || null;
    let newUrl = null;

    try {
      connection = await db.getConnection();
      if (!connection)
        throw new Error("Failed to get DB connection registersuperadmin");

      await connection.beginTransaction();

      if (user_id) {
        // UPDATE existing super admin
        const [existing] = await connection.query(
          `SELECT id, profile FROM users WHERE id = ?`,
          [user_id]
        );
        if (existing.length === 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(404)
            .json({ success: false, message: "Super Admin not found" });
        }


        if (email || phone_number) {
          const [dupCheck] = await connection.query(
            `SELECT id FROM users WHERE (email = ? OR (phone_number = ? AND phone_country_code=?)) AND id != ? AND role_id = 1 AND (relation != "others" OR relation IS NULL)  AND delete_status=0 `,
            [email || null, phone_number || null, phone_country_code, user_id]
          );
          if (dupCheck.length > 0) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            await connection.rollback();
            return res
              .status(400)
              .json({
                success: false,
                message: "Email or phone number already exists",
              });
          }
        }


        let updates = [];
        let values = [];

        if (full_name) {
          const formattedFullName = full_name
            .trim()
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase());
          updates.push("full_name=?");
          values.push(formattedFullName);
        }
        if (email) {
          updates.push("email=?");
          values.push(email);
        }
        if (phone_number) {
          updates.push("phone_number=?");
          values.push(phone_number);
        }
        if (phone_country_code) {
          updates.push("phone_country_code=?");
          values.push(phone_country_code);
        }
        if (password) {
          const hashedPassword = await bcrypt.hash(password, 10);
          updates.push("password=?");
          values.push(hashedPassword);
        }
        if (gender) {
          updates.push("gender=?");
          values.push(gender);
        }
        if (age) {
          updates.push("dob=?");
          values.push(age);
        }
        if (alternate_phone_number) {
          updates.push("alternate_phone_number=?");
          values.push(alternate_phone_number);
        }
        if (alternate_phone_number_country_code) {
          updates.push("alternate_phone_number_country_code=?");
          values.push(alternate_phone_number_country_code);
        }
        if (occupation) {
          updates.push("occupation=?");
          values.push(occupation);
        }
        if (origin_country) {
          updates.push("origin_country=?");
          values.push(origin_country);
        }
        if (country) {
          updates.push("country=?");
          values.push(country);
        }
        if (state) {
          updates.push("state=?");
          values.push(state);
        }
        if (address) {
          updates.push("address=?");
          values.push(address);
        }

        updates.push("updated_at=NOW()");


        if (updates.length > 0) {
          const sql = `UPDATE users SET ${updates.join(", ")} WHERE id=?`;
          values.push(user_id);
          await connection.query(sql, values);
        }


        if (profilePath) {
          const filePathh = existing[0].profile;
          const cleanedPath = filePathh.startsWith("/")
            ? filePathh.substring(1)
            : filePathh;

          if (filePathh) await deleteFileFromS3(cleanedPath);
          const newKey = `atidi-files/super_admin/${user_id}/profile/${path.basename(
            profilePath
          )}`;
          newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
            newUrl,
            user_id,
          ]);
        }

        await connection.commit();

        const [[updatedUser]] = await connection.query(
          `SELECT id, full_name, email, phone_number, phone_country_code, profile,gender, role_id, status, created_at, updated_at 
     FROM users WHERE id = ?`,
          [user_id]
        );

        return res.status(200).json({
          success: true,
          message: "Super Admin updated successfully",
          user: updatedUser,
        });
      } else {
        // INSERT new super admin
        const [existing] = await connection.query(
          `SELECT id FROM users WHERE (email = ? OR (phone_number = ? AND phone_country_code=?) ) AND role_id = 1 AND (relation != "others" OR relation IS NULL)  AND delete_status=0 `,
          [email, phone_number, phone_country_code]
        );

        if (existing.length > 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          await connection.rollback();
          return res
            .status(400)
            .json({
              success: false,
              message: "Email or phone number already exists",
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());
        const [userResult] = await connection.query(
          `INSERT INTO users 
           (full_name, email, phone_number, phone_country_code, password, gender, dob,
            alternate_phone_number, alternate_phone_number_country_code, occupation,
            origin_country, country, state, address, role_id, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
          [
            formattedFullName,
            email,
            phone_number,
            phone_country_code,
            hashedPassword,
            gender || null,
            age || null,
            alternate_phone_number || null,
            alternate_phone_number_country_code || null,
            occupation || null,
            origin_country || null,
            country || null,
            state || null,
            address || null,
          ]
        );
        userId = userResult.insertId;

        if (profilePath) {
          const newKey = `atidi-files/super_admin/${userId}/profile/${path.basename(
            profilePath
          )}`;
          newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
            newUrl,
            userId,
          ]);
        }

        await connection.commit();

        const [[createdUser]] = await connection.query(
          `SELECT id, full_name, email, phone_number, phone_country_code, profile, role_id, status, created_at 
           FROM users WHERE id = ?`,
          [userId]
        );

        return res.status(201).json({
          success: true,
          message: "Super Admin registered successfully",
          user: createdUser,
        });
      }
    } catch (error) {
      if (uploadedKey) await deleteFileFromS3(profilePath);
      if (newUrl) await deleteFileFromS3(newUrl);
      if (!user_id && userId)
        await connection.query("DELETE FROM users WHERE id = ?", [userId]);
      await connection.rollback();
      console.error("Registration error:", error);
      // return res
      //   .status(500)
      //   .json({ success: false, message: "Internal server error." });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  },
];

const getAllClinics1 = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const { search, status, date_range, page = 1, limit = 20 } = req.body;


    let clinicIds = [];
    if (currentUser.role_id === 1 || currentUser.role_id === 6) {
      const [rows] = await db.query(
        `SELECT clinic_id FROM clinics WHERE clinic_id=branch_id `
      );
      clinicIds = rows.map((row) => row.clinic_id);
    }

    if (!clinicIds.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }


    let whereClause = `c.clinic_id IN (?) AND c.delete_status=0 `;
    let whereParams = [clinicIds];

    if (search) {
      whereClause += ` AND (
        c.clinic_name LIKE ? OR
        c.email LIKE ? OR
        c.clinic_location LIKE ? OR
        c.clinic_city LIKE ? OR
        c.person_name LIKE ? OR
        c.mobile_number LIKE ?
      )`;
      const likeSearch = `%${search}%`;
      whereParams.push(
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch
      );
    }

    if (status !== undefined && status !== "") {
      whereClause += ` AND c.status = ?`;
      whereParams.push(Number(status));
    }

    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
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
            );
            // .toISOString()
            // .split("T")[0];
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }

      // whereClause += ` AND DATE(c.created_at) BETWEEN ? AND ?`;
      // whereParams.push(startDate, endDate);
      whereClause += ` AND DATE(c.created_at) BETWEEN  ? AND ?`;
      whereParams.push(startDate, endDate);
    }
    const offset = (page - 1) * limit;
    // Page Count
    const [[recordcount]] = await db.query(
      `
      SELECT 
        COUNT(c.id) AS records_count
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
      ORDER BY c.created_at DESC
    `,
      [...whereParams]
    );

    const [clinics] = await db.query(
      `
      SELECT 
        c.id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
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
        e.id AS eid,
        e.full_name AS efull_name,
        e.email AS eemail,
        e.phone_number AS ephone_number,
        e.gender AS egender,
        e.status AS estatus,
        img.clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN (
        SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
        FROM clinic_images
        GROUP BY clinic_id
      ) img ON img.clinic_id = c.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `,
      [...whereParams, Number(limit), Number(offset)]
    );
    let todayDate = new Date();
    todayDate = todayDate.toISOString().split("T")[0];
    let todaysApt = `
      SELECT 
      COUNT(a.appointment_id) AS count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON a.status IN (3,5,2,4) AND ar.appointment_id = a.id AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      WHERE IFNULL(ar.rescheduled_date =?, a.appointment_date =?)
    `;
    const [aptCount] = await db.query(todaysApt, [todayDate, todayDate]);
    const todays_appointments_count = aptCount[0].count;
    const [[activetotalClinics]] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 `
    );
    const [[totalpatients]] = await db.query(
      `SELECT COUNT(DISTINCT user_id) AS total FROM appointments WHERE delete_status = 0`
    );
    if (clinics.length === 0) {
      return res.status(200).json({
        success: false,
        message: "no clinics found",
        overall_stats: {
          total_active_clinics: activetotalClinics.total,
          // total_completed_appointments: overallCompletedAppointments || 0,
          total_distinct_patients: totalpatients.total || 0,
          todays_appointments_count: todays_appointments_count || 0,
        },
      });
    }
    const clinicRecordIds = clinics.map((clinic) => clinic.id);
    let appointmentWhereClause = `a.delete_status=0  AND a.branch_id IN (?)`;
    let appointmentParams = [clinicRecordIds];
    // If `date_range` is applied
    // if (startDate && endDate) {
    //   appointmentWhereClause += ` AND DATE(IFNULL(ar.rescheduled_date,a.appointment_date)) BETWEEN ? AND ?`;
    //   appointmentParams.push(startDate, endDate);
    // }

    const [appointmentStats] = await db.query(
      `
      SELECT 
        a.branch_id,
        COUNT(CASE WHEN a.status IN (1,4) THEN 1 END) AS total_completed_appointments,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
         ON ar.appointment_id = a.id 
         AND ar.status IN (0,1,5,3) 
         AND ar.delete_status = 0
      WHERE  ${appointmentWhereClause} 
      GROUP BY a.branch_id
    `,
      appointmentParams
    );

    const appointmentStatsMap = {};
    appointmentStats.forEach((stat) => {
      appointmentStatsMap[stat.branch_id] = {
        total_completed_appointments: stat.total_completed_appointments,
        total_distinct_patients: stat.total_distinct_patients,
      };
    });

    const mainClinics = clinics.filter((c) => c.branch_id === c.main_clinic_id);
    const branches = clinics.filter((c) => c.branch_id !== c.main_clinic_id);
    const branchesByClinic = {};
    for (const branch of branches) {
      const clinicId = branch.main_clinic_id;
      if (!branchesByClinic[clinicId]) branchesByClinic[clinicId] = [];

      branchesByClinic[clinicId].push({
        id: branch.id,
        is_main_clinic: false,
        clinic_id: branch.main_clinic_id,
        branch_id: branch.branch_id,
        person_name: branch.person_name,
        email: branch.email,
        mobile_number: branch.mobile_number,
        clinic_name: branch.clinic_name,
        branch_name: branch.branch_name,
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
        clinic_images: branch.clinic_images
          ? branch.clinic_images.split(",").map((img) => img.trim())
          : [],
        created_by: {
          id: branch.eid,
          full_name: branch.efull_name,
          email: branch.eemail,
          phone_number: branch.ephone_number,
          gender: branch.egender,
          status: branch.estatus,
        },
        appointment_stats: appointmentStatsMap[branch.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
      });
    }

    const formattedClinics = mainClinics.map((clinic) => {
      const attachedBranches = branchesByClinic[clinic.main_clinic_id] || [];

      return {
        id: clinic.id,
        clinic_id: clinic.main_clinic_id,
        branch_id: clinic.branch_id,
        is_main_clinic: true,
        branch_count: attachedBranches.length,
        person_name: clinic.person_name,
        email: clinic.email,
        mobile_number: clinic.mobile_number,
        clinic_name: clinic.clinic_name,
        branch_name: clinic.branch_name,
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
        appointment_stats: appointmentStatsMap[clinic.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
        created_by: {
          id: clinic.eid,
          full_name: clinic.efull_name,
          email: clinic.eemail,
          phone_number: clinic.ephone_number,
          gender: clinic.egender,
          status: clinic.estatus,
        },
        branches: attachedBranches,
      };
    });

    const mainClinicIds = new Set(mainClinics.map((mc) => mc.main_clinic_id));
    const unmatchedBranches = clinics.filter(
      (c) =>
        c.branch_id !== c.main_clinic_id && !mainClinicIds.has(c.main_clinic_id)
    );

    for (const branch of unmatchedBranches) {
      formattedClinics.push({
        id: branch.id,
        clinic_id: branch.main_clinic_id,
        branch_id: branch.branch_id,
        is_main_clinic: false,
        branch_count: 0,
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
        clinic_images: branch.clinic_images
          ? branch.clinic_images.split(",").map((img) => img.trim())
          : [],
        appointment_stats: appointmentStatsMap[branch.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
        created_by: {
          id: branch.eid,
          full_name: branch.efull_name,
          email: branch.eemail,
          phone_number: branch.ephone_number,
          gender: branch.egender,
          status: branch.estatus,
        },
        branches: [],
      });
    }

    let overallCompletedAppointments = 0;
    let overallDistinctPatients = 0;

    formattedClinics.forEach((clinic) => {
      overallCompletedAppointments +=
        clinic.appointment_stats.total_completed_appointments || 0;
      overallDistinctPatients +=
        clinic.appointment_stats.total_distinct_patients || 0;

      if (Array.isArray(clinic.branches)) {
        clinic.branches.forEach((branch) => {
          overallCompletedAppointments +=
            branch.appointment_stats.total_completed_appointments || 0;
          overallDistinctPatients +=
            branch.appointment_stats.total_distinct_patients || 0;
        });
      }
    });
    const totalActiveClinics = formattedClinics.filter(
      (clinic) => clinic.status === 0
    ).length;

    // const [[activetotalClinics]] = await db.query(
    //       `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 AND clinic_id IS NOT NULL AND branch_id IS NOT NULL ${startDate && endDate ? 'AND DATE(created_at) BETWEEN ? AND ?' : ''}`,
    //       startDate && endDate ? [startDate, endDate] : []
    //     );

    return res.status(200).json({
      success: true,
      clinics: formattedClinics,
      overall_stats: {
        total_active_clinics: activetotalClinics.total,
        total_completed_appointments: overallCompletedAppointments || 0,
        total_distinct_patients: totalpatients.total || 0,
        todays_appointments_count: todays_appointments_count || 0,
      },
    });
  } catch (error) {
    console.error("Error fetching clinics:", error);

    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getAllClinics = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const { search, status, date_range, offset = 1, limit = 10, country, state, city, language } = req.body;

    let clinicIds = [];
    if (
      (
        currentUser.role_id === 1 ||
        currentUser.role_id === 6 || currentUser.role_id === 8) && status != 3
    ) {
      const [rows] = await db.query(
        `SELECT clinic_id,branch_id FROM clinics WHERE delete_status=0 `
      );
      clinicIds = rows.map((row) => row.branch_id);
    }
    if (status == 3) {
      const [rowss] = await db.query(
        `SELECT branch_id FROM clinics WHERE status=3`
      );
      clinicIds = rowss.map((row) => row.branch_id);
    }
    if (!clinicIds.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }

    let whereClause = `c.branch_id IN (?) AND c.delete_status=0 `;
    let whereParams = [clinicIds];

    if (search) {
      whereClause += ` AND (
        c.clinic_name LIKE ? OR
        c.branch_name LIKE ? OR
        c.email LIKE ? OR
        c.clinic_location LIKE ? OR
        c.clinic_city LIKE ? OR
        c.clinic_state LIKE ? OR
        c.clinic_country LIKE ? OR
        c.person_name LIKE ? OR
        c.mobile_number LIKE ?
      )`;
      const likeSearch = `%${search}%`;
      whereParams.push(
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch
      );
    }

    if (country) {
      whereClause += ` AND LOWER(TRIM(c.clinic_country)) = LOWER(TRIM(?))`;
      whereParams.push(country);
    }

    if (state) {
      whereClause += ` AND LOWER(TRIM(c.clinic_state)) = LOWER(TRIM(?))`;
      whereParams.push(state);
    }

    if (city) {
      whereClause += ` AND LOWER(TRIM(c.clinic_city)) = LOWER(TRIM(?))`;
      whereParams.push(city);
    }

    if (status !== undefined && status !== "") {
      whereClause += ` AND c.status = ?`;
      whereParams.push(Number(status));
    }

    const langList = Array.isArray(language)
      ? language.filter(Boolean)
      : typeof language === "string" && language && language !== "all"
      ? language.split(",").map(l => l.trim()).filter(Boolean)
      : [];

    if (langList.length > 0) {
      const orClauses = langList.map(() => "(JSON_CONTAINS(c.languages, JSON_QUOTE(?)) OR LOWER(c.languages) LIKE LOWER(?))").join(" OR ");
      whereClause += ` AND (${orClauses})`;
      langList.forEach(l => whereParams.push(l, `%${l}%`));
    }

    let startDate, endDate;
    if (date_range) {
      const today = new Date();
      let istStart;
      let istEnd;
      // if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
      //   startDate = endDate = date_range;
      // } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
      //   const [start, end] = date_range.split(",");
      //   startDate = start;
      //   endDate = end;
      // } else {
      //   switch (date_range) {
      //     case "today": {
      //       const todayStr = new Date(
      //         Date.UTC(
      //           today.getUTCFullYear(),
      //           today.getUTCMonth(),
      //           today.getUTCDate()
      //         )
      //       );
      //       // .toISOString()
      //       // .split("T")[0];
      //       startDate = endDate = todayStr;
      //       break;
      //     }
      //     case "this_week": {
      //       const day = today.getUTCDay() || 7;
      //       startDate = new Date(
      //         Date.UTC(
      //           today.getUTCFullYear(),
      //           today.getUTCMonth(),
      //           today.getUTCDate() - day + 1
      //         )
      //       );
      //       endDate = new Date(
      //         Date.UTC(
      //           today.getUTCFullYear(),
      //           today.getUTCMonth(),
      //           startDate.getUTCDate() + 6
      //         )
      //       );
      //       break;
      //     }
      //     case "next_week": {
      //       const day = today.getUTCDay() || 7;
      //       startDate = new Date(
      //         Date.UTC(
      //           today.getUTCFullYear(),
      //           today.getUTCMonth(),
      //           today.getUTCDate() - day + 8
      //         )
      //       );
      //       endDate = new Date(
      //         Date.UTC(
      //           today.getUTCFullYear(),
      //           today.getUTCMonth(),
      //           startDate.getUTCDate() + 6
      //         )
      //       );
      //       break;
      //     }
      //     case "this_month":
      //       startDate = new Date(
      //         Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
      //       );
      //       endDate = new Date(
      //         Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
      //       );
      //       break;
      //     case "last_month":
      //       startDate = new Date(
      //         Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
      //       );
      //       endDate = new Date(
      //         Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
      //       );
      //       break;
      //     default:
      //       return res
      //         .status(400)
      //         .json({ message: "Invalid date_range value" });
      //   }
      //   startDate = startDate.toISOString().split("T")[0];
      //   endDate = endDate.toISOString().split("T")[0];
      // }
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        istStart = moment.tz(date_range, "YYYY-MM-DD", "Asia/Kolkata").startOf('day');
        istEnd = moment.tz(date_range, "YYYY-MM-DD", "Asia/Kolkata").endOf('day');
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");

        istStart = moment.tz(start, "YYYY-MM-DD", "Asia/Kolkata").startOf('day');
        istEnd = moment.tz(end, "YYYY-MM-DD", "Asia/Kolkata").endOf('day');
      } else {
        switch (date_range) {

          case "today":
            istStart = moment.tz("Asia/Kolkata").startOf("day");
            istEnd = moment.tz("Asia/Kolkata").endOf("day");
            break;

          case "this_week": {
            const nowIST = moment.tz("Asia/Kolkata");

            istStart = nowIST.clone().startOf("isoWeek");
            istEnd = nowIST.clone().endOf("isoWeek");

            break;
          }

          case "next_week":
            istStart = moment.tz("Asia/Kolkata")
              .add(1, "week")
              .startOf("week");

            istEnd = moment.tz("Asia/Kolkata")
              .add(1, "week")
              .endOf("week");
            break;

          case "this_month":
            istStart = moment.tz("Asia/Kolkata").startOf("month");
            istEnd = moment.tz("Asia/Kolkata").endOf("month");
            break;

          case "last_month":
            istStart = moment.tz("Asia/Kolkata")
              .subtract(1, "month")
              .startOf("month");

            istEnd = moment.tz("Asia/Kolkata")
              .subtract(1, "month")
              .endOf("month");
            break;

          default:
            return res.status(400).json({ message: "Invalid date_range value" });
        }
      }

      // Convert IST → UTC for DB
      const utcStart = istStart.clone().utc().format("YYYY-MM-DD HH:mm:ss");
      const utcEnd = istEnd.clone().utc().format("YYYY-MM-DD HH:mm:ss");

      whereClause += ` AND c.created_at BETWEEN ? AND ?`;
      whereParams.push(utcStart, utcEnd);

    }

    // whereClause += ` AND DATE(c.created_at) BETWEEN ? AND ?`;
    // whereParams.push(startDate, endDate);
    //   whereClause += ` AND DATE(c.created_at) BETWEEN  ? AND ?`;
    //   whereParams.push(startDate, endDate);
    // }
    const offsett = (offset - 1) * limit;

    const [[recordcount]] = await db.query(
      `
      SELECT 
        COUNT(c.id) AS records_count
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
      ORDER BY c.created_at DESC
    `,
      [...whereParams]
    );
    const [clinics] = await db.query(
      `
      SELECT 
        c.id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        c.languages,
        c.created_at,
        c.updated_at,
        u.id AS user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        u.phone_number AS user_phone,
        u.role_id AS user_role,
        u.profile AS profile_photo,
        e.id AS eid,
        e.full_name AS efull_name,
        e.email AS eemail,
        e.phone_number AS ephone_number,
        e.gender AS egender,
        e.status AS estatus,
        img.clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN (
        SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
        FROM clinic_images
        GROUP BY clinic_id
      ) img ON img.clinic_id = c.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
      ORDER BY c.created_at DESC
     
    `,
      [...whereParams, Number(limit), Number(offsett)]
    );
    let todayDate = new Date();
    todayDate = todayDate.toISOString().split("T")[0];
    let todaysApt = `
      SELECT 
      COUNT(a.appointment_id) AS count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON a.status IN (3,5,2,4) AND ar.appointment_id = a.id AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      WHERE IFNULL(ar.rescheduled_date =?, a.appointment_date =?)
    `;
    const [aptCount] = await db.query(todaysApt, [todayDate, todayDate]);
    const todays_appointments_count = aptCount[0].count;
    const [[activetotalClinics]] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 AND delete_status=0 `
    );
    const [[allTotalClinics]] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE delete_status=0 `
    );
    const [[totalpatients]] = await db.query(
      `SELECT COUNT(DISTINCT user_id) AS total FROM appointments WHERE delete_status = 0`
    );
    if (clinics.length === 0) {
      return res.status(200).json({
        success: true,
        message: "no clinics found",
        clinics: [],
        page_count: 0,
        total_records: 0,
        total_locations_count: 0,
        overall_stats: {
          total_active_clinics: activetotalClinics.total,
          total_clinics: allTotalClinics.total,
          // total_completed_appointments: overallCompletedAppointments || 0,
          total_distinct_patients: totalpatients.total || 0,
          todays_appointments_count: todays_appointments_count || 0,
        },
      });
    }
    const clinic_Ids = clinics
      .filter(c => c.main_clinic_id === c.branch_id)  // keep only matching rows
      .map(c => c.main_clinic_id);                    // extract clinic_id

    // const [branch] = await db.query(
    //   `
    //   SELECT 
    //     c.id,
    //     c.clinic_id AS main_clinic_id,
    //     c.branch_id,
    //     c.person_name,
    //     c.email,
    //     c.mobile_number,
    //     c.clinic_name,
    //     c.branch_name,
    //     c.clinic_location,
    //     c.clinic_city,
    //     c.clinic_state,
    //     c.clinic_zip_code,
    //     c.clinic_country,
    //     c.clinic_timezone,
    //     c.clinic_logo,
    //     c.status,
    //     c.created_at,
    //     c.updated_at,
    //     u.id AS user_id,
    //     u.full_name AS user_name,
    //     u.email AS user_email,
    //     u.phone_number AS user_phone,
    //     u.role_id AS user_role,
    //     u.profile AS profile_photo,
    //     e.id AS eid,
    //     e.full_name AS efull_name,
    //     e.email AS eemail,
    //     e.phone_number AS ephone_number,
    //     e.gender AS egender,
    //     e.status AS estatus,
    //     img.clinic_images
    //   FROM clinics c
    //   LEFT JOIN users u ON c.user_id = u.id
    //   LEFT JOIN (
    //     SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
    //     FROM clinic_images
    //     GROUP BY clinic_id
    //   ) img ON img.clinic_id = c.id
    //   LEFT JOIN users e ON e.id = c.created_by
    //   WHERE c.clinic_id !=  c.branch_id AND c.status IN (0,1)
    //   ORDER BY c.created_at DESC
    // `,
    //   []
    // );
    const allclinics = [...clinics];
    const clinicRecordIds = allclinics.map((clinic) => clinic.id);
    let appointmentWhereClause = `a.delete_status=0  AND a.branch_id IN (?)`;
    let appointmentParams = [clinicRecordIds];
    // If `date_range` is applied
    // if (startDate && endDate) {
    //   appointmentWhereClause += ` AND DATE(IFNULL(ar.rescheduled_date,a.appointment_date)) BETWEEN ? AND ?`;
    //   appointmentParams.push(startDate, endDate);
    // }
    const [appointmentStats] = await db.query(
      `
      SELECT 
        a.branch_id,
        COUNT(CASE WHEN a.status IN (1,4) THEN 1 END) AS total_completed_appointments,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
         ON ar.appointment_id = a.id 
         AND ar.status IN (0,1,5,3) 
         AND ar.delete_status = 0
      WHERE  ${appointmentWhereClause} 
      GROUP BY a.branch_id
    `,
      appointmentParams
    );

    const appointmentStatsMap = {};
    appointmentStats.forEach((stat) => {
      appointmentStatsMap[stat.branch_id] = {
        total_completed_appointments: stat.total_completed_appointments,
        total_distinct_patients: stat.total_distinct_patients,
      };
    });

    const mainClinics = allclinics.filter(
      (c) => c.branch_id === c.main_clinic_id
    );
    const branches = allclinics.filter((c) => c.branch_id !== c.main_clinic_id);
    const branchesByClinic = {};
    for (const branch of branches) {
      const clinicId = branch.main_clinic_id;
      if (!branchesByClinic[clinicId]) branchesByClinic[clinicId] = [];

      branchesByClinic[clinicId].push({
        id: branch.id,
        is_main_clinic: false,
        clinic_id: branch.main_clinic_id,
        branch_id: branch.branch_id,
        person_name: branch.person_name,
        email: branch.email,
        mobile_number: branch.mobile_number,
        clinic_name: branch.clinic_name,
        branch_name: branch.branch_name,
        clinic_location: branch.clinic_location,
        clinic_city: branch.clinic_city,
        clinic_state: branch.clinic_state,
        clinic_zip_code: branch.clinic_zip_code,
        clinic_country: branch.clinic_country,
        clinic_timezone: branch.clinic_timezone,
        clinic_logo: branch.clinic_logo,
        status: branch.status,
        languages: typeof branch.languages === "string" ? JSON.parse(branch.languages) : (branch.languages || []),
        created_at: formatLocalDate(branch.created_at),
        updated_at: branch.updated_at,
        user: {
          user_id: branch.user_id,
          full_name: branch.user_name,
          email: branch.user_email,
          phone_number: branch.user_phone,
          role: branch.user_role,
          profile_photo: branch.profile_photo,
        },
        clinic_images: branch.clinic_images
          ? branch.clinic_images.split(",").map((img) => img.trim())
          : [],
        created_by: {
          id: branch.eid,
          full_name: branch.efull_name,
          email: branch.eemail,
          phone_number: branch.ephone_number,
          gender: branch.egender,
          status: branch.estatus,
        },
        appointment_stats: appointmentStatsMap[branch.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
      });
    }

    const formattedClinics = mainClinics.map((clinic) => {
      const attachedBranches = branchesByClinic[clinic.main_clinic_id] || [];

      return {
        id: clinic.id,
        clinic_id: clinic.main_clinic_id,
        branch_id: clinic.branch_id,
        is_main_clinic: true,
        branch_count: attachedBranches.length,
        person_name: clinic.person_name,
        email: clinic.email,
        mobile_number: clinic.mobile_number,
        clinic_name: clinic.clinic_name,
        branch_name: clinic.branch_name,
        clinic_location: clinic.clinic_location,
        clinic_city: clinic.clinic_city,
        clinic_state: clinic.clinic_state,
        clinic_zip_code: clinic.clinic_zip_code,
        clinic_country: clinic.clinic_country,
        clinic_timezone: clinic.clinic_timezone,
        clinic_logo: clinic.clinic_logo,
        status: clinic.status,
        languages: typeof clinic.languages === "string" ? JSON.parse(clinic.languages) : (clinic.languages || []),
        created_at: formatLocalDate(clinic.created_at),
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
        appointment_stats: appointmentStatsMap[clinic.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
        created_by: {
          id: clinic.eid,
          full_name: clinic.efull_name,
          email: clinic.eemail,
          phone_number: clinic.ephone_number,
          gender: clinic.egender,
          status: clinic.estatus,
        },
        branches: attachedBranches,
      };
    });

    const mainClinicIds = new Set(mainClinics.map((mc) => mc.main_clinic_id));
    const unmatchedBranches = clinics.filter(
      (c) =>
        c.branch_id !== c.main_clinic_id && !mainClinicIds.has(c.main_clinic_id)
    );

    for (const branch of unmatchedBranches) {
      formattedClinics.push({
        id: branch.id,
        clinic_id: branch.main_clinic_id,
        branch_id: branch.branch_id,
        is_main_clinic: false,
        branch_count: 0,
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
        clinic_images: branch.clinic_images
          ? branch.clinic_images.split(",").map((img) => img.trim())
          : [],
        appointment_stats: appointmentStatsMap[branch.id] || {
          total_completed_appointments: 0,
          total_distinct_patients: 0,
        },
        created_by: {
          id: branch.eid,
          full_name: branch.efull_name,
          email: branch.eemail,
          phone_number: branch.ephone_number,
          gender: branch.egender,
          status: branch.estatus,
        },
        branches: [],
      });
    }

    let overallCompletedAppointments = 0;
    let overallDistinctPatients = 0;

    formattedClinics.forEach((clinic) => {
      overallCompletedAppointments +=
        clinic.appointment_stats.total_completed_appointments || 0;
      overallDistinctPatients +=
        clinic.appointment_stats.total_distinct_patients || 0;

      if (Array.isArray(clinic.branches)) {
        clinic.branches.forEach((branch) => {
          overallCompletedAppointments +=
            branch.appointment_stats.total_completed_appointments || 0;
          overallDistinctPatients +=
            branch.appointment_stats.total_distinct_patients || 0;
        });
      }
    });
    const totalActiveClinics = formattedClinics.filter(
      (clinic) => clinic.status === 0
    ).length;

    // const [[activetotalClinics]] = await db.query(
    //       `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 AND clinic_id IS NOT NULL AND branch_id IS NOT NULL ${startDate && endDate ? 'AND DATE(created_at) BETWEEN ? AND ?' : ''}`,
    //       startDate && endDate ? [startDate, endDate] : []
    //     );
    const paginatedClinics = formattedClinics.slice(offsett, offsett + limit);

    return res.status(200).json({
      // success: true,
      // clinics: formattedClinics,
      // page_count: recordcount.records_count
      //   ? Math.ceil(recordcount.records_count / limit)
      //   : 0,
      success: true,
      clinics: paginatedClinics,
      total_records: formattedClinics.length,
      total_locations_count: recordcount.records_count || 0,
      page_count: Math.ceil(formattedClinics.length / limit),
      overall_stats: {
        total_active_clinics: activetotalClinics.total,
        total_clinics: allTotalClinics.total,
        total_completed_appointments: overallCompletedAppointments || 0,
        total_distinct_patients: totalpatients.total || 0,
        todays_appointments_count: todays_appointments_count || 0,
      },
    });
  } catch (error) {
    console.error("Error fetching clinics:", error);

    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const deleteClinic = async (req, res, next) => {
  const { clinic_id } = req.body;
  try {
    const [deleteClinic] = await db.query(
      `UPDATE clinics SET delete_status=1 WHERE id=?`,
      [clinic_id]
    );
    if (deleteClinic.affectedRows > 0) {
      return res.status(200).json({ success: true, message: "Clinic Deleted" });
    }
  } catch (error) {
    console.error("  Error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getClinicById = async (req, res, next) => {
  let connection;
  try {
    const { id } = req.body;

    if (id === null || id === undefined) {
      return res
        .status(400)
        .json({ success: false, message: "Please select a clinic ID." });
    }

    // Fetch the selected clinic (main or branch)
    const [clinicRows] = await db.query(`SELECT * FROM clinics WHERE id = ?`, [
      id,
    ]);
    if (!clinicRows.length) {
      return res
        .status(200)
        .json({ success: true, message: "Clinic not found." });
    }

    const clinic = clinicRows[0];
    const isMainClinic = clinic.branch_id === clinic.clinic_id;
    const clinicIds = [clinic.clinic_id];
    const [[mainclinic]] = await db.query(
      `SELECT id,clinic_name FROM clinics WHERE branch_id=?`,
      [clinic.clinic_id]
    );
    // Common appointment stats
    const [appointmentStats] = await db.query(`
      SELECT 
        a.branch_id,
        COUNT(*) AS total_completed_appointments,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients
      FROM appointments a
      WHERE a.status = 2
      GROUP BY a.branch_id
    `);

    const appointmentStatsMap = {};
    appointmentStats.forEach((stat) => {
      appointmentStatsMap[stat.branch_id] = {
        total_completed_appointments: stat.total_completed_appointments,
        total_distinct_patients: stat.total_distinct_patients,
      };
    });

    // Fetch clinic data (main or branch)
    const [clinicData] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.phone_country_code,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        c.latitude,
        c.longitude,
        c.languages,
        c.created_at,
        c.updated_at,
        c.brief AS clinic_description,
       ANY_VALUE(u.id) AS user_id,
  ANY_VALUE(u.full_name) AS user_name,
  ANY_VALUE(u.email) AS user_email,
  ANY_VALUE(u.phone_number) AS user_phone,
  ANY_VALUE(u.role_id) AS user_role,
  ANY_VALUE(u.profile) AS profile_photo,
  ANY_VALUE(e.id) AS eid,
  ANY_VALUE(e.full_name) AS efull_name,
  ANY_VALUE(e.email) AS eemail,
  ANY_VALUE(e.phone_number) AS ephone_number,
  ANY_VALUE(e.gender) AS egender,
  ANY_VALUE(e.status) AS estatus,
  ANY_VALUE(ca.id) AS account_id,
  ANY_VALUE(ca.name) AS razorpay_x_contact_name,
  ANY_VALUE(ca.email) AS razorpay_x_contact_email,
  ANY_VALUE(ca.phone) AS razorpay_x_contact_phone_number,
  ANY_VALUE(ca.commission_percent) AS commission_percent,
  ANY_VALUE(ca.bank_account_name) AS bank_account_name,
  ANY_VALUE(ca.bank_account_number) AS bank_account_number,
  ANY_VALUE(ca.bank_ifsc) AS bank_ifsc,
  ANY_VALUE(ca.active) AS active,
  ANY_VALUE(ca.verification_status) AS verification_status,
        GROUP_CONCAT(DISTINCT ci.clinic_images) AS clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN clinic_images ci ON ci.clinic_id = c.id 
      LEFT JOIN users e ON e.id = c.created_by 
      LEFT JOIN cashfree_clinic_accounts ca ON c.id=ca.clinic_id AND ca.status=0 
      WHERE c.id = ? AND c.delete_status=0
      GROUP BY c.id
    `,
      [id]
    );
    if (!clinicData.length) {
      return res
        .status(200)
        .json({ success: true, message: "Clinic data not found." });
    }

    const formattedClinic = clinicData.map((c) => {
      const stats = appointmentStatsMap[c.clinic_id] || {
        total_completed_appointments: 0,
        total_distinct_patients: 0,
      };

      let clinicObj = {
        id: c.clinic_id,
        clinic_id: c.main_clinic_id,
        branch_id: c.branch_id,
        is_main_clinic: c.branch_id === c.main_clinic_id,
        branch_count: 0, // will be updated later if main clinic
        person_name: c.person_name,
        email: c.email,
        mobile_number: c.mobile_number,
        phone_country_code: c.phone_country_code,
        clinic_name: c.clinic_name,
        branch_name: c.branch_name,
        clinic_location: c.clinic_location,
        clinic_city: c.clinic_city,
        clinic_state: c.clinic_state,
        clinic_zip_code: c.clinic_zip_code,
        clinic_country: c.clinic_country,
        clinic_timezone: c.clinic_timezone,
        clinic_logo: c.clinic_logo,
        description: c.clinic_description,
        status: c.status,
        latitude: c.latitude,
        longitude: c.longitude,
        languages: typeof c.languages === "string" ? JSON.parse(c.languages) : (c.languages || []),
        created_at: c.created_at,
        updated_at: c.updated_at,
        user: {
          user_id: c.user_id,
          full_name: c.user_name,
          email: c.user_email,
          phone_number: c.user_phone,
          role: c.user_role,
          profile_photo: c.profile_photo,
        },
        clinic_images: c.clinic_images
          ? c.clinic_images.split(",").map((img) => img.trim())
          : [],
        appointment_stats: stats,
        created_by: {
          id: c.eid,
          full_name: c.efull_name,
          email: c.eemail,
          phone_number: c.ephone_number,
          gender: c.egender,
          status: c.estatus,
        },
        account_details: {
          id: c.account_id,
          razorpay_x_contact_name: c.razorpay_x_contact_name,
          razorpay_x_contact_email: c.razorpay_x_contact_email,
          phone_number: c.razorpay_x_contact_phone_number,
          commission_percent: c.commission_percent,
          bank_account_name: c.bank_account_name,
          bank_account_number: c.bank_account_number,
          bank_ifsc: c.bank_ifsc,
          active: c.active,
          verification_status: c.verification_status,
        },
        branches: [],
      };
      if (c.branch_id !== c.main_clinic_id) {
        clinicObj.main_clinic_name = mainclinic.clinic_name || null;
      }
      return clinicObj;
    })[0];

    // If it's a main clinic, fetch and attach branches
    // if (isMainClinic) {
    //   const [branches] = await db.query(
    //     `
    //     SELECT 
    //       c.id,
    //       c.clinic_id,
    //       c.branch_id,
    //       c.person_name,
    //       c.email,
    //       c.mobile_number,
    //       c.clinic_name,
    //       c.clinic_location,
    //       c.clinic_city,
    //       c.clinic_state,
    //       c.clinic_zip_code,
    //       c.clinic_country,
    //       c.clinic_timezone,
    //       c.clinic_logo,
    //       c.status,
    //       c.brief AS clinic_description,
    //       c.created_at,
    //       c.updated_at,
    //       u.id AS user_id,
    //       u.full_name AS user_name,
    //       u.email AS user_email,
    //       u.phone_number AS user_phone,
    //       u.role_id AS user_role,
    //       u.profile AS profile_photo,
    //       e.id AS eid,
    //       e.full_name AS efull_name,
    //       e.email AS eemail,
    //       e.phone_number AS ephone_number,
    //       e.gender AS egender,
    //       e.status AS estatus,
    //       ca.name AS razorpay_x_contact_name,
    //     ca.email AS razorpay_x_contact_email,
    //     ca.phone AS razorpay_x_contact_phone_number,
    //     ca.commission_percent,
    //     ca.bank_account_name,
    //     ca.bank_account_number,
    //     ca.bank_ifsc,
    //     ca.active,
    //     ca.verification_status,
    //       img.clinic_images
    //     FROM clinics c
    //     LEFT JOIN users u ON c.user_id = u.id
    //     LEFT JOIN (
    //       SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
    //       FROM clinic_images
    //       GROUP BY clinic_id
    //     ) img ON img.clinic_id = c.id
    //     LEFT JOIN users e ON e.id = c.created_by
    //     LEFT JOIN clinic_accounts ca ON c.id=ca.clinic_id
    //     WHERE c.clinic_id = ? AND c.branch_id != c.clinic_id AND c.delete_status=0
    //     ORDER BY c.created_at DESC
    //   `,
    //     [clinic.clinic_id]
    //   );
    //   formattedClinic.branches = branches.map((branch) => {
    //     const stats = appointmentStatsMap[branch.id] || {
    //       total_completed_appointments: 0,
    //       total_distinct_patients: 0,
    //     };

    //     return {
    //       id: branch.id,
    //       clinic_id: branch.clinic_id,
    //       branch_id: branch.branch_id,
    //       is_main_clinic: false,
    //       person_name: branch.person_name,
    //       email: branch.email,
    //       mobile_number: branch.mobile_number,
    //       clinic_name: branch.clinic_name,
    //       clinic_location: branch.clinic_location,
    //       clinic_city: branch.clinic_city,
    //       clinic_state: branch.clinic_state,
    //       clinic_zip_code: branch.clinic_zip_code,
    //       clinic_country: branch.clinic_country,
    //       clinic_timezone: branch.clinic_timezone,
    //       clinic_logo: branch.clinic_logo,
    //       description: branch.clinic_description,
    //       status: branch.status,
    //       created_at: branch.created_at,
    //       updated_at: branch.updated_at,
    //       user: {
    //         user_id: branch.user_id,
    //         full_name: branch.user_name,
    //         email: branch.user_email,
    //         phone_number: branch.user_phone,
    //         role: branch.user_role,
    //         profile_photo: branch.profile_photo,
    //       },
    //       clinic_images: branch.clinic_images
    //         ? branch.clinic_images.split(",").map((img) => img.trim())
    //         : [],
    //       created_by: {
    //         id: branch.eid,
    //         full_name: branch.efull_name,
    //         email: branch.eemail,
    //         phone_number: branch.ephone_number,
    //         gender: branch.egender,
    //         status: branch.estatus,
    //       },
    //       account_details:{
    //       razorpay_x_contact_name:branch.razorpay_x_contact_name,
    //     razorpay_x_contact_email:branch.razorpay_x_contact_email,
    //     phone_number:branch.razorpay_x_contact_phone_number,
    //     commission_percent:branch.commission_percent,
    //     bank_account_name:branch.bank_account_name,
    //     bank_account_number:branch.bank_account_number,
    //     bank_ifsc:branch.bank_ifsc,
    //     active:branch.active,
    //     verification_status:branch.verification_status,
    //     },
    //       appointment_stats: stats,
    //     };
    //   });

    //   formattedClinic.branch_count = formattedClinic.branches.length;
    // }

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      clinic: formattedClinic,
    });
  } catch (error) {
    console.error("Error fetching clinic details:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getClinicCreatedInfoById = async (req, res, next) => {
  let connection;
  try {
    const id = req.body?.id ?? req.user?.branch_id ?? null;

    if (id === null || id === undefined) {
      return res
        .status(400)
        .json({ success: false, message: "Please select a clinic ID." });
    }

    // Fetch clinic data (main or branch)
    const [clinicData] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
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
        c.brief AS clinic_description,
        u.id AS user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        u.phone_number AS user_phone,
        u.role_id AS user_role,
        u.profile AS profile_photo,
        e.id AS eid,
        e.full_name AS efull_name,
        e.email AS eemail,
        e.phone_number AS ephone_number,
        e.gender AS egender,
        e.status AS estatus,
        e.profile AS eprofile,
        cb.id AS cb_id,
        cb.full_name AS cb_name,
        cb.email AS cb_email,
        cb.phone_number cb_phone_number,
        cb.gender AS cb_gender,
        cb.status AS cb_status,
        cb.profile AS cb_profile,
        GROUP_CONCAT(DISTINCT ci.clinic_images) AS clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN clinic_images ci ON ci.clinic_id = c.id 
      LEFT JOIN users e ON e.id = c.created_by 
      LEFT JOIN users cb ON cb.id = c.approved_by 
      WHERE c.id = ? AND c.delete_status=0
      GROUP BY c.id
    `,
      [id]
    );
    if (!clinicData.length) {
      return res
        .status(200)
        .json({ success: true, message: "Clinic data not found." });
    }

    const formattedClinic = clinicData.map((c) => {
      let clinicObj = {
        id: c.clinic_id,
        clinic_id: c.main_clinic_id,
        branch_id: c.branch_id,
        is_main_clinic: c.branch_id === c.main_clinic_id,
        person_name: c.person_name,
        email: c.email,
        mobile_number: c.mobile_number,
        clinic_name: c.clinic_name,
        branch_name: c.branch_name,
        clinic_location: c.clinic_location,
        clinic_city: c.clinic_city,
        clinic_state: c.clinic_state,
        clinic_zip_code: c.clinic_zip_code,
        clinic_country: c.clinic_country,
        clinic_timezone: c.clinic_timezone,
        clinic_logo: c.clinic_logo,
        description: c.clinic_description,
        status: c.status,
        created_at: c.created_at,
        updated_at: c.updated_at,
        user: {
          user_id: c.user_id,
          full_name: c.user_name,
          email: c.user_email,
          phone_number: c.user_phone,
          role: c.user_role,
          profile_photo: c.profile_photo,
        },
        clinic_images: c.clinic_images
          ? c.clinic_images.split(",").map((img) => img.trim())
          : [],
        created_by: {
          id: c.eid,
          full_name: c.efull_name,
          email: c.email,
          phone_number: c.ephone_number,
          gender: c.egender,
          status: c.estatus,
          profile: c.eprofile,
        },
        approved_by: {
          id: c.cb_id,
          full_name: c.cb_name,
          email: c.cb_email,
          phone_number: c.cb_phone_number,
          gender: c.cb_gender,
          status: c.cb_status,
          profile: c.cb_profile,
        },
      };
      return clinicObj;
    })[0];

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      clinic: formattedClinic,
    });
  } catch (error) {
    console.error("Error fetching clinic details:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getClinicInfoById = async (req, res, next) => {
  const currentUser = req.user;

  if (!currentUser || ![1, 6, 8].includes(currentUser.role_id)) {
    return res.status(403).json({
      message: "Access denied",
    });
  }

  const branch_id = req.body.branch_id ? req.body.branch_id : null;
  if (!branch_id) {
    return res
      .status(400)
      .json({ success: false, message: "Branch ID is missing in token" });
  }

  try {
    const [clinics] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        c.clinic_id AS clinic_unique_id,
        c.branch_id AS branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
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
        .status(200)
        .json({ success: false, message: "Clinic not found" });
    }

    const clinic = clinics[0];

    clinic.languages = typeof clinic.languages === "string" ? JSON.parse(clinic.languages) : (clinic.languages || []);

    clinic.clinic_images = clinic.clinic_images
      ? clinic.clinic_images.split(",").map((img) => img.trim())
      : [];
    const [[acc]] = await db.query(`SELECT name AS razorpay_x_contact_name,
        email AS razorpay_x_contact_email,
        commission_percent,
        bank_account_name,
        bank_account_number,
        bank_ifsc,
        active,
        verification_status FROM clinic_accounts WHERE clinic_id=? AND status=0 `, [branch_id]);

    clinic.razorpay_x_contact_name = acc ? acc.razorpay_x_contact_name ? acc.razorpay_x_contact_name : null : null;
    clinic.razorpay_x_contact_email = acc ? acc.razorpay_x_contact_email ? acc.razorpay_x_contact_email : null : null;
    clinic.commission_percent = acc ? acc.commission_percent ? acc.commission_percent : null : null;
    clinic.bank_account_name = acc ? acc.bank_account_name ? acc.bank_account_name : null : null;
    clinic.bank_account_number = acc ? acc.bank_account_number ? acc.bank_account_number : null : null;
    clinic.bank_ifsc = acc ? acc.bank_ifsc ? acc.bank_ifsc : null : null;
    clinic.active = acc ? acc.active ? acc.active : null : null;

    res.status(200).json({
      success: true,
      message: "clinic feteched successfully",
      clinic,
    });
  } catch (error) {
    console.error("Error fetching clinic by user id:", error);
    // res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getBranches = async (req, res, next) => {
  const { clinic_id } = req.body;
  if (!clinic_id) {
    return res
      .status(400)
      .json({ success: false, message: "Clinic ID is missing" });
  }
  try {
    const [getclinicStatus] = await db.query(
      `SELECT id,clinic_id,branch_id,clinic_name,branch_name FROM clinics WHERE id=?`,
      [clinic_id]
    );
    if (getclinicStatus.length === 0) {
      return res
        .status(200)
        .json({ success: false, message: "No clincs found" });
    }
    if (getclinicStatus[0].clinic_id === getclinicStatus[0].branch_id) {
      const [getallClinics] = await db.query(
        `SELECT id,clinic_id,branch_id,clinic_name,branch_name FROM clinics WHERE clinic_id=? AND status=0`,
        [getclinicStatus[0].clinic_id]
      );
      const formattedclinics = getallClinics.map((item) => ({
        ...item,
        type: item.clinic_id === item.branch_id ? "main_clinic" : "branch",
      }));
      return res.status(200).json({ success: true, clinics: formattedclinics });
    } else {
      getclinicStatus[0].type = "branch";
      return res.status(200).json({ success: true, clinics: getclinicStatus });
    }
  } catch (error) {
    console.error("Error fetching clinics:", error);
    // res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getClinicStatistics = async (req, res, next) => {
  try {
    const [rows] = await db.query(`
      SELECT
          (SELECT COUNT(*) FROM clinics WHERE status = 0) AS active_clinics_count,

          (SELECT COUNT(DISTINCT user_id)
           FROM appointments
           WHERE status = 1) AS distinct_users_completed_appointments,

          (SELECT COUNT(*)
           FROM appointments a
           LEFT JOIN appointments_reschedule r ON a.id = r.appointment_id
           WHERE 
             (a.appointment_date = CURDATE() AND a.status = 1)
             OR
             (r.rescheduled_date = CURDATE() AND a.status = 2)
          ) AS todays_appointments
    `);

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      statistics: rows[0],
    });
  } catch (error) {
    console.error("Error fetching clinic statistics:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

//User Managment
const userManagmentStats = async (req, res, next) => {
  try {
    const currentUser = req.user;

    const [totalclinicUsers] = await db.query(
      `SELECT COUNT(id) AS total_users FROM users WHERE delete_status=0 AND role_id IN(2,3,4,5)`
    );
    const [totalactiveUsers] = await db.query(
      `SELECT COUNT(id) AS total_users FROM users WHERE delete_status=0 AND status=0 AND  role_id IN(2,3,4,5)`
    );
    const [totalPatients] = await db.query(
      `SELECT  COUNT(DISTINCT  user_id) AS total_users FROM appointments WHERE delete_status=0 `
    );
    const [totalTreatments] = await db.query(
      `SELECT COUNT(id) AS total_treatments FROM user_treatments WHERE delete_status=0 AND type=1 AND delete_status=0`
    );
    const [[totalsignups]] = await db.query(
      `SELECT COUNT(id) AS total_signups FROM users WHERE role_id=7 AND (relation != 'others' OR relation IS NULL) `
    );

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: {
        total_users: totalclinicUsers[0].total_users,
        total_active_users: totalactiveUsers[0].total_users,
        total_patients: totalPatients[0].total_users,
        total_treatments: totalTreatments[0].total_treatments,
        total_signups: totalsignups.total_signups || null,
      },
    });
  } catch (error) {
    console.error("Error fetching stats:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
//Report Managment
const getTotalOverviewData = async (req, res, next) => {
  const { clinic_id, status, state, city, country, date_range } = req.body;

  try {
    let whereClause = `WHERE 1`;
    let whereClauseClinics = `WHERE 1`;
    const whereParams = [];
    const whereClinicParams = [];

    // Filter by clinic
    if (clinic_id) {
      whereClause += ` AND a.branch_id = ?`;
      whereParams.push(clinic_id);

      whereClauseClinics += ` AND c.id = ?`;
      whereClinicParams.push(clinic_id);
    }
    if (country) {
      whereClause += ` AND c.clinic_country = ?`;
      whereParams.push(country);

      whereClauseClinics += ` AND c.clinic_country = ?`;
      whereClinicParams.push(country);
    }
    if (state) {
      whereClause += ` AND c.clinic_state = ?`;
      whereParams.push(state);

      whereClauseClinics += ` AND c.clinic_state = ?`;
      whereClinicParams.push(state);
    }
    if (city) {
      whereClause += ` AND c.clinic_city = ?`;
      whereParams.push(city);

      whereClauseClinics += ` AND c.clinic_city = ?`;
      whereClinicParams.push(city);
    }

    if (status !== undefined && status !== null && status !== "") {
      whereClause += ` AND c.status = ? `;
      whereParams.push(Number(status));

      whereClauseClinics += ` AND c.status = ? `;
      whereClinicParams.push(Number(status));
    }

    // Date filters
    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        // If a specific date is provided: count records created up to that date
        endDate = date_range;

        whereClause += ` AND DATE(a.created_at) <= ?`;
        whereParams.push(endDate);

        whereClauseClinics += ` AND DATE(c.created_at) <= ?`;
        whereClinicParams.push(endDate);
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;

        whereClause += ` AND DATE(a.created_at) BETWEEN ? AND ?`;
        whereParams.push(startDate, endDate);

        whereClauseClinics += ` AND DATE(c.created_at) BETWEEN ? AND ?`;
        whereClinicParams.push(startDate, endDate);
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }

        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];

        whereClause += ` AND DATE(a.created_at) BETWEEN ? AND ?`;
        whereParams.push(startDate, endDate);

        whereClauseClinics += ` AND DATE(c.created_at) BETWEEN ? AND ?`;
        whereClinicParams.push(startDate, endDate);
      }
    }

    // Total Appointments
    const [appointments] = await db.query(
      `SELECT COUNT(*) AS total_appointments
       FROM appointments a
       LEFT JOIN clinics c ON a.branch_id = c.id
       LEFT JOIN appointments_reschedule ar ON ar.id = (
         SELECT ar2.id FROM appointments_reschedule ar2
         WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
         ORDER BY ar2.id DESC LIMIT 1
       )
       ${whereClause}`,
      whereParams
    );
    const [appointmentids] = await db.query(
      `SELECT a.id
       FROM appointments a
       LEFT JOIN clinics c ON a.branch_id = c.id
       LEFT JOIN appointments_reschedule ar ON ar.id = (
         SELECT ar2.id FROM appointments_reschedule ar2
         WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
         ORDER BY ar2.id DESC LIMIT 1
       )
       ${whereClause}`,
      whereParams
    );
    const aptids = appointmentids.length > 0 ? appointmentids.map(item => item.id) : [];
    // Total Clinics (filtered)
    const [clinics] = await db.query(
      `SELECT COUNT(*) AS active_clinics
       FROM clinics c
       ${whereClauseClinics}`,
      whereClinicParams
    );

    // Total Unique Doctors (from appointments)
    const [activeDoctors] = await db.query(
      `SELECT COUNT(DISTINCT a.doctor_id) AS active_doctors
       FROM appointments a
       LEFT JOIN clinics c ON a.branch_id = c.id
       ${whereClause}`,
      whereParams
    );

    let totalrevenue;
    if (aptids.length > 0) {
      whereClauseClinics += ` AND appointment_id IN (?) `;
      whereClinicParams.push(aptids);
      [[totalrevenue]] = await db.query(`SELECT SUM(b.total_amount) AS total_revenue 
                                             FROM bills b 
                                             LEFT JOIN clinics c ON b.clinic_id=c.id 
                                             ${whereClauseClinics} `, whereClinicParams, aptids);
      // console.log("total",totalrevenue)
    }
    res.status(200).json({
      success: true,
      message: "data feteched successfully",
      total_appointments: appointments[0].total_appointments || 0,
      active_clinics: clinics[0].active_clinics || 0,
      active_doctors: activeDoctors[0].active_doctors || 0,
      total_revenue: totalrevenue ? totalrevenue.total_revenue : 0,
    });
  } catch (error) {
    console.error("Error fetching overview data:", error);
    // res.status(500).json({ message: "Internal Server Error" });
    next(error);
  }
};





const getMainClinicsReportlist = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const { search, status, date_range, country, state, city } = req.body;

    const [rows] = await db.query(
      `SELECT clinic_id FROM clinics WHERE delete_status=0`
    );
    const clinicIds = rows.map((row) => row.clinic_id);

    if (!clinicIds.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }

    let whereClause = `c.clinic_id IN (?) AND c.delete_status=0 `;
    let whereParams = [clinicIds];

    if (country) {
      whereClause += ` AND c.clinic_country = ?`;
      whereParams.push(country);
    }
    if (state) {
      whereClause += ` AND c.clinic_state = ?`;
      whereParams.push(state);
    }
    if (city) {
      whereClause += ` AND c.clinic_city = ?`;
      whereParams.push(city);
    }

    if (search) {
      whereClause += ` AND (
        c.clinic_name LIKE ? OR
        c.email LIKE ? OR
        c.clinic_location LIKE ? OR
        c.clinic_city LIKE ? OR
        c.person_name LIKE ? OR
        c.mobile_number LIKE ?
      )`;
      const likeSearch = `%${search}%`;
      whereParams.push(
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch
      );
    }

    if (status !== undefined && status !== "") {
      whereClause += ` AND c.status = ?`;
      whereParams.push(Number(status));
    }

    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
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
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }

      whereClause += ` AND DATE(c.created_at) BETWEEN  ? AND ?`;
      whereParams.push(startDate, endDate);
    }

    const [[recordcount]] = await db.query(
      `
      SELECT COUNT(c.id) AS records_count
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
    `,
      [...whereParams]
    );

    const [clinics] = await db.query(
      `
      SELECT 
        c.id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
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
        e.id AS eid,
        e.full_name AS efull_name,
        e.email AS eemail,
        e.phone_number AS ephone_number,
        e.gender AS egender,
        e.status AS estatus,
        img.clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN (
        SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
        FROM clinic_images
        GROUP BY clinic_id
      ) img ON img.clinic_id = c.id
      LEFT JOIN users e ON e.id = c.created_by
      WHERE ${whereClause}
      ORDER BY c.created_at DESC
    `,
      [...whereParams]
    );

    let todayDate = new Date().toISOString().split("T")[0];
    const [aptCount] = await db.query(
      `
      SELECT COUNT(a.appointment_id) AS count
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON a.status IN (3,5,2,4) 
        AND ar.appointment_id = a.id 
        AND ar.status IN(0,1,3,5) 
        AND ar.delete_status = 0
      WHERE IFNULL(ar.rescheduled_date, a.appointment_date) = ?
    `,
      [todayDate]
    );

    const todays_appointments_count = aptCount[0].count;

    const [[activetotalClinics]] = await db.query(
      `SELECT COUNT(*) AS total FROM clinics WHERE status = 0 `
    );

    const [[totalpatients]] = await db.query(
      `SELECT COUNT(DISTINCT user_id) AS total FROM appointments WHERE delete_status = 0`
    );

    if (clinics.length === 0) {
      return res.status(200).json({
        success: false,
        message: "no clinics found",
        overall_stats: {
          total_active_clinics: activetotalClinics.total,
          total_distinct_patients: totalpatients.total || 0,
          todays_appointments_count: todays_appointments_count || 0,
        },
      });
    }

    const clinicRecordIds = clinics.map((clinic) => clinic.id);
    const [appointmentStats] = await db.query(
      `
      SELECT 
        a.branch_id,
        COUNT(CASE WHEN a.status IN (1,4) THEN 1 END) AS total_completed_appointments,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON ar.appointment_id = a.id 
        AND ar.status IN (0,1,5,3) 
        AND ar.delete_status = 0
      WHERE a.delete_status=0 AND a.branch_id IN (?)
      GROUP BY a.branch_id
    `,
      [clinicRecordIds]
    );

    const appointmentStatsMap = {};
    appointmentStats.forEach((stat) => {
      appointmentStatsMap[stat.branch_id] = {
        total_completed_appointments: stat.total_completed_appointments,
        total_distinct_patients: stat.total_distinct_patients,
      };
    });

    const formattedClinics = clinics.map((clinic) => ({
      id: clinic.id,
      clinic_id: clinic.main_clinic_id,
      branch_id: clinic.branch_id,
      person_name: clinic.person_name,
      email: clinic.email,
      mobile_number: clinic.mobile_number,
      clinic_name: clinic.clinic_name,
      branch_name: clinic.branch_name,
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
      appointment_stats: appointmentStatsMap[clinic.id] || {
        total_completed_appointments: 0,
        total_distinct_patients: 0,
      },
      created_by: {
        id: clinic.eid,
        full_name: clinic.efull_name,
        email: clinic.eemail,
        phone_number: clinic.ephone_number,
        gender: clinic.egender,
        status: clinic.estatus,
      },
    }));

    let overallCompletedAppointments = 0;
    let overallDistinctPatients = 0;

    formattedClinics.forEach((clinic) => {
      overallCompletedAppointments +=
        clinic.appointment_stats.total_completed_appointments || 0;
      overallDistinctPatients +=
        clinic.appointment_stats.total_distinct_patients || 0;
    });

    return res.status(200).json({
      success: true,
      clinics: formattedClinics,
      overall_stats: {
        total_active_clinics: activetotalClinics.total,
        total_completed_appointments: overallCompletedAppointments || 0,
        total_distinct_patients: totalpatients.total || 0,
        todays_appointments_count: todays_appointments_count || 0,
      },
      pagination: {
        total: Math.ceil(recordcount.records_count / 10),
      },
    });
  } catch (error) {
    console.error("Error fetching clinics:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};


//Appointment Reports
const getAllAppointmentsReports = async (req, res, next) => {
  try {
    const {
      clinic_id,
      status,
      date_range,
      offset = 1,
      country,
      state,
      city,
      limit = 10,
    } = req.body;

    const offsett = (parseInt(offset) - 1) * limit;


    let startDate, endDate;
    const today = new Date();

    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today":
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
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }

        // Format to YYYY-MM-DD
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let clinicCondition = "WHERE c.delete_status=0";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country=?";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=? ";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=? ";
      clinicParams.push(city);
    }

    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT
        c.id,
        c.clinic_id AS group_clinic_id,
        c.branch_id,
        c.clinic_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_zip_code,
        c.clinic_country,
        c.clinic_timezone,
        c.clinic_logo,
        c.status,
        u.id AS user_id,
        u.full_name AS user_name,
        u.email AS user_email,
        u.phone_number AS user_phone,
        u.role_id AS user_role,
        u.profile AS profile_photo,
        img.clinic_images
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      LEFT JOIN (
        SELECT clinic_id, GROUP_CONCAT(DISTINCT clinic_images) AS clinic_images
        FROM clinic_images
        GROUP BY clinic_id
      ) img ON img.clinic_id = c.id
      ${clinicCondition}
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `,
      [...clinicParams, limit, offsett]
    );
    console.log(clinics, ...clinicParams)
    const [[recordcount]] = await db.query(
      `
      SELECT
        COUNT(c.id) AS record_count
      FROM clinics c
      LEFT JOIN users u ON c.user_id = u.id
      ${clinicCondition}
    `,
      [...clinicParams]
    );

    if (!clinics.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);

    const appointmentQueryParams = [clinicIds];
    let dateFilter = "";

    if (startDate && endDate) {
      dateFilter = `
        AND (
          CASE
            WHEN a.status = 2 AND ar.status IN (0,1) THEN ar.rescheduled_date
            ELSE a.appointment_date
          END
        ) BETWEEN ? AND ?
      `;
      appointmentQueryParams.push(startDate, endDate);
    }

    const [appointmentsRaw] = await db.query(
      `
      SELECT 
        a.branch_id,
        COUNT(*) AS total_appointments,

        SUM(
          CASE
            WHEN a.status = 0 THEN 1
            WHEN a.status = 2 AND ar.status = 0 THEN 1
            ELSE 0
          END
        ) AS pending_appointments,

        SUM(
          CASE
            WHEN a.status IN (1, 4) THEN 1
            WHEN a.status = 2 AND ar.status = 1 THEN 1
            ELSE 0
          END
        ) AS completed_appointments,

        SUM(
          CASE
            WHEN a.status IN  (5,3) THEN 1
            ELSE 0
          END
        ) AS cancelled_appointments

      FROM appointments a
      LEFT JOIN appointments_reschedule ar ON ar.id = (
        SELECT ar2.id FROM appointments_reschedule ar2
        WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
        ORDER BY ar2.id DESC LIMIT 1
      )
      WHERE a.branch_id IN (?)
      ${dateFilter}
      GROUP BY a.branch_id
    `,
      appointmentQueryParams
    );
    const appointmentStatsMap = {};
    appointmentsRaw.forEach((row) => {
      appointmentStatsMap[row.branch_id] = {
        total: Number(row.total_appointments),
        pending: Number(row.pending_appointments),
        completed: Number(row.completed_appointments),
        cancelled: Number(row.cancelled_appointments),
      };
    });

    const formattedClinics = clinics.map((clinic) => {
      const stats = appointmentStatsMap[clinic.id] || {
        total: 0,
        pending: 0,
        completed: 0,
        cancelled: 0,
      };

      const successRatio =
        stats.total > 0
          ? Number(((stats.completed / stats.total) * 100).toFixed(2))
          : 0;

      return {
        id: clinic.id,
        clinic_id: clinic.group_clinic_id,
        branch_id: clinic.branch_id,
        is_main_clinic: true,
        clinic_name: clinic.clinic_name,
        clinic_location: clinic.clinic_location,
        clinic_city: clinic.clinic_city,
        clinic_state: clinic.clinic_state,
        clinic_zip_code: clinic.clinic_zip_code,
        clinic_country: clinic.clinic_country,
        clinic_timezone: clinic.clinic_timezone,
        clinic_logo: clinic.clinic_logo,
        status: clinic.status,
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
        appointment_stats: {
          total_appointments: stats.total,
          pending_appointments: stats.pending,
          completed_appointments: stats.completed,
          cancelled_appointments: stats.cancelled,
          success_ratio: successRatio,
        },
      };
    });

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      page_count: recordcount ? recordcount.record_count
        ? Math.ceil(recordcount.record_count / limit)
        : 0 : 0,
      formattedClinics,
    });
  } catch (error) {
    console.error("Error fetching appointments reports:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const exportAppointmentsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, country } = req.body;

    let startDate, endDate;
    const today = new Date();

    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "next_week": {
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              today.getUTCFullYear(),
              today.getUTCMonth(),
              1
            );
            endDate = new Date(
              today.getUTCFullYear(),
              today.getUTCMonth() + 1,
              0
            );
            break; 
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;

          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }

        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let clinicCondition = "WHERE  c.delete_status = 0 AND c.status!=3";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country=? ";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=? ";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=? ";
      clinicParams.push(city);
    }

    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT
        c.id,
        c.clinic_name,
        c.clinic_city,
        c.clinic_state
      FROM clinics c
      ${clinicCondition}
    `,
      clinicParams
    );

    if (!clinics.length) {
      return res.status(404).json({ message: "No clinics found for export" });
    }

    const clinicIds = clinics.map((c) => c.id);
    const appointmentQueryParams = [clinicIds];
    let dateFilter = "";

    if (startDate && endDate) {
      dateFilter = `
        AND (
          CASE
            WHEN a.status = 2 AND ar.status IN (0,1) THEN ar.rescheduled_date
            ELSE a.appointment_date
          END
        ) BETWEEN ? AND ?
      `;
      appointmentQueryParams.push(startDate, endDate);
    }

    const [appointmentsRaw] = await db.query(
      `
      SELECT 
        a.branch_id,
        COUNT(*) AS total_appointments,
        SUM(CASE WHEN a.status = 0 OR (a.status = 2 AND ar.status = 0) THEN 1 ELSE 0 END) AS pending_appointments,
        SUM(CASE WHEN a.status IN (1,4) OR (a.status = 2 AND ar.status = 1) THEN 1 ELSE 0 END) AS completed_appointments,
        SUM(CASE WHEN a.status = 5 THEN 1 ELSE 0 END) AS cancelled_appointments
      FROM appointments a
      LEFT JOIN appointments_reschedule ar ON ar.id = (
        SELECT ar2.id FROM appointments_reschedule ar2
        WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
        ORDER BY ar2.id DESC LIMIT 1
      )
      WHERE a.branch_id IN (?)
      ${dateFilter}
      GROUP BY a.branch_id
    `,
      appointmentQueryParams
    );

    const appointmentStatsMap = {};
    appointmentsRaw.forEach((row) => {
      appointmentStatsMap[row.branch_id] = {
        total: Number(row.total_appointments),
        pending: Number(row.pending_appointments),
        completed: Number(row.completed_appointments),
        cancelled: Number(row.cancelled_appointments),
      };
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Appointments");

    worksheet.columns = [
      { header: "Clinic Name", key: "clinic_name", width: 25 },
      { header: "City", key: "clinic_city", width: 15 },
      { header: "State", key: "clinic_state", width: 15 },
      { header: "Total", key: "total", width: 12 },
      { header: "Pending", key: "pending", width: 12 },
      { header: "Completed", key: "completed", width: 12 },
      { header: "Cancelled", key: "cancelled", width: 12 },
    ];

    clinics.forEach((clinic) => {
      const stats = appointmentStatsMap[clinic.id] || {
        total: 0,
        pending: 0,
        completed: 0,
        cancelled: 0,
      };
      // const successRatio = stats.total > 0 ? ((stats.completed / stats.total) * 100).toFixed(2) : 0;

      worksheet.addRow({
        clinic_name: clinic.clinic_name,
        clinic_city: clinic.clinic_city,
        clinic_state: clinic.clinic_state,
        total: stats.total,
        pending: stats.pending,
        completed: stats.completed,
        cancelled: stats.cancelled,
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=appointments_report.xlsx"
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error:", error);
    // res.status(500).json({ message: "Export failed" });
    next(error);
  }
};
const sendAppointmentsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    let startDate, endDate;
    const today = new Date();

    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "this_month":
            startDate = new Date(today.getUTCFullYear(), today.getUTCMonth(), 1);
            endDate = new Date(today.getUTCFullYear(), today.getUTCMonth() + 1, 0);
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;

          default:
            return res.status(400).json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let clinicCondition = "WHERE c.delete_status = 0 AND c.status!=3 ";
    const clinicParams = [];

    if (clinic_id) { clinicCondition += " AND c.id=?"; clinicParams.push(clinic_id); }
    if (state) { clinicCondition += " AND c.clinic_state=?"; clinicParams.push(state); }
    if (city) { clinicCondition += " AND c.clinic_city=?"; clinicParams.push(city); }
    if (status !== undefined && status !== "") { clinicCondition += " AND c.status=?"; clinicParams.push(Number(status)); }

    const [clinics] = await db.query(`
      SELECT c.id, c.clinic_name, c.clinic_city, c.clinic_state
      FROM clinics c
      ${clinicCondition}
    `, clinicParams);

    if (!clinics.length) return res.status(404).json({ message: "No clinics found for export" });

    const clinicIds = clinics.map(c => c.id);
    const appointmentQueryParams = [clinicIds];
    let dateFilter = "";

    if (startDate && endDate) {
      dateFilter = `
        AND (
          CASE
            WHEN a.status = 2 AND ar.status IN (0,1) THEN ar.rescheduled_date
            ELSE a.appointment_date
          END
        ) BETWEEN ? AND ?
      `;
      appointmentQueryParams.push(startDate, endDate);
    }

    const [appointmentsRaw] = await db.query(`
      SELECT 
        a.branch_id,
        COUNT(*) AS total_appointments,
        SUM(CASE WHEN a.status=0 OR (a.status=2 AND ar.status=0) THEN 1 ELSE 0 END) AS pending_appointments,
        SUM(CASE WHEN a.status IN (1,4) OR (a.status=2 AND ar.status=1) THEN 1 ELSE 0 END) AS completed_appointments,
        SUM(CASE WHEN a.status=5 THEN 1 ELSE 0 END) AS cancelled_appointments
      FROM appointments a
      LEFT JOIN appointments_reschedule ar ON ar.id = (
        SELECT ar2.id FROM appointments_reschedule ar2
        WHERE ar2.appointment_id = a.id AND ar2.status IN (0,1)
        ORDER BY ar2.id DESC LIMIT 1
      )
      WHERE a.branch_id IN (?)
      ${dateFilter}
      GROUP BY a.branch_id
    `, appointmentQueryParams);

    const appointmentStatsMap = {};
    appointmentsRaw.forEach(row => {
      appointmentStatsMap[row.branch_id] = {
        total: Number(row.total_appointments) || 0,
        pending: Number(row.pending_appointments) || 0,
        completed: Number(row.completed_appointments) || 0,
        cancelled: Number(row.cancelled_appointments) || 0,
      };
    });

    const doc = new PDFDocument({ margin: 40, size: "A4" });
    let buffers = [];
    doc.on("data", buffers.push.bind(buffers));
    doc.on("end", async () => {
      const pdfData = Buffer.concat(buffers);

      // Send email with PDF
      await sendEmail({
        to: email,
        subject: "Appointments Report",
        htmlContent: `
          <p>Hello,</p>
          <p>Please find attached the <strong>Appointments Report</strong>.</p>
          <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
         
      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
        `,
        attachments: [{ name: "appointments_report.pdf", content: pdfData.toString("base64") }],
      });

      return res.json({ success: true, message: "Report sent successfully" });
    });

    doc.fontSize(14).text("Appointments Report", { align: "center" });
    doc.moveDown();

    const headers = ["S.No", "Clinic Name", "City", "State", "Total", "Pending", "Completed", "Cancelled"];
    const colWidths = [44, 160, 86, 90, 55, 70, 85, 85];
    const cellPadding = 4; // smaller padding
    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const tableMargin = 20;
    const tableWidth = pageWidth - 2 * tableMargin;
    const startX = doc.page.margins.left + tableMargin;

    // Scale columns
    const totalColWidth = colWidths.reduce((a, b) => a + b, 0);
    const scaledColWidths = colWidths.map(w => w / totalColWidth * tableWidth);

    let yPos = doc.y;

    // Header row
    doc.fontSize(9).rect(startX, yPos, tableWidth, 18).fill("#f0f0f0").stroke();
    doc.fillColor("black").font("Helvetica-Bold");
    let xPos = startX;
    headers.forEach((header, i) => {
      doc.text(header, xPos + cellPadding, yPos + cellPadding, { width: scaledColWidths[i] - 2 * cellPadding, align: "center" });
      xPos += scaledColWidths[i];
    });
    yPos += 18;

    let totalAll = 0, pendingAll = 0, completedAll = 0, cancelledAll = 0;
    doc.font("Helvetica").fontSize(8);
    let sno = 1;
    clinics.forEach(clinic => {
      const stats = appointmentStatsMap[clinic.id] || { total: 0, pending: 0, completed: 0, cancelled: 0 };
      totalAll += stats.total; pendingAll += stats.pending; completedAll += stats.completed; cancelledAll += stats.cancelled;

      const row = [
        sno++,
        clinic.clinic_name || "",
        clinic.clinic_city || "",
        clinic.clinic_state || "",
        stats.total, stats.pending, stats.completed, stats.cancelled
      ];

      // Calculate row height
      const cellHeights = row.map((cell, i) => doc.heightOfString(String(cell), { width: scaledColWidths[i] - 2 * cellPadding, align: "center" }) + 2 * cellPadding);
      const rowHeight = Math.max(...cellHeights);

      // Page break
      if (yPos + rowHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        yPos = doc.page.margins.top;
      }

      // Draw row
      xPos = startX;
      row.forEach((cell, i) => {
        doc.rect(xPos, yPos, scaledColWidths[i], rowHeight).stroke();
        doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, { width: scaledColWidths[i] - 2 * cellPadding, align: "center" });
        xPos += scaledColWidths[i];
      });
      yPos += rowHeight;
    });

    const totalsRow = ["", "TOTAL", "", "", totalAll, pendingAll, completedAll, cancelledAll];
    doc.font("Helvetica-Bold").fontSize(9);
    xPos = startX;
    const totalRowHeight = 18;
    totalsRow.forEach((cell, i) => {
      doc.rect(xPos, yPos, scaledColWidths[i], totalRowHeight).stroke();
      doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, { width: scaledColWidths[i] - 2 * cellPadding, align: "center" });
      xPos += scaledColWidths[i];
    });

    doc.end();

  } catch (error) {
    console.error("Export error:", error);
    // res.status(500).json({ message: "Export failed" });
    next(error);
  }
};


//Doctor Reports
const getDoctorsReports = async (req, res, next) => {
  try {
    const {
      clinic_id,
      status,
      date_range,
      offset = 1,
      city,
      state,
      country,
      limit = 10,
    } = req.body;

    const offsett = (parseInt(offset) - 1) * limit;

    let startDate, endDate;
    const today = new Date();
    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today":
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
          case "this_week":
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "next_week":
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }

        // Format to YYYY-MM-DD
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let clinicCondition = "WHERE c.delete_status=0 AND c.status!=3 ";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country=? ";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=? ";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=? ";
      clinicParams.push(city);
    }

    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT c.id, c.clinic_id AS group_clinic_id, c.branch_id
      FROM clinics c
      ${clinicCondition}
      ORDER BY c.created_at DESC
    `,
      [...clinicParams]
    );

    if (!clinics.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);
    const queryParams = [clinicIds];
    if (startDate && endDate)
      queryParams.push(startDate, endDate, startDate, endDate);
    queryParams.push(clinicIds);

    const [doctors] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.user_id,
        d.clinic_id,
        d.branch_id,
        d.reg_no,
        d.designation,
        d.bio,
        u.full_name,
        u.email,
        u.phone_number,
        u.role_id,
        u.status,
        u.profile AS profile_photo,
        c.clinic_name,
        c.clinic_city,
        c.clinic_state,
        c.clinic_country,
        ANY_VALUE(at.auth_token) AS auth_token,
        COUNT(a.id) AS total_appointments,
        COUNT(DISTINCT a.user_id) AS distinct_patients
      FROM doctors d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN clinics c ON c.id = d.clinic_id
     LEFT JOIN (
  SELECT a1.user_id, a1.auth_token
  FROM auth a1
  INNER JOIN (
    SELECT user_id, MAX(updated_at) AS max_updated_at
    FROM auth
    GROUP BY user_id
  ) a2 ON a1.user_id = a2.user_id AND a1.updated_at = a2.max_updated_at
) at ON at.user_id = u.id

      LEFT JOIN appointments a ON a.doctor_id = d.id
        AND a.status IN (1, 4)
        AND a.branch_id IN (?)
        ${startDate && endDate
        ? `
          AND (
            (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
            OR
            (a.status = 4 AND EXISTS (
              SELECT 1 FROM (
                SELECT ar.appointment_id, ar.status, ar.rescheduled_date
                FROM appointments_reschedule ar
                WHERE ar.status = 1
                ORDER BY ar.id DESC
              ) latest_ar
              WHERE latest_ar.appointment_id = a.id
                AND latest_ar.rescheduled_date BETWEEN ? AND ?
              LIMIT 1
            ))
          )
        `
        : ""
      }
      WHERE d.clinic_id IN (?)
      GROUP BY d.id
      ORDER BY total_appointments DESC
      LIMIT ? OFFSET ?
    `,
      [...queryParams, limit, offsett]
    );
    const [[recordcount]] = await db.query(
      `
      SELECT 
        COUNT(DISTINCT d.id) AS record_count
      FROM doctors d
      JOIN users u ON u.id = d.user_id
      JOIN clinics c ON c.id = d.clinic_id
     LEFT JOIN (
  SELECT a1.user_id, a1.auth_token
  FROM auth a1
  INNER JOIN (
    SELECT user_id, MAX(updated_at) AS max_updated_at
    FROM auth
    GROUP BY user_id
  ) a2 ON a1.user_id = a2.user_id AND a1.updated_at = a2.max_updated_at
) at ON at.user_id = u.id

      LEFT JOIN appointments a ON a.doctor_id = d.id
        AND a.status IN (1, 4)
        AND a.clinic_id IN (?)
        ${startDate && endDate
        ? `
          AND (
            (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
            OR
            (a.status = 4 AND EXISTS (
              SELECT 1 FROM (
                SELECT ar.appointment_id, ar.status, ar.rescheduled_date
                FROM appointments_reschedule ar
                WHERE ar.status = 1
                ORDER BY ar.id DESC
              ) latest_ar
              WHERE latest_ar.appointment_id = a.id
                AND latest_ar.rescheduled_date BETWEEN ? AND ?
              LIMIT 1
            ))
          )
        `
        : ""
      }
      WHERE d.clinic_id IN (?)
      
    `,
      queryParams
    );

    const formattedDoctors = doctors.map((doc) => ({
      doctor_id: doc.doctor_id,
      user_id: doc.user_id,
      clinic_id: doc.clinic_id,
      branch_id: doc.branch_id,
      reg_no: doc.reg_no,
      designation: doc.designation,
      bio: doc.bio,
      clinic_name: doc.clinic_name,
      clinic_city: doc.clinic_city,
      clinic_state: doc.clinic_state,
      clinic_country: doc.clinic_country,
      user: {
        full_name: doc.full_name,
        email: doc.email,
        phone_number: doc.phone_number,
        role: doc.role_id,
        profile_photo: doc.profile_photo,
        auth_token: doc.auth_token,
        status: doc.status,
      },
      appointment_stats: {
        total_appointments: Number(doc.total_appointments),
        distinct_patients: Number(doc.distinct_patients),
        average_per_appointment: null,
      },
    }));

    return res
      .status(200)
      .json({
        success: true,
        message: "data feteched successfully",
        page_count: recordcount ? recordcount.record_count
          ? Math.ceil(recordcount.record_count / limit)
          : 0 : 0,
        doctors: formattedDoctors,
      });
  } catch (error) {
    console.error("Error fetching doctors reports:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const exportDoctorsReports = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, country } = req.body;

    // Prepare date range
    let startDate, endDate;
    const today = new Date();
    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            const todayStr = today.toISOString().split("T")[0];
            startDate = endDate = todayStr;
            break;
          case "this_week":
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "next_week":
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    // Fetch clinic IDs
    let clinicCondition = "WHERE  c.delete_status=0 AND c.status!=3 ";
    const clinicParams = [];
    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country=? ";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=? ";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=? ";
      clinicParams.push(city);
    }
    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT c.id FROM clinics c
      ${clinicCondition}
    `,
      clinicParams
    );

    if (!clinics.length) {
      return res
        .status(200)
        .json({ success: false, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);

    // Fetch doctors and stats
    const queryParams = [clinicIds];
    if (startDate && endDate)
      queryParams.push(startDate, endDate, startDate, endDate);
    queryParams.push(clinicIds);

    const [doctors] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.user_id,
        d.clinic_id,
        d.branch_id,
        d.reg_no,
        d.designation,
        u.full_name,
        u.email,
        u.phone_number,
        u.profile AS profile_photo,
        c.clinic_name,
        c.clinic_city,
        c.clinic_state,
        c.clinic_country,
        COUNT(a.id) AS total_appointments,
        COUNT(DISTINCT a.user_id) AS distinct_patients
      FROM doctors d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN clinics c ON c.id = d.clinic_id
      LEFT JOIN appointments a ON a.doctor_id = d.id
        AND a.status IN (1, 4)
        AND a.branch_id IN (?)
        ${startDate && endDate
        ? `
          AND (
            (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
            OR
            (a.status = 4 AND EXISTS (
              SELECT 1 FROM (
                SELECT ar.appointment_id, ar.status, ar.rescheduled_date
                FROM appointments_reschedule ar
                WHERE ar.status = 1
                ORDER BY ar.id DESC
              ) latest_ar
              WHERE latest_ar.appointment_id = a.id
                AND latest_ar.rescheduled_date BETWEEN ? AND ?
              LIMIT 1
            ))
          )
        `
        : ""
      }
      WHERE d.clinic_id IN (?)
      GROUP BY d.id
      ORDER BY total_appointments DESC
    `,
      queryParams
    );

    if (!doctors.length) {
      return res
        .status(404)
        .json({ success: false, message: "No doctor reports found" });
    }

    // Create Excel file
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Doctor Reports");

    worksheet.columns = [
      { header: "Doctor Name", key: "name", width: 25 },
      { header: "Clinic Name", key: "clinic_name", width: 25 },
      { header: "Total Appointments", key: "total", width: 20 },
      { header: "Distinct Patients", key: "patients", width: 20 },
      { header: "Avg per Appointment", key: "avgperamount", width: 20 },
    ];

    doctors.forEach((doc) => {
      worksheet.addRow({
        name: doc.full_name,
        clinic_name: doc.clinic_name,
        total: doc.total_appointments,
        patients: doc.distinct_patients,
        avgperamount:
          doc.total_appointments > 0
            ? (doc.distinct_patients / doc.total_appointments).toFixed(2)
            : "0.00",
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=doctor_reports_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error:", error);
    // res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const sendDoctorsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    let startDate, endDate;
    const today = new Date();
    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "this_month":
            startDate = new Date(today.getUTCFullYear(), today.getUTCMonth(), 1);
            endDate = new Date(today.getUTCFullYear(), today.getUTCMonth() + 1, 0);
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;

          default:
            return res.status(400).json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }


    let clinicCondition = "WHERE c.delete_status=0 AND c.status!=3 ";
    const clinicParams = [];
    if (clinic_id) { clinicCondition += " AND c.id=?"; clinicParams.push(clinic_id); }
    if (state) { clinicCondition += " AND c.clinic_state=?"; clinicParams.push(state); }
    if (city) { clinicCondition += " AND c.clinic_city=?"; clinicParams.push(city); }
    if (status !== undefined && status !== "") { clinicCondition += " AND c.status=?"; clinicParams.push(Number(status)); }

    const [clinics] = await db.query(`SELECT c.id FROM clinics c ${clinicCondition}`, clinicParams);
    if (!clinics.length) return res.status(404).json({ message: "No clinics found" });
    const clinicIds = clinics.map(c => c.id);


    const queryParams = [clinicIds];
    if (startDate && endDate) queryParams.push(startDate, endDate, startDate, endDate);
    queryParams.push(clinicIds);

    const [doctors] = await db.query(`
      SELECT 
        d.id AS doctor_id, u.full_name, c.clinic_name,
        COUNT(a.id) AS total_appointments,
        COUNT(DISTINCT a.user_id) AS distinct_patients
      FROM doctors d
      LEFT JOIN users u ON u.id = d.user_id
      LEFT JOIN clinics c ON c.id = d.clinic_id
      LEFT JOIN appointments a ON a.doctor_id = d.id
        AND a.status IN (1,4)
        AND a.branch_id IN (?)
        ${startDate && endDate ? `
        AND (
          (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
          OR
          (a.status = 4 AND EXISTS (
            SELECT 1 FROM appointments_reschedule ar
            WHERE ar.appointment_id = a.id AND ar.status=1
            AND ar.rescheduled_date BETWEEN ? AND ?
            LIMIT 1
          ))
        )
      ` : ""}
      WHERE d.clinic_id IN (?)
      GROUP BY d.id
      ORDER BY total_appointments DESC
    `, queryParams);

    if (!doctors.length) return res.status(404).json({ message: "No doctor reports found" });


    const doc = new PDFDocument({ margin: 40, size: "A4" });
    let buffers = [];
    doc.on("data", buffers.push.bind(buffers));
    doc.on("end", async () => {
      const pdfData = Buffer.concat(buffers);
      await sendEmail({
        to: email,
        subject: "Doctors Report",
        htmlContent: `<p>Hello,</p><p>Please find attached the <strong>Doctors Report</strong>.</p>
        <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
        
      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>`,
        attachments: [{ name: "doctors_report.pdf", content: pdfData.toString("base64") }],
      });
      return res.json({ success: true, message: "Report sent successfully" });
    });

    doc.fontSize(14).text("Doctors Report", { align: "center" });
    doc.moveDown();
    let sno = 1;

    const headers = ["S.No", "Doctor Name", "Clinic Name", "Total Appointments", "Distinct Patients"];
    const colWidths = [30, 150, 150, 80, 120];
    const cellPadding = 4;
    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const tableMargin = 20;
    const tableWidth = pageWidth - 2 * tableMargin;
    const startX = doc.page.margins.left + tableMargin;

    const totalColWidth = colWidths.reduce((a, b) => a + b, 0);
    const scaledColWidths = colWidths.map(w => w / totalColWidth * tableWidth);

    let yPos = doc.y;



    doc.fontSize(9).fillColor("black").font("Helvetica-Bold");

    // Calculate header cell heights
    const headerCellHeights = headers.map((header, i) =>
      doc.heightOfString(header, {
        width: scaledColWidths[i] - 2 * cellPadding,
        align: "center"
      }) + 2 * cellPadding
    );
    const headerHeight = Math.max(...headerCellHeights);

    // Draw header background
    doc.rect(startX, yPos, tableWidth, headerHeight).fill("#f0f0f0").stroke();

    // Write header text
    let xPos = startX;
    headers.forEach((header, i) => {
      doc.fillColor("black").text(header, xPos + cellPadding, yPos + cellPadding, {
        width: scaledColWidths[i] - 2 * cellPadding,
        align: "center"
      });
      xPos += scaledColWidths[i];
    });

    yPos += headerHeight;


    let totalAppointments = 0, totalPatients = 0;
    doc.font("Helvetica").fontSize(8);
    doctors.forEach(docItem => {
      const row = [
        sno++,
        docItem.full_name || "",
        docItem.clinic_name || "",
        docItem.total_appointments || 0,
        docItem.distinct_patients || 0,

      ];

      totalAppointments += row[3];
      totalPatients += row[4];

      const cellHeights = row.map((cell, i) => doc.heightOfString(String(cell), { width: scaledColWidths[i] - 2 * cellPadding, align: "center" }) + 2 * cellPadding);
      const rowHeight = Math.max(...cellHeights);

      if (yPos + rowHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        yPos = doc.page.margins.top;
      }

      xPos = startX;
      row.forEach((cell, i) => {
        doc.rect(xPos, yPos, scaledColWidths[i], rowHeight).stroke();
        doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, { width: scaledColWidths[i] - 2 * cellPadding, align: "center" });
        xPos += scaledColWidths[i];
      });
      yPos += rowHeight;
    });


    const totalsRow = ["", "TOTAL", "", totalAppointments, totalPatients];
    doc.font("Helvetica-Bold").fontSize(9);
    xPos = startX;
    const totalRowHeight = 18;
    totalsRow.forEach((cell, i) => {
      doc.rect(xPos, yPos, scaledColWidths[i], totalRowHeight).stroke();
      doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, { width: scaledColWidths[i] - 2 * cellPadding, align: "center" });
      xPos += scaledColWidths[i];
    });

    doc.end();

  } catch (error) {
    console.error("Doctors Report Export error:", error);
    // res.status(500).json({ message: "Export failed" });
    next(error);
  }
};




const getTreatmentReports = async (req, res, next) => {
  try {
    const {
      clinic_id,
      country,
      state,
      city,
      status,
      date_range,
      offset = 1,
      limit = 10,
    } = req.body;

    const offsett = (parseInt(offset) - 1) * limit;


    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "this_month":
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;

          default:
            return res.status(400).json({ message: "Invalid date_range" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let whereClauses = [`ut.delete_status = 0`, `ut.type = 1`, `ut.bill_generated_status = 1`];
    const queryParams = [];
    if (country) {
      whereClauses.push(`c.clinic_country=?`);
      queryParams.push(country);
    }
    if (clinic_id) {
      whereClauses.push(`ut.branch_id = ?`);
      queryParams.push(clinic_id);
    }
    if (state) {
      whereClauses.push(`c.clinic_state = ?`);
      queryParams.push(state);
    }
    if (city) {
      whereClauses.push(`c.clinic_city = ?`);
      queryParams.push(city);
    }
    if (startDate && endDate) {
      whereClauses.push(`DATE(ut.created_at) BETWEEN ? AND ?`);
      queryParams.push(startDate, endDate);
    }
    if (status !== undefined && status !== "") {
      whereClauses.push(`c.status = ?`);
      queryParams.push(Number(status));
    }

    const whereCondition = ` AND ${whereClauses.join(" AND ")}`;

    const sql = `
      (
        SELECT 
          tt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN treatment_types tt ON ctt.main_catalog_id = tt.id
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NOT NULL ${whereCondition}
        GROUP BY ctt.main_catalog_id, tt.treatment_name
      )
      UNION ALL
      (
        SELECT 
          ctt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NULL ${whereCondition}
        GROUP BY ut.treatment_type, ctt.treatment_name
      )
      ORDER BY treatment_done_count DESC
      LIMIT ? OFFSET ?;
    `;

    const [treatmentCounts] = await db.query(sql, [...queryParams, ...queryParams, limit, offsett]);

    treatmentCounts.forEach(item => {
      if (item.total_amount) {
        item.average_price = (item.total_amount / item.treatment_done_count).toFixed(2);
      }
    });


    const totalSql = `
  SELECT COUNT(*) AS total_count
  FROM (
    (
      SELECT ctt.main_catalog_id
      FROM user_treatments ut
      JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
      JOIN treatment_types tt ON ctt.main_catalog_id = tt.id
      JOIN clinics c ON c.id = ut.branch_id
      WHERE ctt.main_catalog_id IS NOT NULL ${whereCondition}
      GROUP BY ctt.main_catalog_id, tt.treatment_name
    )
    UNION ALL
    (
      SELECT ctt.id
      FROM user_treatments ut
      JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
      JOIN clinics c ON c.id = ut.branch_id
      WHERE ctt.main_catalog_id IS NULL ${whereCondition}
      GROUP BY ut.treatment_type, ctt.treatment_name
    )
  ) AS combined;
`;

    const [totalResult] = await db.query(totalSql, [...queryParams, ...queryParams]);
    const totalRecords = totalResult[0]?.total_count || 0;
    const page_count = Math.ceil(totalRecords / limit);


    return res.status(200).json({
      success: true,
      message: "Data fetched successfully",
      page_count,
      treatment_counts: treatmentCounts,
    });
  } catch (error) {
    console.error("Error fetching treatment counts:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const exportTreatmentReports = async (req, res, next) => {
  try {
    const {
      clinic_id,
      state,
      city,
      country,
      status,
      date_range,
    } = req.body;


    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "next_week": {
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;

          default:
            return res.status(400).json({ message: "Invalid date_range" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let whereClauses = [`ut.delete_status = 0`, `ut.type = 1`, `ut.bill_generated_status = 1`];
    const queryParams = [];

    if (clinic_id) {
      whereClauses.push(`ut.branch_id = ?`);
      queryParams.push(clinic_id);
    }
    if (country) {
      whereClauses.push(`c.clinic_country = ?`);
      queryParams.push(country);
    }
    if (state) {
      whereClauses.push(`c.clinic_state = ?`);
      queryParams.push(state);
    }
    if (city) {
      whereClauses.push(`c.clinic_city = ?`);
      queryParams.push(city);
    }
    if (startDate && endDate) {
      whereClauses.push(`DATE(ut.created_at) BETWEEN ? AND ?`);
      queryParams.push(startDate, endDate);
    }
    if (status !== undefined && status !== "") {
      whereClauses.push(`c.status = ?`);
      queryParams.push(Number(status));
    }

    const whereCondition = ` AND ${whereClauses.join(" AND ")}`;

    const sql = `
      (
        SELECT 
          tt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN treatment_types tt ON ctt.main_catalog_id = tt.id
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NOT NULL ${whereCondition}
        GROUP BY ctt.main_catalog_id, tt.treatment_name
      )
      UNION ALL
      (
        SELECT 
          ctt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NULL ${whereCondition}
        GROUP BY ut.treatment_type, ctt.treatment_name
      )
      ORDER BY treatment_done_count DESC
    `;

    const [treatmentCounts] = await db.query(sql, [...queryParams, ...queryParams]);

    treatmentCounts.forEach(item => {
      if (item.total_amount) {
        item.average_price = (item.total_amount / item.treatment_done_count).toFixed(2);
      }
    });
    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Treatment Report");
    let sno = 1;
    worksheet.columns = [
      { header: "S.No", key: "sno", width: 10 },
      { header: "Treatment Name", key: "treatment_name", width: 30 },
      {
        header: "Treatment Done Count",
        key: "treatment_done_count",
        width: 25,
      },
      { header: "Avg/Treatment", key: "average_price", width: 20 },
    ];

    treatmentCounts.forEach((row) => {
      row.sno = sno++;
      worksheet.addRow(row);
    });

    // Set response headers
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      "attachment; filename=treatment_report.xlsx"
    );

    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Error exporting treatment reports to Excel:", error);

    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const sendTreatmentReports = async (req, res, next) => {
  try {
    const {
      clinic_id,
      state,
      city,
      status,
      date_range,
      email
    } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });
    let startDate, endDate;
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "this_month":
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          default:
            return res.status(400).json({ message: "Invalid date_range" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }


    let whereClauses = [`ut.delete_status = 0`, `ut.type = 1`, `ut.bill_generated_status = 1`];
    const queryParams = [];

    if (clinic_id) {
      whereClauses.push(`ut.branch_id = ?`);
      queryParams.push(clinic_id);
    }
    if (state) {
      whereClauses.push(`c.clinic_state = ?`);
      queryParams.push(state);
    }
    if (city) {
      whereClauses.push(`c.clinic_city = ?`);
      queryParams.push(city);
    }
    if (startDate && endDate) {
      whereClauses.push(`DATE(ut.created_at) BETWEEN ? AND ?`);
      queryParams.push(startDate, endDate);
    }
    if (status !== undefined && status !== "") {
      whereClauses.push(`c.status = ?`);
      queryParams.push(Number(status));
    }

    const whereCondition = ` AND ${whereClauses.join(" AND ")}`;

    const sql = `
      (
        SELECT 
          tt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN treatment_types tt ON ctt.main_catalog_id = tt.id
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NOT NULL ${whereCondition}
        GROUP BY ctt.main_catalog_id, tt.treatment_name
      )
      UNION ALL
      (
        SELECT 
          ctt.treatment_name,
          COUNT(*) AS treatment_done_count,
          SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN clinics c ON c.id = ut.branch_id
        WHERE ctt.main_catalog_id IS NULL ${whereCondition}
        GROUP BY ut.treatment_type, ctt.treatment_name
      )
      ORDER BY treatment_done_count DESC
    `;

    const [treatments] = await db.query(sql, [...queryParams, ...queryParams]);

    treatments.forEach(item => {
      if (item.total_amount) {
        item.average_price = (item.total_amount / item.treatment_done_count).toFixed(2);
      }
    });

    const doc = new PDFDocument({ margin: 40, size: "A4" });
    let buffers = [];
    doc.on("data", buffers.push.bind(buffers));
    doc.on("end", async () => {
      const pdfData = Buffer.concat(buffers);
      await sendEmail({
        to: email,
        subject: "Treatment Report",
        htmlContent: `<p>Hello,</p><p>Please find attached the <strong>Treatment Report</strong>.</p>
        <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
       
      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>`,
        attachments: [
          { name: "treatment_report.pdf", content: pdfData.toString("base64") },
        ],
      });
      return res.json({ success: true, message: "Report sent successfully" });
    });

    doc.fontSize(14).text("Treatment Report", { align: "center" });
    doc.moveDown();
    let sno = 0;
    const headers = ["S.No", "Treatment Name", "Done Count", "Total Amount", "Average Price"];
    const colWidths = [30, 160, 60, 60, 60];
    const cellPadding = 4;
    const pageWidth =
      doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const tableMargin = 20;
    const tableWidth = pageWidth - 2 * tableMargin;
    const startX = doc.page.margins.left + tableMargin;

    const totalColWidth = colWidths.reduce((a, b) => a + b, 0);
    const scaledColWidths = colWidths.map(
      (w) => (w / totalColWidth) * tableWidth
    );

    let yPos = doc.y;

    doc.fontSize(10).fillColor("black").font("Helvetica-Bold");
    const headerCellHeights = headers.map(
      (header, i) =>
        doc.heightOfString(header, {
          width: scaledColWidths[i] - 2 * cellPadding,
          align: "center",
        }) + 2 * cellPadding
    );
    const headerHeight = Math.max(...headerCellHeights);
    doc.rect(startX, yPos, tableWidth, headerHeight).fill("#f0f0f0").stroke();

    let xPos = startX;
    headers.forEach((header, i) => {
      doc
        .fillColor("black")
        .text(header, xPos + cellPadding, yPos + cellPadding, {
          width: scaledColWidths[i] - 2 * cellPadding,
          align: "center",
        });
      xPos += scaledColWidths[i];
    });
    yPos += headerHeight;

    let totalCount = 0;
    let total_price = 0;

    doc.font("Helvetica").fontSize(10);
    treatments.forEach((row) => {
      sno += 1;
      const values = [
        sno,
        row.treatment_name || "",
        row.treatment_done_count || 0,
        row.total_amount || 0,
        row.average_price || 0
      ];

      totalCount += row.treatment_done_count;
      total_price += Number(row.total_amount);
      const cellHeights = values.map(
        (cell, i) =>
          doc.heightOfString(String(cell), {
            width: scaledColWidths[i] - 2 * cellPadding,
            align: "center",
          }) + 2 * cellPadding
      );
      const rowHeight = Math.max(...cellHeights);

      if (yPos + rowHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        yPos = doc.page.margins.top;
      }

      xPos = startX;
      values.forEach((cell, i) => {
        doc.rect(xPos, yPos, scaledColWidths[i], rowHeight).stroke();
        doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, {
          width: scaledColWidths[i] - 2 * cellPadding,
          align: "center",
        });
        xPos += scaledColWidths[i];
      });
      yPos += rowHeight;
    });

    const totalsRow = ["", "TOTAL", totalCount, total_price, ""];
    doc.font("Helvetica-Bold").fontSize(10);
    xPos = startX;
    const totalRowHeight = 18;
    totalsRow.forEach((cell, i) => {
      doc.rect(xPos, yPos, scaledColWidths[i], totalRowHeight).stroke();
      doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, {
        width: scaledColWidths[i] - 2 * cellPadding,
        align: "center",
      });
      xPos += scaledColWidths[i];
    });

    doc.end();
  } catch (error) {
    console.error("Error exporting treatment reports to PDF:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const getMainClinicsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, offset = 1, limit = 10, country, state, city } = req.body;

    const offsett = (parseInt(offset) - 1) * limit;

    let clinicCondition = "WHERE  c.delete_status=0 AND c.status!=3 ";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }

    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }
    if (country) {
      clinicCondition += " AND c.clinic_country = ?";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state = ?";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city = ?";
      clinicParams.push(city);
    }

    const [clinics] = await db.query(
      `
      SELECT c.id,c.clinic_name,
       c.clinic_id AS group_clinic_id,c.status,
        c.branch_id,u.id AS user_id,u.full_name,
        u.gender,u.email,u.phone_number,u.status,c.status
      FROM clinics c
      JOIN clinics mc ON c.clinic_id = mc.branch_id
       LEFT JOIN users u ON mc.user_id=u.id AND u.status=0 AND u.delete_status=0
      ${clinicCondition}
      ORDER BY c.created_at DESC
      LIMIT ? OFFSET ?
    `,
      [...clinicParams, limit, offsett]
    );
    //console.log(clinics);
    if (!clinics.length) {
      return res
        .status(200)
        .json({ success: true, message: "No clinics found" });
    }
    const [[recordcount]] = await db.query(
      `
      SELECT COUNT(c.id) AS record_count
      FROM clinics c
       LEFT JOIN users u ON u.id=c.user_id
      ${clinicCondition}
    `,
      [...clinicParams]
    );

    const clinicIds = clinics.map((c) => c.id);

    let startDate, endDate;
    const statsParams = [];

    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let dateCondition = "";
    if (startDate && endDate) {
      dateCondition = `
        AND (
          (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
          OR
          (a.status = 4 AND EXISTS (
            SELECT 1 FROM (
              SELECT ar.appointment_id, ar.status, ar.rescheduled_date
              FROM appointments_reschedule ar
              WHERE ar.status = 1
              ORDER BY ar.id DESC
            ) latest_ar
            WHERE latest_ar.appointment_id = a.id
              AND latest_ar.rescheduled_date BETWEEN ? AND ?
            LIMIT 1
          ))
        )
      `;
      statsParams.push(startDate, endDate, startDate, endDate);
    }

    statsParams.push(clinicIds);

    const [stats] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients,
        COUNT(a.id) AS total_completed_appointments
      FROM clinics c
     
      LEFT JOIN appointments a ON a.branch_id = c.id
        AND (
          a.status = 1
          OR a.status = 4
        )
        ${dateCondition}
      WHERE c.id IN (?)
      GROUP BY c.id
    `,
      statsParams
    );

    const formattedClinics = await Promise.all(clinics.map(async (clinic) => {
      const clinicStats =
        stats.find((stat) => stat.clinic_id === clinic.id) || {};
      const [[getbill]] = await db.query(`SELECT COUNT( appointment_id) AS count_apt,
                                             SUM(total_amount) AS total_revenue,
                                             CASE 
                                              WHEN COUNT(DISTINCT appointment_id) > 0 THEN 
                                                SUM(total_amount)/COUNT(DISTINCT appointment_id)
                                              ELSE 0
                                            END AS avg_apt
                                              FROM bills WHERE clinic_id=? AND item_type="treatment" `, [clinic.id]);
      //    console.log(getbill)
      return {
        clinic_id: clinic.id,
        clinic_name: clinic.clinic_name,
        group_clinic_id: clinic.group_clinic_id,
        branch_id: clinic.branch_id,
        status: clinic.status,
        user: {
          user_id: clinic.user_id,
          user_name: clinic.full_name,
          email: clinic.email,
          phone_number: clinic.phone_number,
          gender: clinic.gender,
          status: clinic.status,
        },
        total_distinct_patients: clinicStats.total_distinct_patients || 0,
        total_completed_appointments:
          clinicStats.total_completed_appointments || 0,
        total_revenue: Number(getbill?.total_revenue || 0).toFixed(2),
        average_per_appointment: Number(getbill?.avg_apt || 0).toFixed(2),
      };
    }));

    return res
      .status(200)
      .json({
        success: true,
        message: "data feteched successfully",
        page_count: recordcount ? recordcount.record_count
          ? Math.ceil(recordcount.record_count / limit)
          : 0 : 0,
        clinics: formattedClinics,
      });
  } catch (error) {
    console.error("Error fetching main clinics report:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const exportMainClinicsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, country } = req.body;

    let clinicCondition = "WHERE  c.delete_status = 0 AND c.status!=3  ";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country=? ";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=? ";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=? ";
      clinicParams.push(city);
    }

    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT 
        c.id, c.clinic_name, c.clinic_id AS group_clinic_id,
        c.branch_id, c.status,
        u.id AS user_id, u.full_name, u.gender, u.email,
        u.phone_number, u.status AS user_status
      FROM clinics c
      JOIN clinics mc ON c.clinic_id = mc.branch_id
       LEFT JOIN users u ON mc.user_id=u.id AND u.status=0 AND u.delete_status=0
      ${clinicCondition}
    `,
      clinicParams
    );

    if (!clinics.length) {
      return res
        .status(404)
        .json({ success: false, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);

    let startDate, endDate;
    const statsParams = [];

    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let dateCondition = "";
    if (startDate && endDate) {
      dateCondition = `
        AND (
          (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
          OR
          (a.status = 4 AND EXISTS (
            SELECT 1 FROM (
              SELECT ar.appointment_id, ar.status, ar.rescheduled_date
              FROM appointments_reschedule ar
              WHERE ar.status = 1
              ORDER BY ar.id DESC
            ) latest_ar
            WHERE latest_ar.appointment_id = a.id
              AND latest_ar.rescheduled_date BETWEEN ? AND ?
            LIMIT 1
          ))
        )
      `;
      statsParams.push(startDate, endDate, startDate, endDate);
    }

    statsParams.push(clinicIds);

    const [stats] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients,
        COUNT(a.id) AS total_completed_appointments
      FROM clinics c
      LEFT JOIN appointments a ON a.clinic_id = c.id
        AND (a.status = 1 OR a.status = 4)
        ${dateCondition}
      WHERE c.id IN (?)
      GROUP BY c.id
    `,
      statsParams
    );

    const enrichedData = await Promise.all(clinics.map(async (clinic) => {
      const clinicStats =
        stats.find((stat) => stat.clinic_id === clinic.id) || {};
      const [[getbill]] = await db.query(
        `SELECT 
          COUNT(appointment_id) AS count_apt,
          SUM(total_amount) AS total_revenue,
          CASE 
            WHEN COUNT(DISTINCT appointment_id) > 0 THEN 
              SUM(total_amount)/COUNT(DISTINCT appointment_id)
            ELSE 0
          END AS avg_apt
       FROM bills 
       WHERE clinic_id=? AND item_type="treatment"`,
        [clinic.id]
      );
      return {
        clinic_id: clinic.id,
        clinic_name: clinic.clinic_name,
        group_clinic_id: clinic.group_clinic_id,
        branch_id: clinic.branch_id,
        clinic_status: clinic.status,
        user_id: clinic.user_id,
        full_name: clinic.full_name,
        gender: clinic.gender,
        email: clinic.email,
        phone_number: clinic.phone_number,
        user_status: clinic.user_status,
        total_completed_appointments:
          clinicStats.total_completed_appointments || 0,
        total_distinct_patients: clinicStats.total_distinct_patients || 0,
        total_revenue: Number(getbill?.total_revenue || 0).toFixed(2),
        average_per_appointment: Number(getbill?.avg_apt || 0).toFixed(2),
      };
    }));

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Main Clinics Report");

    worksheet.columns = [
      { header: "Clinic Name", key: "clinic_name", width: 30 },
      { header: "Group Clinic ID", key: "group_clinic_id", width: 20 },
      { header: "Clinic Status", key: "clinic_status", width: 15 },
      { header: "User Name", key: "full_name", width: 25 },
      { header: "Email", key: "email", width: 30 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "Gender", key: "gender", width: 10 },
      { header: "User Status", key: "user_status", width: 15 },
      {
        header: "Completed Appointments",
        key: "total_completed_appointments",
        width: 25,
      },
      {
        header: "Distinct Patients",
        key: "total_distinct_patients",
        width: 20,
      },
      {
        header: "Total Revenue",
        key: "total_revenue",
        width: 20,
      },
      {
        header: "Avg Per Appointment",
        key: "average_per_appointment",
        width: 20,
      },
    ];

    enrichedData.forEach((row) => worksheet.addRow(row));

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=main_clinics_report_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const sendMainClinicsReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, state, city, email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    let clinicCondition = "WHERE c.delete_status = 0 AND c.status!=3 ";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state=?";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city=?";
      clinicParams.push(city);
    }
    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT 
        c.id, c.clinic_name, c.branch_id AS clinic_id,
        c.branch_id, c.status,c.email,
        c.mobile_number as phone_number
      FROM clinics c
      ${clinicCondition}
    `,
      clinicParams
    );

    if (!clinics.length) {
      return res.status(200).json({ success: false, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);

    let startDate, endDate;
    const statsParams = [];
    if (date_range) {
      const today = new Date();

      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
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
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    let dateCondition = "";
    if (startDate && endDate) {
      dateCondition = `
        AND (
          (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
          OR
          (a.status = 4 AND EXISTS (
            SELECT 1 FROM (
              SELECT ar.appointment_id, ar.status, ar.rescheduled_date
              FROM appointments_reschedule ar
              WHERE ar.status = 1
              ORDER BY ar.id DESC
            ) latest_ar
            WHERE latest_ar.appointment_id = a.id
              AND latest_ar.rescheduled_date BETWEEN ? AND ?
            LIMIT 1
          ))
        )
      `;
      statsParams.push(startDate, endDate, startDate, endDate);
    }

    statsParams.push(clinicIds);

    const [stats] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients,
        COUNT(a.id) AS total_completed_appointments
      FROM clinics c
      LEFT JOIN appointments a ON a.clinic_id = c.id
        AND (a.status = 1 OR a.status = 4)
        ${dateCondition}
      WHERE c.id IN (?)
      GROUP BY c.id
    `,
      statsParams
    );
    // console.log(clinics)
    const enrichedData = await Promise.all(clinics.map(async (clinic) => {
      const clinicStats = stats.find((s) => s.clinic_id === clinic.id) || {};
      const [[getbill]] = await db.query(
        `SELECT 
          COUNT(DISTINCT appointment_id) AS count_apt,
          SUM(total_amount) AS total_revenue,
          CASE 
            WHEN COUNT(DISTINCT appointment_id) > 0 THEN 
              SUM(total_amount)/COUNT(DISTINCT appointment_id)
            ELSE 0
          END AS avg_apt
       FROM bills 
       WHERE clinic_id=? AND item_type="treatment"`,
        [clinic.id]
      );
      return {
        clinic_name: clinic.clinic_name,
        group_clinic_id: clinic.clinic_id,
        clinic_status: clinic.status,
        email: clinic.email || "-",
        phone_number: clinic.phone_number || "-",
        total_completed_appointments: clinicStats.total_completed_appointments || 0,
        total_distinct_patients: clinicStats.total_distinct_patients || 0,
        total_revenue: Number(getbill?.total_revenue || 0).toFixed(2),
        average_per_appointment: Number(getbill?.avg_apt || 0).toFixed(2),
      };
    }));
    // console.log(enrichedData);
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    let buffers = [];
    doc.on("data", buffers.push.bind(buffers));
    doc.on("end", async () => {
      const pdfData = Buffer.concat(buffers);
      await sendEmail({
        to: email,
        subject: "Main Clinics Report",
        htmlContent: `<p>Hello,</p><p>Please find attached the <strong>Main Clinics Report</strong>.</p>
        <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

        <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>`,
        attachments: [{ name: "main_clinics_report.pdf", content: pdfData.toString("base64") }],
      });
      return res.json({ success: true, message: "Report sent successfully" });
    });


    doc.fontSize(14).text("Main Clinics Report", { align: "center" });
    doc.moveDown();
    let sno = 1;

    const headers = [
      "S.No",
      "Clinic Name",
      // "Clinic ID",
      "Status",
      "Email",
      "Phone",
      "Completed Appointments",
      "Patients",
      "Total Revenue(Rs.)",
      "Avg Per Appointment"
    ];
    const colWidths = [35, 105,
      // 55,
      50, 100, 65, 75, 65, 70, 65];
    const cellPadding = 4;

    const pageWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right;
    const tableMargin = 20;
    const tableWidth = pageWidth - 2 * tableMargin;
    const startX = doc.page.margins.left + tableMargin;

    const totalColWidth = colWidths.reduce((a, b) => a + b, 0);
    const scaledColWidths = colWidths.map((w) => (w / totalColWidth) * tableWidth);

    let yPos = doc.y;


    // const headerHeight = Math.max(
    //   ...headers.map((h, i) =>
    //     doc.heightOfString(h, {
    //       width: scaledColWidths[i] - 2 * cellPadding,
    //       align: "center",
    //     })
    //   )
    // ) + cellPadding;
    const headerHeight = 22;
    doc.save();
    doc.rect(startX, yPos, tableWidth, headerHeight).fill("#f0f0f0").stroke();
    doc.restore();

    doc.fillColor("black").font("Helvetica-Bold").fontSize(7);


    let xPos = startX;
    headers.forEach((h, i) => {
      doc.text(h, xPos + cellPadding, yPos + cellPadding, {
        width: scaledColWidths[i] - 2 * cellPadding,
        align: "center",
      });
      xPos += scaledColWidths[i];
    });
    yPos += headerHeight;



    doc.font("Helvetica").fontSize(6);
    enrichedData.forEach((row) => {
      const values = [
        sno++,
        row.clinic_name,
        // row.group_clinic_id,
        row.clinic_status === 0 ? "ACTIVE" : row.clinic_status === 1 ? "INACTIVE" : "PENDING",
        row.email,
        row.phone_number,
        row.total_completed_appointments,
        row.total_distinct_patients,
        row.total_revenue,
        row.average_per_appointment,
      ];

      const cellHeights = values.map((cell, i) =>
        doc.heightOfString(String(cell), { width: scaledColWidths[i] - 2 * cellPadding, align: "center" })
      );
      const rowHeight = Math.max(...cellHeights) + 2 * cellPadding;

      if (yPos + rowHeight > doc.page.height - doc.page.margins.bottom) {
        doc.addPage();
        yPos = doc.page.margins.top;
      }

      xPos = startX;
      values.forEach((cell, i) => {
        doc.rect(xPos, yPos, scaledColWidths[i], rowHeight).stroke();
        doc.text(String(cell), xPos + cellPadding, yPos + cellPadding, {
          width: scaledColWidths[i] - 2 * cellPadding,
          align: "center",
        });
        xPos += scaledColWidths[i];
      });
      yPos += rowHeight;
    });

    doc.end();
  } catch (error) {
    console.error("Error exporting main clinics report:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const exportCombinedDoctorAppointmentReport = async (req, res, next) => {
  try {
    const { clinic_id, status, date_range, country, state, city } = req.body;

    // Handle date range
    let startDate, endDate;
    const today = new Date();

    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week":
            const day = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "next_week":
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          case "this_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
            startDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            endDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res.status(400).json({ message: "Invalid date_range" });
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    // Prepare clinic list
    let clinicCondition =
      "WHERE c.clinic_id = c.branch_id AND c.delete_status=0 AND c.status!=3 ";
    const clinicParams = [];

    if (clinic_id) {
      clinicCondition += " AND c.id = ?";
      clinicParams.push(clinic_id);
    }
    if (country) {
      clinicCondition += " AND c.clinic_country = ?";
      clinicParams.push(country);
    }
    if (state) {
      clinicCondition += " AND c.clinic_state = ?";
      clinicParams.push(state);
    }
    if (city) {
      clinicCondition += " AND c.clinic_city = ?";
      clinicParams.push(city);
    }
    if (status !== undefined && status !== "") {
      clinicCondition += " AND c.status = ?";
      clinicParams.push(Number(status));
    }

    const [clinics] = await db.query(
      `
      SELECT c.id, c.clinic_name, c.clinic_city, c.clinic_state, c.clinic_country,
             u.id AS user_id, u.full_name, u.gender, u.email, u.phone_number, u.status AS user_status
      FROM clinics c
      LEFT JOIN users u ON u.id = c.user_id
      ${clinicCondition}
    `,
      clinicParams
    );

    if (!clinics.length) {
      return res
        .status(404)
        .json({ success: false, message: "No clinics found" });
    }

    const clinicIds = clinics.map((c) => c.id);

    // Get branch IDs for treatment report
    let branchIds = clinicIds;
    if (clinic_id) {
      const [[clinic]] = await db.query(
        `SELECT clinic_id FROM clinics WHERE id = ? AND delete_status=0`,
        [clinic_id]
      );
      if (clinic) {
        let branchQuery = `SELECT id FROM clinics WHERE clinic_id = ? AND delete_status=0`;
        let branchParams = [clinic.clinic_id];
        if (status !== undefined && status !== "") {
          branchQuery += ` AND status = ?`;
          branchParams.push(Number(status));
        }
        const [branches] = await db.query(branchQuery, branchParams);
        branchIds = branches.map((b) => b.id);
      }
    }

    // Appointment stats
    const appointmentQueryParams = [clinicIds];
    let dateFilter = "";
    if (startDate && endDate) {
      dateFilter = `
        AND (
          CASE
            WHEN a.status = 2 AND ar.status IN (0,1) THEN ar.rescheduled_date
            ELSE a.appointment_date
          END
        ) BETWEEN ? AND ?
      `;
      appointmentQueryParams.push(startDate, endDate);
    }

    const [appointmentsRaw] = await db.query(
      `
      SELECT 
        a.clinic_id,
        COUNT(*) AS total_appointments,
        SUM(CASE WHEN a.status = 0 OR (a.status = 2 AND ar.status = 0) THEN 1 ELSE 0 END) AS pending_appointments,
        SUM(CASE WHEN a.status IN (1,4) OR (a.status = 2 AND ar.status = 1) THEN 1 ELSE 0 END) AS completed_appointments,
        SUM(CASE WHEN a.status = 5 THEN 1 ELSE 0 END) AS cancelled_appointments
      FROM appointments a
      LEFT JOIN appointments_reschedule ar ON ar.id = (
        SELECT ar2.id FROM appointments_reschedule ar2
        WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
        ORDER BY ar2.id DESC LIMIT 1
      )
      WHERE a.clinic_id IN (?)
      ${dateFilter}
      GROUP BY a.clinic_id
    `,
      appointmentQueryParams
    );

    const appointmentStatsMap = {};
    appointmentsRaw.forEach((row) => {
      appointmentStatsMap[row.clinic_id] = {
        total: Number(row.total_appointments),
        pending: Number(row.pending_appointments),
        completed: Number(row.completed_appointments),
        cancelled: Number(row.cancelled_appointments),
      };
    });

    // Doctor stats
    const doctorParams = [clinicIds];
    if (startDate && endDate)
      doctorParams.push(startDate, endDate, startDate, endDate);
    doctorParams.push(clinicIds);

    const [doctors] = await db.query(
      `
      SELECT 
        d.id AS doctor_id,
        d.user_id,
        d.clinic_id,
        d.reg_no,
        d.designation,
        u.full_name,
        u.email,
        u.phone_number,
        u.profile AS profile_photo,
        c.clinic_name,
        c.clinic_city,
        c.clinic_state,
        c.clinic_country,
        COUNT(a.id) AS total_appointments,
        COUNT(DISTINCT a.user_id) AS distinct_patients
      FROM doctors d
      JOIN users u ON u.id = d.user_id
      JOIN clinics c ON c.id = d.clinic_id
      LEFT JOIN appointments a ON a.doctor_id = d.id
        AND a.status IN (1, 4)
        AND a.clinic_id IN (?)
        ${startDate && endDate
        ? `
          AND (
            (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
            OR
            (a.status = 4 AND EXISTS (
              SELECT 1 FROM (
                SELECT ar.appointment_id, ar.status, ar.rescheduled_date
                FROM appointments_reschedule ar
                WHERE ar.status = 1
                ORDER BY ar.id DESC
              ) latest_ar
              WHERE latest_ar.appointment_id = a.id
                AND latest_ar.rescheduled_date BETWEEN ? AND ?
              LIMIT 1
            ))
          )
        `
        : ""
      }
      WHERE d.clinic_id IN (?)
      GROUP BY d.id
      ORDER BY total_appointments DESC
    `,
      doctorParams
    );

    // Treatment stats
    let whereClauses = [`ut.delete_status = 0`];
    const treatmentParams = [];
    if (branchIds.length > 0) {
      whereClauses.push(`ut.branch_id IN (?)`);
      treatmentParams.push(branchIds);
    }
    if (startDate && endDate) {
      whereClauses.push(`DATE(ut.created_at) BETWEEN ? AND ?`);
      treatmentParams.push(startDate, endDate);
    }
    if (status !== undefined && status !== "") {
      whereClauses.push(`c.status = ?`);
      treatmentParams.push(Number(status));
    }
    const whereCondition = whereClauses.length
      ? `WHERE ${whereClauses.join(" AND ")}`
      : "";

    const [treatmentCounts] = await db.query(
      `
      SELECT 
        ut.treatment_type,
        tt.treatment_name,
        COUNT(*) AS treatment_done_count
      FROM user_treatments ut
      INNER JOIN treatment_types tt ON tt.id = ut.treatment_type
      JOIN clinics c ON c.id = ut.branch_id
      ${whereCondition}
      GROUP BY ut.treatment_type, tt.treatment_name
      ORDER BY treatment_done_count DESC
    `,
      treatmentParams
    );

    // Main clinics stats
    let mainClinicDateCondition = "";
    const mainClinicParams = [];
    if (startDate && endDate) {
      mainClinicDateCondition = `
        AND (
          (a.status = 1 AND a.appointment_date BETWEEN ? AND ?)
          OR
          (a.status = 4 AND EXISTS (
            SELECT 1 FROM (
              SELECT ar.appointment_id, ar.status, ar.rescheduled_date
              FROM appointments_reschedule ar
              WHERE ar.status = 1
              ORDER BY ar.id DESC
            ) latest_ar
            WHERE latest_ar.appointment_id = a.id
              AND latest_ar.rescheduled_date BETWEEN ? AND ?
            LIMIT 1
          ))
        )
      `;
      mainClinicParams.push(startDate, endDate, startDate, endDate);
    }
    mainClinicParams.push(clinicIds);

    const [mainClinicStats] = await db.query(
      `
      SELECT 
        c.id AS clinic_id,
        COUNT(DISTINCT a.user_id) AS total_distinct_patients,
        COUNT(a.id) AS total_completed_appointments
      FROM clinics c
      LEFT JOIN appointments a ON a.clinic_id = c.id
        AND (a.status = 1 OR a.status = 4)
        ${mainClinicDateCondition}
      WHERE c.id IN (?)
      GROUP BY c.id
    `,
      mainClinicParams
    );

    const enrichedClinicData = clinics.map((clinic) => {
      const clinicStats =
        mainClinicStats.find((stat) => stat.clinic_id === clinic.id) || {};
      return {
        clinic_id: clinic.id,
        clinic_name: clinic.clinic_name,
        group_clinic_id: clinic.clinic_id,
        branch_id: clinic.branch_id,
        clinic_status: clinic.status,
        user_id: clinic.user_id,
        full_name: clinic.full_name,
        gender: clinic.gender,
        email: clinic.email,
        phone_number: clinic.phone_number,
        user_status: clinic.user_status,
        total_completed_appointments:
          clinicStats.total_completed_appointments || 0,
        total_distinct_patients: clinicStats.total_distinct_patients || 0,
      };
    });

    // Create Excel workbook
    const workbook = new ExcelJS.Workbook();

    // Doctor Report Sheet
    const doctorSheet = workbook.addWorksheet("Doctor Reports");
    doctorSheet.columns = [
      { header: "Doctor Name", key: "name", width: 25 },
      { header: "Clinic Name", key: "clinic_name", width: 25 },
      { header: "Total Appointments", key: "total", width: 20 },
      { header: "Distinct Patients", key: "patients", width: 20 },
      { header: "Avg per Appointment", key: "avgperamount", width: 20 },
    ];

    doctors.forEach((doc) => {
      doctorSheet.addRow({
        name: doc.full_name,
        clinic_name: doc.clinic_name,
        total: doc.total_appointments,
        patients: doc.distinct_patients,
        avgperamount:
          doc.total_appointments > 0
            ? (doc.distinct_patients / doc.total_appointments).toFixed(2)
            : "0.00",
      });
    });

    // Appointment Report Sheet
    const appointmentSheet = workbook.addWorksheet("Appointment Reports");
    appointmentSheet.columns = [
      { header: "Clinic Name", key: "clinic_name", width: 25 },
      { header: "City", key: "clinic_city", width: 15 },
      { header: "State", key: "clinic_state", width: 15 },
      { header: "Total", key: "total", width: 12 },
      { header: "Pending", key: "pending", width: 12 },
      { header: "Completed", key: "completed", width: 12 },
      { header: "Cancelled", key: "cancelled", width: 12 },
    ];

    clinics.forEach((clinic) => {
      const stats = appointmentStatsMap[clinic.id] || {
        total: 0,
        pending: 0,
        completed: 0,
        cancelled: 0,
      };
      appointmentSheet.addRow({
        clinic_name: clinic.clinic_name,
        clinic_city: clinic.clinic_city,
        clinic_state: clinic.clinic_state,
        total: stats.total,
        pending: stats.pending,
        completed: stats.completed,
        cancelled: stats.cancelled,
      });
    });

    // Treatment Report Sheet
    const treatmentSheet = workbook.addWorksheet("Treatment Report");
    treatmentSheet.columns = [
      { header: "Treatment Type ID", key: "treatment_type", width: 20 },
      { header: "Treatment Name", key: "treatment_name", width: 30 },
      {
        header: "Treatment Done Count",
        key: "treatment_done_count",
        width: 25,
      },
    ];

    treatmentCounts.forEach((row) => {
      treatmentSheet.addRow(row);
    });

    // Main Clinics Report Sheet
    const mainClinicsSheet = workbook.addWorksheet("Main Clinics Report");
    mainClinicsSheet.columns = [
      { header: "Clinic Name", key: "clinic_name", width: 30 },
      { header: "Group Clinic ID", key: "group_clinic_id", width: 20 },
      { header: "Clinic Status", key: "clinic_status", width: 15 },
      { header: "User Name", key: "full_name", width: 25 },
      { header: "Email", key: "email", width: 30 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "Gender", key: "gender", width: 10 },
      { header: "User Status", key: "user_status", width: 15 },
      {
        header: "Completed Appointments",
        key: "total_completed_appointments",
        width: 25,
      },
      {
        header: "Distinct Patients",
        key: "total_distinct_patients",
        width: 20,
      },
    ];

    enrichedClinicData.forEach((row) => mainClinicsSheet.addRow(row));

    // Download Excel
    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=combined_reports_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Combined Report Export Error:", error);
    // res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

// Helper: draw a bordered, auto-height table
function drawTable(doc, headers, rows) {
  const startX = doc.page.margins.left + 10;
  let yPos = doc.y;
  const tableWidth = doc.page.width - doc.page.margins.left - doc.page.margins.right - 20;
  const colCount = headers.length;
  const colWidth = tableWidth / colCount;
  const rowPadding = 6;


  doc.font("Helvetica-Bold").fontSize(10);
  doc.rect(startX, yPos, tableWidth, 22).fill("#f0f0f0").stroke();
  let xPos = startX;
  headers.forEach(header => {
    doc.fillColor("black").text(header, xPos + 4, yPos + rowPadding, { width: colWidth - 8, align: "center" });
    xPos += colWidth;
  });
  yPos += 22;


  doc.font("Helvetica").fontSize(9);
  rows.forEach((row, idx) => {
    const rowTextHeights = row.map(cell =>
      doc.heightOfString(String(cell ?? ""), { width: colWidth - 8, align: "center" }) + rowPadding * 2
    );
    const rowHeight = Math.max(...rowTextHeights, 20);

    // Page break if needed
    if (yPos + rowHeight > doc.page.height - doc.page.margins.bottom) {
      doc.addPage();
      yPos = doc.page.margins.top;
    }

    // Alternate row background color
    if (idx % 2 === 0) {
      doc.rect(startX, yPos, tableWidth, rowHeight).fill("#fafafa").stroke();
    } else {
      doc.rect(startX, yPos, tableWidth, rowHeight).stroke();
    }

    xPos = startX;
    row.forEach(cell => {
      doc.fillColor("black").text(String(cell ?? ""), xPos + 4, yPos + rowPadding, {
        width: colWidth - 8,
        align: "center",
      });
      xPos += colWidth;
    });
    yPos += rowHeight;
  });

  doc.moveDown(2);
  doc.fillColor("black");
}

// Helper: section title
function drawSectionTitle(doc, title) {
  doc.addPage();
  doc.font("Helvetica-Bold").fontSize(14).text(title, { align: "center" });
  doc.moveDown(1.5);
}

// =================== MAIN HANDLER ===================

const sendAllReports = async (req, res, next) => {
  try {
    const { clinic_id, state, city, status, date_range, email } = req.body;
    if (!email) return res.status(400).json({ message: "Email is required" });

    const today = new Date();
    let startDate, endDate;
    if (date_range) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        startDate = endDate = date_range;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        [startDate, endDate] = date_range.split(",");
      } else {
        switch (date_range) {
          case "today":
            startDate = endDate = today.toISOString().split("T")[0];
            break;
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(today);
            startDate.setUTCDate(today.getUTCDate() - day + 1);
            endDate = new Date(startDate);
            endDate.setUTCDate(startDate.getUTCDate() + 6);
            break;
          }
          case "next_week": {
            const nextWeekDay = today.getUTCDay() || 7;
            startDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - nextWeekDay + 8
              )
            );
            endDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                startDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
            startDate = new Date(today.getUTCFullYear(), today.getUTCMonth(), 1);
            endDate = new Date(today.getUTCFullYear(), today.getUTCMonth() + 1, 0);
            break;
          case "last_month":
            startDate = new Date(today.getUTCFullYear(), today.getUTCMonth() - 1, 1);
            endDate = new Date(today.getUTCFullYear(), today.getUTCMonth(), 0);
            break;
        }
        startDate = startDate.toISOString().split("T")[0];
        endDate = endDate.toISOString().split("T")[0];
      }
    }

    // Run all DB queries in parallel
    const [doctors, treatments, clinics, appointments] = await Promise.all([
      db.query(`
        SELECT u.full_name, c.clinic_name, COUNT(a.id) AS total_appointments, COUNT(DISTINCT a.user_id) AS patients
        FROM doctors d
        LEFT JOIN users u ON u.id = d.user_id
        LEFT JOIN clinics c ON c.id = d.clinic_id
        LEFT JOIN appointments a ON a.doctor_id = d.id
        ${clinic_id ? "WHERE d.clinic_id=?" : ""}
        GROUP BY d.id
      `, clinic_id ? [clinic_id] : []),

      db.query(`
        SELECT tt.treatment_name, COUNT(*) AS done_count, SUM(ut.amount) AS total_amount
        FROM user_treatments ut
        JOIN clinic_treatment_types ctt ON ctt.id = ut.treatment_type
        JOIN treatment_types tt ON ctt.main_catalog_id = tt.id
        ${clinic_id ? "WHERE ut.branch_id=?" : ""}
        GROUP BY tt.id
      `, clinic_id ? [clinic_id] : []),

      db.query(`
        SELECT c.clinic_name, c.email, c.mobile_number,
          COUNT(a.id) AS total_appointments, COUNT(DISTINCT a.user_id) AS patients
        FROM clinics c
        LEFT JOIN appointments a ON a.clinic_id = c.id
        ${clinic_id ? "WHERE c.id=?" : ""}
        GROUP BY c.id
      `, clinic_id ? [clinic_id] : []),

      db.query(`
        SELECT c.clinic_name, c.clinic_city, c.clinic_state,
          COUNT(a.id) AS total_appointments,
          SUM(CASE WHEN a.status=0 THEN 1 ELSE 0 END) AS pending,
          SUM(CASE WHEN a.status IN (1,4) THEN 1 ELSE 0 END) AS completed,
          SUM(CASE WHEN a.status=5 THEN 1 ELSE 0 END) AS cancelled
        FROM clinics c
        LEFT JOIN appointments a ON a.branch_id = c.id
        ${clinic_id ? "WHERE c.id=?" : ""}
        ${startDate && endDate ? `AND a.appointment_date BETWEEN ? AND ?` : ""}
        GROUP BY c.id
      `, clinic_id ? [clinic_id, startDate, endDate].filter(Boolean) : [startDate, endDate].filter(Boolean))
    ]);

    // Flatten results
    const doctorsData = doctors[0];
    const treatmentsData = treatments[0];
    const clinicsData = clinics[0];
    const appointmentsData = appointments[0];

    // Create PDF
    const doc = new PDFDocument({ margin: 40, size: "A4" });
    const buffers = [];
    doc.on("data", buffers.push.bind(buffers));
    doc.on("end", async () => {
      const pdfData = Buffer.concat(buffers);
      await sendEmail({
        to: email,
        subject: "All Reports – ATIDI NRI CARE",
        htmlContent: `
          <p>Hello,</p>
          <p>Please find attached the combined reports:</p>
          <ul>
            <li>Doctors Report</li>
            <li>Treatment Report</li>
            <li>Main Clinics Report</li>
            <li>Appointments Report</li>
          </ul>
          <p><strong>For assistance, contact:</strong><br>
              <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>

          <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
        `,
        attachments: [{ name: "all_reports.pdf", content: pdfData.toString("base64") }]
      });
      res.json({ success: true, message: "All reports sent successfully" });
    });

    // Render all reports with section headers
    drawSectionTitle(doc, "Doctors Report");
    drawTable(doc, ["S.No", "Doctor", "Clinic", "Appointments", "Patients"],
      doctorsData.map((r, i) => [i + 1, r.full_name, r.clinic_name, r.total_appointments, r.patients]));

    drawSectionTitle(doc, "Treatment Report");
    drawTable(doc, ["S.No", "Treatment", "Done Count", "Total Amount", "Avg Price"],
      treatmentsData.map((r, i) => [
        i + 1,
        r.treatment_name,
        r.done_count,
        r.total_amount,
        (r.total_amount / r.done_count).toFixed(2)
      ]));

    drawSectionTitle(doc, "Main Clinics Report");
    drawTable(doc, ["S.No", "Clinic Name", "Email", "Phone", "Appointments", "Patients"],
      clinicsData.map((r, i) => [
        i + 1,
        r.clinic_name,
        r.email || "-",
        r.mobile_number || "-",
        r.total_appointments,
        r.patients
      ]));

    drawSectionTitle(doc, "Appointments Report");
    drawTable(doc, ["S.No", "Clinic", "City", "State", "Total", "Pending", "Completed", "Cancelled"],
      appointmentsData.map((r, i) => [
        i + 1,
        r.clinic_name,
        r.clinic_city,
        r.clinic_state,
        r.total_appointments,
        r.pending,
        r.completed,
        r.cancelled
      ]));

    doc.end();

  } catch (error) {
    console.error("Error generating reports:", error);
    next(error);
  }
};


//Catalog
const catalogCount = async (req, res, next) => {
  try {
    const [chiefComplaintCount] = await db.query(
      `SELECT count(id) AS cc FROM chief_complaints`,
      []
    );
    const [diagnosisTypeCount] = await db.query(
      `SELECT count(id) AS dc FROM diagnosis_type`,
      []
    );
    const [medicationsCount] = await db.query(
      `SELECT count(id) AS mc FROM medications`,
      []
    );
    const [treatmentTypesCount] = await db.query(
      `SELECT count(id) AS tc FROM treatment_types`,
      []
    );
    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      counts: {
        chief_complaints_count: chiefComplaintCount[0].cc,
        diagnosis_types_count: diagnosisTypeCount[0].dc,
        medications_count: medicationsCount[0].mc,
        treatment_types_count: treatmentTypesCount[0].tc,
      },
    });
  } catch (error) {
    console.error("error getting counts:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    next(error);
  }
};
// User Managment
const getClinicInfoByUserId = async (req, res, next) => {
  const { user_id } = req.body;

  if (!user_id) {
    return res
      .status(400)
      .json({ success: false, message: "user_id is required" });
  }

  let connection;
  try {

    const [userRows] = await db.query(
      "SELECT role_id,delete_status FROM users WHERE id = ?",
      [user_id]
    );

    if (userRows.length === 0) {
      return res.status(200).json({ success: true, message: "User not found" });
    }
    if (userRows[0].delete_status === 1) {
      return res.status(200).json({ success: true, message: "Deleted User" });
    }
    const role_id = userRows[0].role_id;
    let user = null;
    let branch_id = null;
    let branch = null;
    let appointment_details = null;
    if ([2, 3].includes(role_id)) {
      user = await getUsersByIds([user_id]);

      // Try clinics table first
      const [clinicRows] = await db.query(
        "SELECT id FROM clinics WHERE user_id = ? LIMIT 1",
        [user_id]
      );

      if (clinicRows.length > 0) {
        branch_id = clinicRows[0].id;
      } else {
        // Try clinic_admins table
        const [adminRows] = await db.query(
          "SELECT branch_id FROM clinic_admins WHERE user_id = ? LIMIT 1",
          [user_id]
        );

        if (adminRows.length > 0) {
          branch_id = adminRows[0].branch_id;
        }
      }
    } else if (role_id === 4) {
      appointment_details = {};
      const [getdoctorId] = await db.query(
        `SELECT id FROM doctors WHERE user_id = ?`,
        [user_id]
      );
      user = await getDoctor({ doctor_id: getdoctorId[0].id });
      const [doctorRows] = await db.query(
        "SELECT branch_id,id FROM doctors WHERE user_id = ? LIMIT 1",
        [user_id]
      );

      if (doctorRows.length > 0) {
        branch_id = doctorRows[0].branch_id;
      }
      const [[appointmentsRaw]] = await db.query(
        `
      SELECT 
        a.branch_id,
        SUM(
          CASE
            WHEN a.status = 0 THEN 1
            WHEN a.status = 2 AND ar.status = 0 THEN 1
            ELSE 0
          END
        ) AS pending_appointments,

        SUM(
          CASE
            WHEN a.status IN (1, 4) THEN 1
            WHEN a.status = 2 AND ar.status = 1 THEN 1
            ELSE 0
          END
        ) AS completed_appointments,

        SUM(
          CASE
            WHEN a.status = 5 THEN 1
            ELSE 0
          END
        ) AS cancelled_appointments

      FROM appointments a
      LEFT JOIN appointments_reschedule ar ON ar.id = (
        SELECT ar2.id FROM appointments_reschedule ar2
        WHERE ar2.appointment_id = a.id AND ar2.status IN (0, 1)
        ORDER BY ar2.id DESC LIMIT 1
      )
      WHERE a.branch_id = ?
  AND (
        (a.status != 2 AND a.status!=4 AND a.doctor_id = ?)   
        OR 
        ((a.status = 2 OR a.status=4) AND ar.doctor_id = ?)  
      ) GROUP BY a.branch_id
  `,
        [doctorRows[0].branch_id, getdoctorId[0].id, getdoctorId[0].id]
      );
      let aptids = [];
      const [comapt] = await db.query(`SELECT id FROM appointments WHERE doctor_id=? AND status IN (1,4) AND delete_status=0`, [doctorRows[0].id]);
      if (comapt.length > 0) {
        aptids = comapt.map(item => item.id);
        const [[getrevenue]] = await db.query(`SELECT SUM(total_amount) AS total_revenue
                                         FROM bills 
                                       WHERE item_type='treatment' AND appointment_id IN(?)`, [...aptids]);
        if (getrevenue) {
          appointment_details.revenue_generated = getrevenue.total_revenue;
        }
        else {
          appointment_details.revenue_generated = 0;
        }
      } else {
        appointment_details.revenue_generated = 0;
      }
      if (appointmentsRaw) {
        appointment_details.pending_appointments =
          appointmentsRaw.pending_appointments;
        appointment_details.completed_appointments =
          appointmentsRaw.completed_appointments;
        appointment_details.cancelled_appointments =
          appointmentsRaw.cancelled_appointments;
        appointment_details.total_appointments =
          parseInt(appointmentsRaw.cancelled_appointments) +
          parseInt(appointmentsRaw.completed_appointments) +
          parseInt(appointmentsRaw.pending_appointments);
      } else {
        appointment_details.pending_appointments = 0;
        appointment_details.completed_appointments = 0;
        appointment_details.cancelled_appointments = 0;
        appointment_details.total_appointments = 0;
      }
    } else if (role_id === 5) {
      user = await getUsersByIds([user_id]);

      const [receptionRows] = await db.query(
        "SELECT branch_id FROM receptionists WHERE user_id = ? LIMIT 1",
        [user_id]
      );

      if (receptionRows.length > 0) {
        branch_id = receptionRows[0].branch_id;
      }
    } else if (role_id === 7) {
      user = await getUsersByIds([user_id]);
    }

    if (branch_id) {
      branch = await getClinics({ id: branch_id });
    }
    let responseData = {
      user,
      branch,
    };
    if (appointment_details != null) {
      responseData.appointment_stats = appointment_details;
    }

    return res.status(200).json({
      success: true,
      message: " data fetched successfully",
      data: responseData,
    });
  } catch (error) {
    console.error("Error fetching clinic info:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal Server Error" });
    next(error);
  }
};
const getDoctors = async (req, res, next) => {
  try {
    const currentUser = req.user;
    const {
      name,
      email,
      phone_number,
      clinic_name,
      branch_id: bodyBranchId,
    } = req.body;

    let branchIds = [];

    if (bodyBranchId) {
      branchIds = [bodyBranchId];
    } else {
      const [branches] = await db.query(`SELECT id FROM clinics`);
      branchIds = branches.map((b) => b.id);
    }

    if (!branchIds.length) {
      return res
        .status(200)
        .json({ success: true, message: "No branches found" });
    }

    // Build filter clause and params
    let filterClause = "";
    const filterParams = [];

    if (name) {
      filterClause += ` AND u.full_name LIKE ?`;
      filterParams.push(`%${name}%`);
    }
    if (email) {
      filterClause += ` AND u.email LIKE ?`;
      filterParams.push(`%${email}%`);
    }
    if (phone_number) {
      filterClause += ` AND u.phone_number LIKE ?`;
      filterParams.push(`%${phone_number}%`);
    }
    if (clinic_name) {
      filterClause += ` AND c.clinic_name LIKE ?`;
      filterParams.push(`%${clinic_name}%`);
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
        c.clinic_id,
        c.branch_id AS clinic_branch_id,
        c.clinic_name,
        c.id AS clinic_internal_id
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      JOIN clinics c ON d.branch_id = c.id
      WHERE d.branch_id IN (?) AND u.role_id = 4 AND u.status = 0
      ${filterClause}
      ORDER BY u.full_name ASC
      `,
      [branchIds, ...filterParams]
    );

    const result = doctors.map((doc) => ({
      clinic_id: doc.clinic_id,
      branch_id: doc.clinic_branch_id,
      id: doc.clinic_internal_id,
      clinic_name: doc.clinic_name,
      doctor: {
        doctor_id: doc.doctor_id,
        user_id: doc.user_id,
        full_name: doc.full_name,
        email: doc.email,
        phone_number: doc.phone_number,
        designation: doc.designation,
      },
    }));

    return res
      .status(200)
      .json({
        success: true,
        message: "data feteched successfully",
        doctors: result,
      });
  } catch (error) {
    console.error("Error in getDoctorsSuperAdmin:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getAllAppointments = async (req, res, next) => {
  const currentUser = req.user;
  const { appointment_date, branch_id } = req.body;

  try {
    const params = [];
    let baseCondition = `a.delete_status = 0 AND (a.status != 2 OR (a.status = 2 AND EXISTS (
      SELECT 1 FROM appointments_reschedule ar 
      WHERE ar.appointment_id = a.id AND ar.status = 0 
    ))) AND a.appointment_date >= CURDATE() AND a.delete_status=0`;

    if (appointment_date) {
      baseCondition += ` AND (
        (a.status != 2 AND a.appointment_date = ?) OR 
        (a.status = 2 AND EXISTS (
          SELECT 1 FROM appointments_reschedule ar 
          WHERE ar.appointment_id = a.id AND ar.status = 0 AND ar.rescheduled_date = ? AND ar.delete_status=0
        ))
      )`;
      params.push(appointment_date, appointment_date);
    }

    if (branch_id) {
      baseCondition += ` AND a.branch_id = ?`;
      params.push(branch_id);
    }

    const query = `
      SELECT 
        a.id,
        a.appointment_id,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        a.status,
        a.checked_in_status,
        a.reason_to_visit,
        a.clinic_id,
        a.branch_id,
        c.clinic_name,
        d.id AS doctor_id,
        u.full_name AS doctor_name,
        p.id AS user_id,
        p.full_name AS patient_name
      FROM appointments a
      JOIN clinics c ON a.branch_id = c.id
      JOIN doctors d ON a.doctor_id = d.id
      JOIN users u ON d.user_id = u.id
      JOIN users p ON a.user_id = p.id
      LEFT JOIN appointments_reschedule ar 
        ON a.status = 2 AND ar.appointment_id = a.id AND ar.status = 0 
      WHERE ${baseCondition} 
      ORDER BY appointment_date ASC, appointment_time_slot
    `;

    const [appointments] = await db.query(query, params);

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: appointments,
    });
  } catch (error) {
    console.error("Error fetching appointments for superadmin:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getStatsSummary = async (req, res, next) => {
  try {
    const currentUser = req.user;

    // Clinics stats
    const [[clinicStats]] = await db.query(`
      SELECT 
        COUNT(*) AS total_clinics,
        SUM(status = 0) AS active_clinics,
        SUM(status != 0) AS inactive_clinics
      FROM clinics
    `);

    // Doctors stats
    const [[doctorStats]] = await db.query(`
      SELECT 
        COUNT(*) AS total_doctors,
        SUM(u.status = 0) AS active_doctors,
        SUM(u.status != 0) AS inactive_doctors
      FROM doctors d
      JOIN users u ON d.user_id = u.id
      WHERE u.role_id = 4
    `);

    // Appointments stats (only active)
    const [[appointmentStats]] = await db.query(`
      SELECT COUNT(*) AS active_appointments
      FROM appointments
      WHERE status = 0
    `);

    return res.status(200).json({
      success: true,
      message: "data feteched successfully",
      data: {
        total_clinics: clinicStats.total_clinics,
        active_clinics: clinicStats.active_clinics,
        inactive_clinics: clinicStats.inactive_clinics,
        total_doctors: doctorStats.total_doctors,
        active_doctors: doctorStats.active_doctors,
        inactive_doctors: doctorStats.inactive_doctors,
        active_appointments: appointmentStats.active_appointments,
      },
    });
  } catch (error) {
    console.error("Error fetching stats:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const executiveRegisterOrUpdate = [
  // S3 upload middleware (folder: executives/profile, field: profile_photo, maxSize: 2MB)
  ...singleImageUpload("atidi-files/executives/profile", "profile_photo", 10, {
    required: false,
  }),

  async (req, res, next) => {
    const currentUser = req.user;
    if (!currentUser) {
      return res
        .status(403)
        .json({ success: false, message: "Access denied. Please login." });
    }

    const {
      user_id,
      full_name,
      email,
      phone_number,
      phone_country_code = "+91",
      password,
      gender,
      age,
      alternate_phone_number,
      alternate_phone_number_country_code,
      occupation,
      origin_country,
      country,
      state,
      address,
      bio,
    } = req.body;

    // S3 upload result
    const uploadedKey = req.fileData?.file_path || null;
    const profilePath = req.fileData ? req.fileData.file_name : null;

    let connection;
    try {
      connection = await db.getConnection();
      if (!connection)
        throw new Error(
          "Failed to get DB connection executiveregisetrorupdate"
        );
      await connection.beginTransaction();


      if (!user_id) {
        if (!full_name || !email || !phone_number || !password) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(400)
            .json({
              success: false,
              message: "Required fields are missing for creation.",
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Invalid email format.",
          });
        }

        let cleanPhone = phone_number.replace(/\D/g, "");
        if (phone_country_code === "+91") {
          if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indian phone number must be exactly 10 digits and start with 6, 7, 8, or 9.",
            });
          }
        } else if (phone_country_code === "+1") {
          if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "US phone number must be exactly 10 digits and area code cannot start with 0 or 1.",
            });
          }
        } else if (phone_country_code === "+62") {
          if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indonesian phone number must be between 9 and 12 digits and start with 8 (excluding leading 0).",
            });
          }
        } else {
          if (cleanPhone.length < 7 || cleanPhone.length > 15) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Phone number must be between 7 and 15 digits.",
            });
          }
        }

        if (password.trim().length < 6) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Password must be at least 6 characters long.",
          });
        }

        const formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());

        // Duplicate check within executive role (Executive=6)
        const [existing] = await connection.query(
          `SELECT id FROM users 
           WHERE delete_status = 0 
           AND role_id = 6
           AND (relation != 'others' OR relation IS NULL) 
           AND (email = ? OR (phone_number = ? AND phone_country_code=?))`,
          [email, phone_number, phone_country_code]
        );
        if (existing.length > 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(200)
            .json({
              success: false,
              message: "Email or phone number already exists for an executive account.",
            });
        }

        // Check if an existing account with the same email has the exact same password
        const [otherAccounts] = await connection.query(
          `SELECT password FROM users 
           WHERE delete_status = 0 
           AND (relation != 'others' OR relation IS NULL) 
           AND email = ?`,
          [email]
        );
        for (const other of otherAccounts) {
          if (other.password && (await bcrypt.compare(password, other.password))) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(200).json({
              success: false,
              message: "This email exists for another account. Please choose a different password to distinguish portals.",
            });
          }
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const [insertUser] = await connection.query(
          `INSERT INTO users 
           (full_name, email, phone_number, phone_country_code, password, gender, dob,
            alternate_phone_number, alternate_phone_number_country_code, occupation,
            origin_country, country, state, address, profile, role_id, status,bio) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 6, 0,?)`,
          [
            formattedFullName,
            email,
            phone_number,
            phone_country_code,
            hashedPassword,
            gender || null,
            age || null,
            alternate_phone_number || null,
            alternate_phone_number_country_code || null,
            occupation || null,
            origin_country || null,
            country || null,
            state || null,
            address || null,
            null, // placeholder for profile
            bio,
          ]
        );

        const newUserId = insertUser.insertId;

        // Move file on S3
        if (profilePath) {
          const newKey = `atidi-files/executives/${newUserId}/profile/${path.basename(
            profilePath
          )}`;
          let newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
            newUrl,
            newUserId,
          ]);
        }
        const { date, time } = getIndiaDateTime();
        const now = formatLocalDate(date) + " " + time + "IST";
        await connection.commit();


        res
          .status(201)
          .json({
            success: true,
            message: "Executive created successfully.",
            user_id: newUserId,
          });
        (async () => {
          try {
            const response = await sendEmail({
              to: email,
              subject: "Welcome to ATIDI NRI CARE – Registration Successful",
              htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${formattedFullName}</strong>,</p>

      <p>Thank you for signing up with <strong>${process.env.BREVO_ATIDI_NAME}</strong>.</p>

      <p>Your registration has been successfully completed with ATIDI NRI CARE.</p>

      <p><strong>Your account details:</strong></p>
      <ul>
        <li><strong>Registered Email:</strong> ${email}</li>
        <li><strong>Registered Phone Number:</strong> ${phone_number}</li>
        <li><strong>Registration Date:</strong> ${now}</li>
      </ul>

      <p>We are committed to providing you with efficient, secure, and reliable healthcare management services. 
      If you have any questions or need assistance, our support team is here to help.</p>

      <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


      <p>Welcome aboard,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
            });

            if (response.success) {
              console.log("  Welcome email sent. Message ID:", response.messageId);
            } else {
              console.error("  Failed to send welcome email:", response.error);
            }
            const [getsuperadmins] = await db.query(
              `SELECT id FROM users WHERE role_id=1 AND status=0 AND delete_status=0`
            );
            if (getsuperadmins.length > 0) {
              for (const item of getsuperadmins) {
                await sendNotification(
                  item.id,
                  "New User Registered",
                  "New Executive Registered",
                  newUserId,
                  "executive"
                );
              }
            }
          } catch (err) {
            console.error("  Background task failed:", err);
          }
        })();

      } else {
        if (!email || !phone_number) {
          if (connection) await connection.rollback();
          return res.status(400).json({ success: false, message: "Email and phone number are required." });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Invalid email format.",
          });
        }

        let cleanPhone = phone_number.replace(/\D/g, "");
        if (phone_country_code === "+91") {
          if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indian phone number must be exactly 10 digits and start with 6, 7, 8, or 9.",
            });
          }
        } else if (phone_country_code === "+1") {
          if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "US phone number must be exactly 10 digits and area code cannot start with 0 or 1.",
            });
          }
        } else if (phone_country_code === "+62") {
          if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indonesian phone number must be between 9 and 12 digits and start with 8 (excluding leading 0).",
            });
          }
        } else {
          if (cleanPhone.length < 7 || cleanPhone.length > 15) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Phone number must be between 7 and 15 digits.",
            });
          }
        }

        if (password && password.trim().length < 6) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Password must be at least 6 characters long.",
          });
        }

        const [duplicates] = await connection.query(
          `SELECT id FROM users 
           WHERE delete_status = 0 
           AND role_id = 6
           AND (relation != 'others' OR relation IS NULL) 
           AND (email = ? OR (phone_number = ? AND phone_country_code=?)) 
           AND id != ?`,
          [email, phone_number, phone_country_code, user_id]
        );
        if (duplicates.length > 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(409)
            .json({
              success: false,
              message: "Email or phone number already exists for another executive user.",
            });
        }

        if (password && email) {
          const [otherAccounts] = await connection.query(
            `SELECT password FROM users 
             WHERE delete_status = 0 
             AND (relation != 'others' OR relation IS NULL) 
             AND email = ? AND id != ?`,
            [email, user_id]
          );
          for (const other of otherAccounts) {
            if (other.password && (await bcrypt.compare(password, other.password))) {
              if (uploadedKey) await deleteFileFromS3(profilePath);
              if (connection) await connection.rollback();
              return res.status(200).json({
                success: false,
                message: "This email exists for another account. Please choose a different password to distinguish portals.",
              });
            }
          }
        }
        let formattedFullName = "";
        if (full_name) {
          formattedFullName = full_name
            .trim()
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase());
        }

        const updateData = {
          ...(formattedFullName && { full_name: formattedFullName }),
          ...(email && { email }),
          ...(phone_number && { phone_number }),
          ...(phone_country_code && { phone_country_code }),
          ...(gender && { gender }),
          ...(age && { dob: age }),
          ...(alternate_phone_number && { alternate_phone_number }),
          ...(alternate_phone_number_country_code && {
            alternate_phone_number_country_code,
          }),
          ...(occupation && { occupation }),
          ...(origin_country && { origin_country }),
          ...(country && { country }),
          ...(state && { state }),
          ...(address && { address }),
          ...(bio && { bio }),
        };

        if (password) {
          updateData.password = await bcrypt.hash(password, 10);
        }

        if (profilePath) {
          const [[profile]] = await connection.query(
            `SELECT id,profile FROM users WHERE id=?`,
            [user_id]
          );
          const filePathh = profile.profile;
          const cleanedPath = filePathh.startsWith("/")
            ? filePathh.substring(1)
            : filePathh;

          if (filePathh) await deleteFileFromS3(cleanedPath);
          const newKey = `atidi-files/executives/${user_id}/profile/${path.basename(
            profilePath
          )}`;
          let newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          updateData.profile = newUrl;
        }

        if (Object.keys(updateData).length === 0) {
          await connection.rollback();
          return res
            .status(400)
            .json({
              success: false,
              message: "No fields provided for update.",
            });
        }

        const [updateResult] = await connection.query(
          `UPDATE users SET ? WHERE id = ? AND role_id = 6`,
          [updateData, user_id]
        );

        await connection.commit();
        if (updateResult.affectedRows === 0) {
          return res
            .status(404)
            .json({
              success: false,
              message: "Executive not found or unauthorized.",
            });
        }

        return res
          .status(200)
          .json({ success: true, message: "Executive updated successfully." });
      }
    } catch (error) {
      if (uploadedKey) await deleteFileFromS3(profilePath);
      if (connection) await connection.rollback();
      console.error("Error in executive register/update:", error);
      // return res
      //   .status(500)
      //   .json({ success: false, message: "Internal server error." });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  },
];
const customerCareRegisterOrUpdate = [
  // S3 upload middleware (folder: executives/profile, field: profile_photo, maxSize: 2MB)
  ...singleImageUpload("atidi-files/customercare/profile", "profile_photo", 10, {
    required: false,
  }),

  async (req, res, next) => {
    const currentUser = req.user;
    if (!currentUser) {
      return res
        .status(403)
        .json({ success: false, message: "Access denied. Please login." });
    }

    const {
      user_id,
      full_name,
      email,
      phone_number,
      phone_country_code = "+91",
      password,
      gender,
      age,
      alternate_phone_number,
      alternate_phone_number_country_code,
      occupation,
      origin_country,
      country,
      state,
      address,
      bio,
    } = req.body;

    // S3 upload result
    const uploadedKey = req.fileData?.file_path || null;
    const profilePath = req.fileData ? req.fileData.file_name : null;

    let connection;
    try {
      connection = await db.getConnection();
      if (!connection)
        throw new Error(
          "Failed to get DB connection customercareregisetrorupdate"
        );
      await connection.beginTransaction();

      if (!user_id) {
        if (!full_name || !email || !phone_number || !password) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(400)
            .json({
              success: false,
              message: "Required fields are missing for creation.",
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Invalid email format.",
          });
        }

        let cleanPhone = phone_number.replace(/\D/g, "");
        if (phone_country_code === "+91") {
          if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indian phone number must be exactly 10 digits and start with 6, 7, 8, or 9.",
            });
          }
        } else if (phone_country_code === "+1") {
          if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "US phone number must be exactly 10 digits and area code cannot start with 0 or 1.",
            });
          }
        } else if (phone_country_code === "+62") {
          if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indonesian phone number must be between 9 and 12 digits and start with 8 (excluding leading 0).",
            });
          }
        } else {
          if (cleanPhone.length < 7 || cleanPhone.length > 15) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Phone number must be between 7 and 15 digits.",
            });
          }
        }

        if (password.trim().length < 6) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Password must be at least 6 characters long.",
          });
        }

        const formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase());

        // Duplicate check within customer care role (CustomerCare=8)
        const [existing] = await connection.query(
          `SELECT id FROM users 
           WHERE delete_status = 0 
           AND role_id = 8
           AND (relation != 'others' OR relation IS NULL) 
           AND (email = ? OR (phone_number = ? AND phone_country_code=?))`,
          [email, phone_number, phone_country_code]
        );
        if (existing.length > 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(200)
            .json({
              success: false,
              message: "Email or phone number already exists for a customer care account.",
            });
        }

        // Check if an existing account with the same email has the exact same password
        const [otherAccounts] = await connection.query(
          `SELECT password FROM users 
           WHERE delete_status = 0 
           AND (relation != 'others' OR relation IS NULL) 
           AND email = ?`,
          [email]
        );
        for (const other of otherAccounts) {
          if (other.password && (await bcrypt.compare(password, other.password))) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(200).json({
              success: false,
              message: "This email exists for another account. Please choose a different password to distinguish portals.",
            });
          }
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const [insertUser] = await connection.query(
          `INSERT INTO users 
           (full_name, email, phone_number, phone_country_code, password, gender, dob,
            alternate_phone_number, alternate_phone_number_country_code, occupation,
            origin_country, country, state, address, profile, role_id, status,bio) 
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 8, 0,?)`,
          [
            formattedFullName,
            email,
            phone_number,
            phone_country_code,
            hashedPassword,
            gender || null,
            age || null,
            alternate_phone_number || null,
            alternate_phone_number_country_code || null,
            occupation || null,
            origin_country || null,
            country || null,
            state || null,
            address || null,
            null, // placeholder for profile
            bio,
          ]
        );

        const newUserId = insertUser.insertId;

        // Move file on S3
        if (profilePath) {
          const newKey = `atidi-files/customercare/${newUserId}/profile/${path.basename(
            profilePath
          )}`;
          let newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          await connection.query(`UPDATE users SET profile=? WHERE id=?`, [
            newUrl,
            newUserId,
          ]);
        }
        const { date, time } = getIndiaDateTime();
        const now = formatLocalDate(date) + " " + time + "IST";
        await connection.commit();


        res
          .status(201)
          .json({
            success: true,
            message: "Customer care created successfully.",
            user_id: newUserId,
          });
        (async () => {
          try {
            const response = await sendEmail({
              to: email,
              subject: "Welcome to ATIDI NRI CARE – Registration Successful",
              htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${formattedFullName}</strong>,</p>

      <p>Thank you for signing up with <strong>ATIDI NRI CARE</strong>.</p>

      <p>Your registration has been successfully completed with ATIDI NRI CARE.</p>

      <p><strong>Your account details:</strong></p>
      <ul>
        <li><strong>Registered Email:</strong> ${email}</li>
        <li><strong>Registered Phone Number:</strong> ${phone_number}</li>
        <li><strong>Registration Date:</strong> ${now}</li>
      </ul>

      <p>We are committed to providing you with efficient, secure, and reliable healthcare management services. 
      If you have any questions or need assistance, our support team is here to help.</p>

      <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER}<br>
      <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL}">${process.env.BREVO_SUPPORT_EMAIL}</a></p>


      <p>Welcome aboard,<br>

      <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
    </div>
  `,
            });

            if (response.success) {
              console.log("  Welcome email sent. Message ID:", response.messageId);
            } else {
              console.error("  Failed to send welcome email:", response.error);
            }
            const [getsuperadmins] = await db.query(
              `SELECT id FROM users WHERE role_id=1 AND status=0 AND delete_status=0`
            );
            if (getsuperadmins.length > 0) {
              for (const item of getsuperadmins) {
                await sendNotification(
                  item.id,
                  "New User Registered",
                  "New Customer care Registered",
                  newUserId,
                  "customercare"
                );
              }
            }
          } catch (err) {
            console.error("  Background task failed:", err);
          }
        })();

      } else {
        if (!email || !phone_number) {
          if (connection) await connection.rollback();
          return res.status(400).json({ success: false, message: "Email and phone number are required." });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email.trim())) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Invalid email format.",
          });
        }

        let cleanPhone = phone_number.replace(/\D/g, "");
        if (phone_country_code === "+91") {
          if (cleanPhone.startsWith("91") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          else if (cleanPhone.startsWith("0") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[6-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indian phone number must be exactly 10 digits and start with 6, 7, 8, or 9.",
            });
          }
        } else if (phone_country_code === "+1") {
          if (cleanPhone.startsWith("1") && cleanPhone.length === 11) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length !== 10 || !/^[2-9]\d{9}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "US phone number must be exactly 10 digits and area code cannot start with 0 or 1.",
            });
          }
        } else if (phone_country_code === "+62") {
          if (cleanPhone.startsWith("62") && cleanPhone.length > 10) cleanPhone = cleanPhone.slice(2);
          if (cleanPhone.startsWith("0")) cleanPhone = cleanPhone.slice(1);
          if (cleanPhone.length < 9 || cleanPhone.length > 12 || !/^8\d{8,11}$/.test(cleanPhone)) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Indonesian phone number must be between 9 and 12 digits and start with 8 (excluding leading 0).",
            });
          }
        } else {
          if (cleanPhone.length < 7 || cleanPhone.length > 15) {
            if (uploadedKey) await deleteFileFromS3(profilePath);
            if (connection) await connection.rollback();
            return res.status(400).json({
              success: false,
              message: "Phone number must be between 7 and 15 digits.",
            });
          }
        }

        if (password && password.trim().length < 6) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res.status(400).json({
            success: false,
            message: "Password must be at least 6 characters long.",
          });
        }

        const [duplicates] = await connection.query(
          `SELECT id FROM users 
           WHERE delete_status = 0 
           AND role_id = 8
           AND (relation != 'others' OR relation IS NULL) 
           AND (email = ? OR (phone_number = ? AND phone_country_code=?)) 
           AND id != ?`,
          [email, phone_number, phone_country_code, user_id]
        );
        if (duplicates.length > 0) {
          if (uploadedKey) await deleteFileFromS3(profilePath);
          if (connection) await connection.rollback();
          return res
            .status(409)
            .json({
              success: false,
              message: "Email or phone number already exists for another customer care user.",
            });
        }

        if (password && email) {
          const [otherAccounts] = await connection.query(
            `SELECT password FROM users 
             WHERE delete_status = 0 
             AND (relation != 'others' OR relation IS NULL) 
             AND email = ? AND id != ?`,
            [email, user_id]
          );
          for (const other of otherAccounts) {
            if (other.password && (await bcrypt.compare(password, other.password))) {
              if (uploadedKey) await deleteFileFromS3(profilePath);
              if (connection) await connection.rollback();
              return res.status(200).json({
                success: false,
                message: "This email exists for another account. Please choose a different password to distinguish portals.",
              });
            }
          }
        }
        let formattedFullName = "";
        if (full_name) {
          formattedFullName = full_name
            .trim()
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase());
        }

        const updateData = {
          ...(formattedFullName && { full_name: formattedFullName }),
          ...(email && { email }),
          ...(phone_number && { phone_number }),
          ...(phone_country_code && { phone_country_code }),
          ...(gender && { gender }),
          ...(age && { dob: age }),
          ...(alternate_phone_number && { alternate_phone_number }),
          ...(alternate_phone_number_country_code && {
            alternate_phone_number_country_code,
          }),
          ...(occupation && { occupation }),
          ...(origin_country && { origin_country }),
          ...(country && { country }),
          ...(state && { state }),
          ...(address && { address }),
          ...(bio && { bio }),
        };

        if (password) {
          updateData.password = await bcrypt.hash(password, 10);
        }

        if (profilePath) {
          const [[profile]] = await connection.query(
            `SELECT id,profile FROM users WHERE id=?`,
            [user_id]
          );
          const filePathh = profile.profile;
          const cleanedPath = filePathh.startsWith("/")
            ? filePathh.substring(1)
            : filePathh;

          if (filePathh) await deleteFileFromS3(cleanedPath);
          const newKey = `atidi-files/customercare/${user_id}/profile/${path.basename(
            profilePath
          )}`;
          let newUrl = await moveFileOnS3(profilePath, newKey);
          newUrl = "/" + newUrl.split(".com/")[1];
          updateData.profile = newUrl;
        }

        if (Object.keys(updateData).length === 0) {
          await connection.rollback();
          return res
            .status(400)
            .json({
              success: false,
              message: "No fields provided for update.",
            });
        }

        const [updateResult] = await connection.query(
          `UPDATE users SET ? WHERE id = ? AND role_id = 8`,
          [updateData, user_id]
        );

        await connection.commit();
        if (updateResult.affectedRows === 0) {

          return res
            .status(400)
            .json({
              success: false,
              message: "customercare not found or unauthorized.",
            });
        }

        return res
          .status(200)
          .json({ success: true, message: "customercare updated successfully." });
      }
    } catch (error) {
      if (uploadedKey) await deleteFileFromS3(profilePath);
      if (connection) await connection.rollback();
      console.error("Error in customercare register/update:", error);
      // return res
      //   .status(500)
      //   .json({ success: false, message: "Internal server error." });
      next(error);
    } finally {
      if (connection) connection.release();
    }
  },
];

const receptionistRegisterOrUpdate = async (req, res, next) => {
  const currentUser = req.user;
  if (!currentUser || ![1, 2, 3, 6, 8].includes(currentUser.role_id)) {
    return res
      .status(403)
      .json({ success: false, message: "Access denied." });
  }

  const {
    user_id,
    full_name,
    email,
    password,
    phone_number,
    dob,
    gender,
    bio,
    phone_country_code = "+91"
  } = req.body;

  try {
    // Check for duplicates only when creating a new user
    if (!user_id) {
      if (!full_name || !email || !phone_number || (!user_id && !password)) {
        return res
          .status(400)
          .json({ success: false, message: "Required fields are missing." });
      }
      const querySelf = `
                SELECT * FROM users 
                WHERE delete_status = 0 
                AND (relation != 'others' OR relation IS NULL)  
                AND (email = ? OR (phone_number = ? AND phone_country_code=?))
            `;
      const [selfUsers] = await db.query(querySelf, [email, phone_number, phone_country_code]);
      if (selfUsers.length > 0) {
        return res
          .status(200)
          .json({
            success: false,
            message: "Email or Phone number already exists",
          });
      }

      const hashedPassword = await bcrypt.hash(password, 10);
      // 🧠 Derive branch_id and clinic_id
      const derivedBranchId =
        req.body?.clinic_id ?? req.user?.branch_id ?? null;
      if (!derivedBranchId) {
        return res
          .status(200)
          .json({ suucess: false, message: "clinic_id is required" });
      }
      const [derivedClinic_Id] = await db.query(
        `SELECT clinic_id FROM clinics WHERE id = ?`,
        [derivedBranchId]
      );

      const [clinicdata] = await db.query(
        `SELECT id FROM clinics WHERE clinic_id = ? AND branch_id = ?`,
        [derivedClinic_Id[0].clinic_id, derivedClinic_Id[0].clinic_id]
      );
      const formattedFullName = full_name
        .trim()
        .toLowerCase()
        .replace(/\b\w/g, (c) => c.toUpperCase()); // converts to "Ram Chow"

      const derivedClinicId = clinicdata[0].id;
      const [insertQuery] = await db.query(
        `INSERT INTO users (role_id, full_name, email, phone_number, password,dob,gender,bio,phone_country_code) VALUES (?, ?, ?, ?, ?,?,?,?,?)`,
        [5, formattedFullName, email, phone_number, hashedPassword, dob, gender, bio, phone_country_code]
      );
      const newUserId = insertQuery.insertId;
      await db.query(
        `INSERT INTO receptionists (user_id, clinic_id,branch_id) VALUES (?, ?, ?)`,
        [newUserId, derivedClinicId, derivedBranchId]
      );
      const [[clinic]] = await db.query(
        `SELECT clinic_name,branch_name FROM clinics WHERE id=?`,
        [derivedBranchId]
      );
      res
        .status(201)
        .json({
          success: true,
          message: "Receptionist created successfully.",
          user_id: newUserId,
        });
      (async () => {
        try {
          const response = await sendEmail({
            to: email, // recipient email
            subject: "New Clinic User Created – Login Details",
            htmlContent: `
    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
      <p>Hello <strong>${formattedFullName}</strong>,</p>

      <p>Your user account has been successfully created for <strong>${clinic.branch_name}</strong> under <strong>${process.env.BREVO_ATIDI_NAME}</strong>. You can now log in and start using our platform.</p>

      <h3>User Details:</h3>
      <ul>
        <li><strong>Name:</strong> ${formattedFullName}</li>
        <li><strong>Role:</strong>Receptionist</li>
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
          const [getusers] = await db.query(
            `SELECT u.id,u.email,u.full_name,c.created_at,
          cu.full_name AS cu_full_name
                           FROM clinics c
                          JOIN clinics mc ON c.clinic_id = mc.branch_id
                          LEFT JOIN clinic_admins ca ON mc.id=ca.branch_id
                          LEFT JOIN users  u ON  u.id=ca.user_id
                           AND u.status=0 AND u.delete_status=0
                           LEFT JOIN users cu ON c.created_by= cu.id
                            WHERE c.id=?`,
            [derivedBranchId]
          );
          if (getusers.length > 0) {
            for (const user of getusers) {
              await sendNotification(
                user.id,
                `New user Registered`,
                "New Receptonist is Registered in your Clinic",
                newUserId,
                "receptionist"
              );
            }
          }
          //       if(currentUser.role_id===1 || currentUser.role_id===6){

          //   const permissions= [
          //     { "module_name": "all_doctors_appointments", "can_view": 0 },
          //     { "module_name": "view_my_appointments", "can_view": 0 },
          //     { "module_name": "appointments_edit", "can_edit": 1 },
          //     { "module_name": "appointments_add", "can_add": 1 },
          //     { "module_name": "patients", "can_view": 1 },
          //     { "module_name": "payments", "can_view": 1 },
          //     { "module_name": "appointment_analytics", "can_view": 1 },
          //     { "module_name": "treatment_analytics", "can_view": 1 },
          //     { "module_name": "payment_analytics", "can_view": 1 },
          //     { "module_name": "clinic_details", "can_view": 1 },
          //     { "module_name": "clinic_staff", "can_view": 1 },
          //     { "module_name": "time_slots", "can_view": 1, "can_add": 1, "can_edit": 1 },
          //     { "module_name": "chief_complaints", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
          //     { "module_name": "diagnosis_types", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
          //     { "module_name": "medication", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
          //     { "module_name": "treatments", "can_view": 1, "can_add": 1, "can_edit": 1, "can_delete": 1 },
          //     { "module_name": "billing", "can_view": 1 },
          //     { "module_name": "id_generator", "can_view": 1, "can_edit": 1 }
          //   ];
          //   const result = await addPermissions(newUserId, null,permissions);
          //  // console.log(result);
          //       }
        }
        catch (err) {
          console.error("  Background task failed:", err);
        }
      })();

    } else {

      if (!email || !phone_number) {
        return res.status(200).json({ success: false, message: "email & phone_number required" });
      }
      const duplicateCheckQuery = `
                    SELECT * FROM users 
                    WHERE delete_status = 0 
                    AND (relation != 'others' OR relation IS NULL)  
                    AND (email = ? OR (phone_number = ? AND phone_country_code=?)) 
                    AND id != ?
                `;
      const [duplicates] = await db.query(duplicateCheckQuery, [
        email,
        phone_number,
        phone_country_code,
        user_id,
      ]);

      if (duplicates.length > 0) {
        return res
          .status(400)
          .json({
            success: false,
            message: "Email or phone number already exists for another user.",
          });
      }

      // ✏️ Proceed to update
      let updateFields = ` email = ?, phone_number = ?`;
      const params = [email, phone_number];
      if (full_name) {
        const formattedFullName = full_name
          .trim()
          .toLowerCase()
          .replace(/\b\w/g, (c) => c.toUpperCase()); // converts to "Ram Chow"
        updateFields += `, full_name = ?`;
        params.push(formattedFullName);
      }
      if (password) {
        const hashedPassword = await bcrypt.hash(password, 10);
        updateFields += `, password = ?`;
        params.push(hashedPassword);
      }
      if (dob) {
        updateFields += `, dob = ?`;
        params.push(dob);
      }
      if (gender) {
        updateFields += `, gender = ?`;
        params.push(gender);
      }
      if (bio) {
        updateFields += `, bio = ?`;
        params.push(bio);
      }
      if (phone_country_code) {
        updateFields += `, phone_country_code = ?`;
        params.push(phone_country_code);
      }
      params.push(user_id);

      const [updateResult] = await db.query(
        `UPDATE users SET ${updateFields} WHERE id = ? AND role_id = 5`,
        params
      );

      if (updateResult.affectedRows === 0) {
        return res
          .status(404)
          .json({ success: false, message: "Receptionist not found." });
      }

      return res
        .status(200)
        .json({ success: true, message: "Receptionist updated successfully." });
    }
  } catch (error) {
    console.error("Error in Receptionist register/update:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    next(error);
  }
};

const updateMedicationBillingStatus = async (req, res, next) => {
  const { status, clinic_id } = req.body;
  if (
    status === null ||
    status === undefined ||
    clinic_id === null ||
    clinic_id === undefined
  ) {
    return res
      .status(200)
      .json({ success: false, message: "Missing required fields" });
  }
  try {
    const [updateStatus] = await db.query(
      `UPDATE clinics SET medication_billing_status=? WHERE id=?`,
      [status, clinic_id]
    );
    if (updateStatus.affectedRows === 0) {
      return res
        .status(200)
        .json({ success: false, message: "error updating status" });
    }
    notifyClinicUpdate(clinic_id, {
      type: "CLINIC_CONFIG_UPDATED",
      medication_billing_status: Number(status),
    });
    return res.status(200).json({ success: true, message: " status updated" });
  } catch (error) {
    console.error("error updating status:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error." });
    next(error);
  }
};

const updateTreatmentBillingAndCurrency = async (req, res, next) => {
  const { clinic_id, treatment_billing_status, currency } = req.body;
  if (!clinic_id) {
    return res.status(400).json({ success: false, message: "clinic_id is required" });
  }
  try {
    const updates = [];
    const params = [];
    if (treatment_billing_status !== undefined && treatment_billing_status !== null) {
      updates.push("treatment_billing_status = ?");
      params.push(Number(treatment_billing_status));
    }
    if (currency) {
      updates.push("currency = ?");
      params.push(currency.toUpperCase());
    }
    if (updates.length === 0) {
      return res.status(400).json({ success: false, message: "Nothing to update" });
    }
    params.push(clinic_id);
    await db.query(`UPDATE clinics SET ${updates.join(", ")} WHERE id = ?`, params);
    notifyClinicUpdate(clinic_id, {
      type: "CLINIC_CONFIG_UPDATED",
      ...(treatment_billing_status !== undefined && treatment_billing_status !== null && {
        treatment_billing_status: Number(treatment_billing_status),
      }),
      ...(currency && { currency: currency.toUpperCase() }),
    });
    return res.status(200).json({ success: true, message: "Clinic settings updated successfully" });
  } catch (error) {
    console.error("Error updating treatment billing or currency:", error);
    next(error);
  }
};

//Administration
const executiveStatus = async (req, res, next) => {
  const { status, user_id } = req.body;
  try {
    const [changeStatus] = await db.query(
      `UPDATE users SET status=? WHERE id=?`,
      [status, user_id]
    );
    if (changeStatus.affectedRows > 0) {
      return res.status(200).json({ success: true, message: "Stats Updated" });
    }
  } catch (error) {
    console.error("  Error:", error);
    // return res.status(500).json({ message: "Internal server error" });

    next(error);
  }
};

// const clinicStatus = async (req, res,next) => {
//   const { status, clinic_id,approved="no" } = req.body;
//   try {
//    // const [[getcinic]] = await db.query(`SELECT id,status,clinic_name,branch_name FROM clinics WHERE id=?`,[clinic_id]);
//     const [changeStatus] = await db.query(`UPDATE clinics SET status=? WHERE id=?`, [status, clinic_id]);
//       return res.status(200).json({ success: true, message: "Stats Updated" });
//   //  if(approved==="yes"){
//   // }
//   }
//   catch (error) {
//     console.error('  Error:', error);
//    // return res.status(500).json({ message: 'Internal server error' });
// next(error);
//   }
// }
const clinicStatus = async (req, res, next) => {
  const { status, clinic_id } = req.body;

  try {
    const [[getclinic]] = await db.query(
      `SELECT id,email,status,clinic_name,created_at,mobile_number,
                         branch_name,address,clinic_location,clinic_id,branch_id FROM clinics WHERE id=?`,
      [clinic_id]
    );
    if (!getclinic) {
      return res
        .status(200)
        .json({ success: false, message: "Clinc Not Found" });
    }
    if (status === 0 && getclinic.status === 3) {
      let approved_by;
      if (req.user.role_id === 6 || req.user.role_id === 8) {
        approved_by = req.body.approved_by;
      } else if (req.user.role_id === 1) {
        approved_by = req.user.id;
      }
      if (!approved_by) {
        return res
          .status(400)
          .json({ success: false, message: "Required 'approved_by'" });
      }
      await db.query(`UPDATE clinics SET status=?,approved_by=? WHERE id=?`, [
        status,
        approved_by,
        clinic_id,
      ]);
    } else {
      const [changeStatus] = await db.query(
        `UPDATE clinics SET status=? WHERE id=?`,
        [status, clinic_id]
      );
      if (status === 1) {
        await db.query(`DELETE a
                          FROM auth a
                          JOIN users u ON a.user_id = u.id
                          LEFT JOIN doctors d ON u.id = d.user_id AND d.branch_id = ?
                          LEFT JOIN receptionists r ON u.id = r.user_id AND r.branch_id = ?
                          LEFT JOIN clinic_admins ca ON u.id = ca.user_id AND ca.branch_id = ?
                          WHERE d.id IS NOT NULL 
                            OR r.id IS NOT NULL 
                            OR ca.id IS NOT NULL`,
          [clinic_id, clinic_id, clinic_id]);
      }
    }
    if (status === 0 && getclinic.status === 3) {
      let clinic = "Clinic";
      if (getclinic.clinic_id !== getclinic.branch_id) clinic = "Branches";
      const [getusers] = await db.query(
        `SELECT u.id,u.email,u.full_name,c.created_at,mc.id AS clinic_id
                           FROM clinics c
                          JOIN clinics mc ON c.clinic_id = mc.branch_id
                           JOIN clinic_admins ca ON mc.id=ca.branch_id
                           JOIN users  u ON  u.id=ca.user_id
                           AND u.status=0 AND u.delete_status=0
                            WHERE c.id=?`,
        [clinic_id]
      );
      (async () => {
        if (getusers.length > 0) {
          for (const user of getusers) {
            await sendNotification(
              user.id,
              `${clinic} Approved Successfully`,
              "Your Branch is Now Approved",
              clinic_id,
              `${clinic}`,
              user.clinic_id
            );

            if (user.email) {
              response = await sendEmail({
                to: user.email, // recipient email
                subject: `New ${clinic} Created – ATIDI NRI CARE `,
                htmlContent: `
                    <div style="font-family: Arial, sans-serif; line-height: 1.6; color: #333;">
                      <p>Hello <strong>${user.full_name}</strong>,</p>
          
                      <p>A new hospital has been successfully created in the system. Below are the details:</p>
          
                      <ul>
                        <li><strong>${clinic} Name:</strong> ${getclinic.clinic_name + "," + getclinic.branch_name
                  }</li>
                        <li><strong>Address:</strong> ${getclinic.clinic_location
                  }</li>
                        <li><strong>Contact Number:</strong> ${getclinic.mobile_number
                  }</li>
                        <li><strong>Email:</strong> ${getclinic.email}</li>
                        <li><strong>Created By:</strong> ${user.cu_full_name
                  }</li>
                        <li><strong>Creation Date:</strong> ${formatLocalDate(
                    String(getclinic.created_at)
                  )}</li>
                      </ul>
          
                      <p>Please review the branch information and ensure all required configurations are completed before the branch goes live for patient appointments.</p>
          
                      <p>If any updates are needed, you can make them through the <strong>Admin Panel</strong>.</p>
          
                      <p><strong>For assistance, contact:</strong><br>
                        <p><strong>📞 Support:</strong> ${process.env.BREVO_SUPPORT_CONTACT_NUMBER
                  }<br>
                <strong>📧 Email:</strong> <a href="mailto:${process.env.BREVO_SUPPORT_EMAIL
                  }">${process.env.BREVO_SUPPORT_EMAIL}</a></p>
          
          
       <p>Regards,</p>
      <p>Team,</p>
      <p><strong>${process.env.BREVO_TEMPLATE_NAME}</strong></p>
                    </div>
                  `,
              });
            }
          }
        }
      })();
    }
    res.status(200).json({ success: true, message: "Stats Updated" });
  } catch (error) {
    console.error("  Error:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const verifyPassword = async (req, res, next) => {
  const { password } = req.body;
  const user_id = req.user.id;

  if (!password) {
    return res
      .status(400)
      .json({ success: false, message: "Password is required" });
  }

  try {
    const [rows] = await db.query(`SELECT password FROM users WHERE id = ?`, [
      user_id,
    ]);
    if (rows.length === 0) {
      return res
        .status(404)
        .json({ success: false, message: "User not found" });
    }

    const storedHash = rows[0].password;

    const isMatch = await bcrypt.compare(password, storedHash);

    if (!isMatch) {
      return res
        .status(200)
        .json({ success: false, message: "Password does not match" });
    }

    return res
      .status(200)
      .json({ success: true, message: "Password matched successfully" });
  } catch (error) {
    console.error("Error verifying password:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const fetchBankAccountRequests = async (req, res, next) => {
  if (![1, 6, 8].includes(req.user.role_id)) {
    return res.status(401).json({ success: false, message: "unauthorized" })
  }
  try {
    const [data] = await db.query(`SELECT *  FROM clinic_accounts WHERE status=3`);

    return res
      .status(200)
      .json({ success: true, message: "accounts Fetched successfully", data: data });
  } catch (error) {
    console.error("Error Fetching requests:", error);
    // return res
    //   .status(500)
    //   .json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const getReferralSources = async (req, res, next) => {
  if (![1, 6, 8].includes(req.user.role_id)) {
    return res.status(401).json({ success: false, message: "unauthorized" })
  }
  try {
    const REFERRAL_IMGS_PATH = "atidi-files/referral_source/";
    const resp = await getFilesFromS3(REFERRAL_IMGS_PATH);
    return res
      .status(200)
      .json({ success: true, message: "Referral Sources Fetched successfully", data: resp });
  } catch (error) {
    console.error("Error Fetching requests:", error);
    return res
      .status(500)
      .json({ success: false, message: "Internal server error" });
    next(error);
  }
};

const getPatientCountries = async (req, res, next) => {
  try {
    const { Country } = require("country-state-city");
    const [rows] = await db.query(
      `SELECT DISTINCT phone_country_code FROM users WHERE role_id=7 AND (relation != 'others' OR relation IS NULL) AND phone_country_code IS NOT NULL AND phone_country_code != ''`
    );

    const countrySet = new Set();
    const allWorldCountries = Country.getAllCountries();

    rows.forEach((row) => {
      if (row.phone_country_code) {
        const cleanCode = String(row.phone_country_code).replace(/\D/g, "");
        if (cleanCode === "91") {
          countrySet.add("India");
        } else if (cleanCode === "1") {
          countrySet.add("United States");
        } else if (cleanCode === "62") {
          countrySet.add("Indonesia");
        } else if (cleanCode === "44") {
          countrySet.add("United Kingdom");
        } else {
          const matchedByCode = allWorldCountries.find(c => c.phonecode === cleanCode);
          if (matchedByCode && matchedByCode.name) {
            countrySet.add(matchedByCode.name);
          }
        }
      }
    });

    const countries = Array.from(countrySet).sort((a, b) => a.localeCompare(b));
    return res.status(200).json({
      success: true,
      data: countries,
      message: "Countries fetched successfully",
    });
  } catch (error) {
    console.error("Error fetching countries:", error);
    return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};
const getPatientStates = async (req, res, next) => {
  try {
    const [rows] = await db.query(
      `SELECT distinct state FROM users WHERE role_id=7 AND LOWER(country)=? AND state is not null AND (referral_source != 'others') `,
      [req.body.country]
    );
    const states = rows.map(row => row.state);
    return res.status(200).json({
      success: true,
      data: states,
      message: "data feteched successfully",
    });
  } catch (error) {
    console.error("Error fetching States:", error);
    return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const getPatientSignups = async (req, res, next) => {
  const { patient_search, date_range, startDate, endDate, country, user_id, role_id, referral_source, offset = 1, limit = 10, } = req.body;
  try {
    const offsett = (offset - 1) * limit;
    console.log("body ", req.body);
    let whereClause = `WHERE p.role_id=7 AND (p.relation != 'others' OR p.relation IS NULL)`;
    const whereParams = [];

    // Filter by patient details
    if (patient_search) {
      whereClause += ` AND (
							(LOWER(p.full_name) like LOWER('%`+ patient_search + `%'))
						OR (LOWER(p.email) like LOWER('%`+ patient_search + `%'))
						OR (p.phone_number like '%`+ patient_search + `%')
						)
					`;
    }
    if (country) {
      const { Country } = require("country-state-city");
      const lowerCountry = country.toLowerCase().trim();
      if (lowerCountry === "india" || lowerCountry === "in") {
        whereClause += ` AND p.phone_country_code IN ('+91', '91')`;
      } else if (lowerCountry === "united states" || lowerCountry === "usa" || lowerCountry === "us") {
        whereClause += ` AND (p.phone_country_code IN ('+1', '1') AND p.phone_number NOT REGEXP '^[6-9][0-9]{9}$')`;
      } else if (lowerCountry === "indonesia" || lowerCountry === "id") {
        whereClause += ` AND p.phone_country_code IN ('+62', '62')`;
      } else if (lowerCountry === "united kingdom" || lowerCountry === "uk" || lowerCountry === "gb") {
        whereClause += ` AND p.phone_country_code IN ('+44', '44')`;
      } else {
        const countryObj = Country.getAllCountries().find(
          (c) => c.name.toLowerCase() === lowerCountry || c.isoCode.toLowerCase() === lowerCountry
        );
        if (countryObj && countryObj.phonecode) {
          const dial = countryObj.phonecode;
          whereClause += ` AND p.phone_country_code IN (?, ?)`;
          whereParams.push(`+${dial}`, dial);
        } else {
          whereClause += ` AND p.country = ?`;
          whereParams.push(country);
        }
      }
    }
    if (referral_source && referral_source.length > 0 && referral_source[0] !== "all") {
      whereClause += ` AND p.referral_source IN (?)`;
      whereParams.push(referral_source);
    }
    if (user_id) {
      whereClause += ` AND p.id = ?`;
      whereParams.push(user_id);
    }
    console.log("date_range--12", date_range);
    // Date filters
    let vStartDate = "", vEndDate = "";
    if (date_range || (date_range == "" && startDate != "")) {
      const today = new Date();
      console.log("date_range", date_range);
      console.log("start date", startDate);
      console.log("end date", endDate);
      if (date_range == "Custom Date" || date_range == "") {
        if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
          console.log("date_range -1 ", startDate);
          console.log("date_range -1 ", endDate);
          // If a specific date is provided: count records created up to that date
          whereClause += ` AND DATE(p.created_at) BETWEEN ? AND ?`
          whereParams.push(startDate, endDate);
        }
        else if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
          console.log("date_range -2 ", startDate);
          // If a specific date is provided: count records created up to that date
          whereClause += ` AND Date(p.created_at) = ?`;
          whereParams.push(startDate);
        }
      }
      else {
        console.log("inside Else", date_range);
        switch (date_range) {
          case "today":
          case "Today":
            console.log("inside Else-01", date_range);
            vStartDate = vEndDate = new Date();
            console.log("inside Else-02", date_range);
            break;
          case "this_week":
          case "This Week": {
            const day = today.getUTCDay() || 7;
            vStartDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                today.getUTCDate() - day + 1
              )
            );
            vEndDate = new Date(
              Date.UTC(
                today.getUTCFullYear(),
                today.getUTCMonth(),
                vStartDate.getUTCDate() + 6
              )
            );
            break;
          }
          case "this_month":
          case "This Month":
            vStartDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1)
            );
            vEndDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0)
            );
            break;
          case "last_month":
          case "Last Month":
            vStartDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1)
            );
            vEndDate = new Date(
              Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0)
            );
            break;
          default:
            return res
              .status(400)
              .json({ message: "Invalid date_range value" });
        }
        vStartDate = vStartDate.toISOString().split("T")[0];
        vEndDate = vEndDate.toISOString().split("T")[0];
        console.log("startDate", vStartDate);
        console.log("endDate", vEndDate);
        whereClause += ` AND DATE(p.created_at) BETWEEN ? AND ?`;
        whereParams.push(vStartDate, vEndDate);
      }
    }
    console.log("whereClause--", whereClause, limit, offsett);
    const [signups] = await db.query(
      `SELECT p.id as user_id, p.full_name, p.created_at as dateTime, p.country, p.state, 
		p.profile,p.role_id,p.email,p.phone_number,p.phone_country_code,p.gender,p.dob,p.status,
		p.referral_source, COUNT(*) OVER() AS total_count FROM users p ${whereClause} ORDER BY p.created_at DESC
      LIMIT ? OFFSET ?`, [...whereParams, limit, offsett]);
    if (signups.length !== 0) {
      const totalRecords = signups[0]?.total_count || 0;
      console.log("total Recs", totalRecords);
      const page_count = Math.ceil(totalRecords / limit);
      console.log("page_count", page_count);
      return res.status(200).json({
        success: true,
        data: signups,
        message: "Data fetched successfully",
        total_records: totalRecords,
        page_count: page_count,
      });
    }
    else {
      return res.status(200).json({
        success: true,
        data: signups,
        message: "",
        total_records: 0,
        page_count: 0,
      });
    }
  } catch (error) {
    console.error("Error fetching stats:", error);
    // return res.status(500).json({ message: "Internal server error" });
    next(error);
  }
};

const exportPatientSignups = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }

    const { patient_search, date_range, startDate, endDate, country, user_id, referral_source } = req.body;

    let whereClause = `WHERE p.role_id=7 AND (p.relation != 'others' OR p.relation IS NULL)`;
    const whereParams = [];

    if (patient_search) {
      whereClause += ` AND (
        (LOWER(p.full_name) LIKE LOWER(?))
        OR (LOWER(p.email) LIKE LOWER(?))
        OR (p.phone_number LIKE ?)
      )`;
      const searchParam = `%${patient_search}%`;
      whereParams.push(searchParam, searchParam, searchParam);
    }
    if (country) {
      const { Country } = require("country-state-city");
      const lowerCountry = country.toLowerCase().trim();
      if (lowerCountry === "india" || lowerCountry === "in") {
        whereClause += ` AND p.phone_country_code IN ('+91', '91')`;
      } else if (lowerCountry === "united states" || lowerCountry === "usa" || lowerCountry === "us") {
        whereClause += ` AND (p.phone_country_code IN ('+1', '1') AND p.phone_number NOT REGEXP '^[6-9][0-9]{9}$')`;
      } else if (lowerCountry === "indonesia" || lowerCountry === "id") {
        whereClause += ` AND p.phone_country_code IN ('+62', '62')`;
      } else if (lowerCountry === "united kingdom" || lowerCountry === "uk" || lowerCountry === "gb") {
        whereClause += ` AND p.phone_country_code IN ('+44', '44')`;
      } else {
        const countryObj = Country.getAllCountries().find(
          (c) => c.name.toLowerCase() === lowerCountry || c.isoCode.toLowerCase() === lowerCountry
        );
        if (countryObj && countryObj.phonecode) {
          const dial = countryObj.phonecode;
          whereClause += ` AND p.phone_country_code IN (?, ?)`;
          whereParams.push(`+${dial}`, dial);
        } else {
          whereClause += ` AND p.country = ?`;
          whereParams.push(country);
        }
      }
    }
    if (referral_source && referral_source.length > 0 && referral_source !== "all" && referral_source[0] !== "all") {
      whereClause += ` AND p.referral_source IN (?)`;
      whereParams.push(Array.isArray(referral_source) ? referral_source : [referral_source]);
    }
    if (user_id) {
      whereClause += ` AND p.id = ?`;
      whereParams.push(user_id);
    }

    if (date_range || (date_range == "" && startDate)) {
      const today = new Date();
      if (date_range == "Custom Date" || date_range == "") {
        if (/^\d{4}-\d{2}-\d{2}$/.test(startDate) && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
          whereClause += ` AND DATE(p.created_at) BETWEEN ? AND ?`;
          whereParams.push(startDate, endDate);
        } else if (/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
          whereClause += ` AND DATE(p.created_at) = ?`;
          whereParams.push(startDate);
        }
      } else {
        let vStartDate = "", vEndDate = "";
        switch (date_range) {
          case "today":
          case "Today":
            vStartDate = vEndDate = today;
            break;
          case "this_week":
          case "This Week": {
            const day = today.getUTCDay() || 7;
            vStartDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - day + 1));
            vEndDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), vStartDate.getUTCDate() + 6));
            break;
          }
          case "this_month":
          case "This Month":
            vStartDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            vEndDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          case "last_month":
          case "Last Month":
            vStartDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
            vEndDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
            break;
          default:
            break;
        }
        if (vStartDate && vEndDate) {
          vStartDate = vStartDate.toISOString().split("T")[0];
          vEndDate = vEndDate.toISOString().split("T")[0];
          whereClause += ` AND DATE(p.created_at) BETWEEN ? AND ?`;
          whereParams.push(vStartDate, vEndDate);
        }
      }
    }

    const [signups] = await db.query(
      `SELECT p.id as user_id, p.full_name, p.created_at as dateTime, p.country, p.state, 
        p.email, p.phone_number, p.phone_country_code, p.gender, p.dob, p.status, p.referral_source
      FROM users p ${whereClause} ORDER BY p.created_at DESC`,
      whereParams
    );

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Patient Signups");

    worksheet.columns = [
      { header: "Patient Name", key: "full_name", width: 25 },
      { header: "Date Of Signup", key: "dateTime", width: 22 },
      { header: "Email", key: "email", width: 30 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "How did you hear about us?", key: "referral_source", width: 25 },
      { header: "Gender", key: "gender", width: 12 },
      { header: "State", key: "state", width: 20 },
      { header: "Country", key: "country", width: 20 },
      { header: "Status", key: "status", width: 15 },
    ];

    // Header styling
    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1B365D" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    signups.forEach((row) => {
      let formattedDate = "";
      if (row.dateTime) {
        try {
          const d = new Date(row.dateTime);
          formattedDate = moment(d).format("DD-MMM-YYYY hh:mm A");
        } catch (e) {
          formattedDate = String(row.dateTime);
        }
      }
      const formattedPhone = row.phone_number
        ? `${row.phone_country_code ? (String(row.phone_country_code).startsWith("+") ? row.phone_country_code : `+${row.phone_country_code}`) : "+91"} ${row.phone_number}`
        : "N/A";

      worksheet.addRow({
        full_name: row.full_name || "N/A",
        dateTime: formattedDate || "N/A",
        email: row.email || "N/A",
        phone_number: formattedPhone,
        referral_source: row.referral_source || "N/A",
        gender: row.gender || "N/A",
        state: row.state || "N/A",
        country: row.country || "N/A",
        status: row.status === 0 ? "Active" : row.status === 1 ? "Inactive" : "Pending",
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=patient_signups_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error in exportPatientSignups:", error);
    next(error);
  }
};

const exportClinicsList = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }
    const { search, status, date_range, country, state, city } = req.body;

    let clinicIds = [];
    if (
      (currentUser.role_id === 1 || currentUser.role_id === 6 || currentUser.role_id === 8) &&
      status != 3
    ) {
      const [rows] = await db.query(
        `SELECT clinic_id, branch_id FROM clinics WHERE delete_status=0 `
      );
      clinicIds = rows.map((row) => row.branch_id);
    }
    if (status == 3) {
      const [rowss] = await db.query(
        `SELECT branch_id FROM clinics WHERE status=3`
      );
      clinicIds = rowss.map((row) => row.branch_id);
    }
    if (!clinicIds.length) {
      clinicIds = [0];
    }

    let whereClause = `c.branch_id IN (?) AND c.delete_status=0 `;
    let whereParams = [clinicIds];

    if (search) {
      whereClause += ` AND (
        c.clinic_name LIKE ? OR
        c.branch_name LIKE ? OR
        c.email LIKE ? OR
        c.clinic_location LIKE ? OR
        c.clinic_city LIKE ? OR
        c.clinic_state LIKE ? OR
        c.clinic_country LIKE ? OR
        c.person_name LIKE ? OR
        c.mobile_number LIKE ?
      )`;
      const likeSearch = `%${search}%`;
      whereParams.push(
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch,
        likeSearch
      );
    }

    if (country) {
      whereClause += ` AND LOWER(TRIM(c.clinic_country)) = LOWER(TRIM(?))`;
      whereParams.push(country);
    }

    if (state) {
      whereClause += ` AND LOWER(TRIM(c.clinic_state)) = LOWER(TRIM(?))`;
      whereParams.push(state);
    }

    if (city) {
      whereClause += ` AND LOWER(TRIM(c.clinic_city)) = LOWER(TRIM(?))`;
      whereParams.push(city);
    }

    if (status !== undefined && status !== "" && status !== "all") {
      whereClause += ` AND c.status = ?`;
      whereParams.push(Number(status));
    }

    if (date_range) {
      let istStart;
      let istEnd;
      if (/^\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        istStart = moment.tz(date_range, "YYYY-MM-DD", "Asia/Kolkata").startOf('day');
        istEnd = moment.tz(date_range, "YYYY-MM-DD", "Asia/Kolkata").endOf('day');
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(date_range)) {
        const [start, end] = date_range.split(",");
        istStart = moment.tz(start, "YYYY-MM-DD", "Asia/Kolkata").startOf('day');
        istEnd = moment.tz(end, "YYYY-MM-DD", "Asia/Kolkata").endOf('day');
      } else {
        switch (date_range) {
          case "today":
            istStart = moment.tz("Asia/Kolkata").startOf("day");
            istEnd = moment.tz("Asia/Kolkata").endOf("day");
            break;
          case "this_week": {
            const nowIST = moment.tz("Asia/Kolkata");
            istStart = nowIST.clone().startOf("isoWeek");
            istEnd = nowIST.clone().endOf("isoWeek");
            break;
          }
          case "next_week":
            istStart = moment.tz("Asia/Kolkata").add(1, "week").startOf("week");
            istEnd = moment.tz("Asia/Kolkata").add(1, "week").endOf("week");
            break;
          case "this_month":
            istStart = moment.tz("Asia/Kolkata").startOf("month");
            istEnd = moment.tz("Asia/Kolkata").endOf("month");
            break;
          case "last_month":
            istStart = moment.tz("Asia/Kolkata").subtract(1, "month").startOf("month");
            istEnd = moment.tz("Asia/Kolkata").subtract(1, "month").endOf("month");
            break;
          default:
            break;
        }
      }
      if (istStart && istEnd) {
        const utcStart = istStart.clone().utc().format("YYYY-MM-DD HH:mm:ss");
        const utcEnd = istEnd.clone().utc().format("YYYY-MM-DD HH:mm:ss");
        whereClause += ` AND c.created_at BETWEEN ? AND ?`;
        whereParams.push(utcStart, utcEnd);
      }
    }

    const [clinics] = await db.query(
      `SELECT 
        c.id,
        c.clinic_id AS main_clinic_id,
        c.branch_id,
        c.person_name,
        c.email,
        c.mobile_number,
        c.clinic_name,
        c.branch_name,
        c.clinic_location,
        c.clinic_city,
        c.clinic_state,
        c.clinic_country,
        c.status,
        c.created_at
      FROM clinics c
      WHERE ${whereClause}
      ORDER BY c.created_at DESC`,
      whereParams
    );

    const clinicIdList = clinics.map((c) => c.id);
    let statsMap = {};
    if (clinicIdList.length > 0) {
      const [stats] = await db.query(
        `SELECT 
          clinic_id,
          COUNT(DISTINCT user_id) AS total_distinct_patients,
          COUNT(id) AS total_completed_appointments
        FROM appointments
        WHERE clinic_id IN (?) AND delete_status = 0 AND status IN (1, 4)
        GROUP BY clinic_id`,
        [clinicIdList]
      );
      stats.forEach((s) => {
        statsMap[s.clinic_id] = s;
      });
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Clinics List");

    worksheet.columns = [
      { header: "Clinic Name", key: "clinic_name", width: 28 },
      { header: "Branch Name", key: "branch_name", width: 22 },
      { header: "Type", key: "clinic_type", width: 15 },
      { header: "Contact Person", key: "person_name", width: 22 },
      { header: "Phone Number", key: "mobile_number", width: 18 },
      { header: "Email", key: "email", width: 28 },
      { header: "Location / Address", key: "clinic_location", width: 28 },
      { header: "City", key: "clinic_city", width: 18 },
      { header: "State", key: "clinic_state", width: 18 },
      { header: "Country", key: "clinic_country", width: 18 },
      { header: "Status", key: "status", width: 14 },
      { header: "Joined Date", key: "created_at", width: 16 },
      { header: "Distinct Patients", key: "total_distinct_patients", width: 18 },
      { header: "Completed Appointments", key: "total_completed_appointments", width: 24 },
    ];

    // Header styling
    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1B365D" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    clinics.forEach((clinic) => {
      const isMain = clinic.main_clinic_id === clinic.branch_id;
      const [cName, cBranch = ""] = (clinic.clinic_name || "").split(",");
      const clinicStats = statsMap[clinic.id] || {};
      const statusLabel =
        clinic.status === 0
          ? "Active"
          : clinic.status === 1
          ? "Inactive"
          : clinic.status === 3
          ? "Pending"
          : "Unknown";

      let joinedDate = "";
      if (clinic.created_at) {
        try {
          joinedDate = moment(clinic.created_at).format("DD-MMM-YYYY");
        } catch (e) {
          joinedDate = String(clinic.created_at);
        }
      }

      worksheet.addRow({
        clinic_name: cName.trim() || clinic.clinic_name || "N/A",
        branch_name: clinic.branch_name || cBranch.trim() || "-",
        clinic_type: isMain ? "Main Clinic" : "Branch",
        person_name: clinic.person_name || "N/A",
        mobile_number: clinic.mobile_number || "N/A",
        email: clinic.email || "N/A",
        clinic_location: clinic.clinic_location || "N/A",
        clinic_city: clinic.clinic_city || "N/A",
        clinic_state: clinic.clinic_state || "N/A",
        clinic_country: clinic.clinic_country || "N/A",
        status: statusLabel,
        created_at: joinedDate || "N/A",
        total_distinct_patients: clinicStats.total_distinct_patients || 0,
        total_completed_appointments: clinicStats.total_completed_appointments || 0,
      });
    });

    res.setHeader(
      "Content-Type",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    res.setHeader(
      "Content-Disposition",
      `attachment; filename=clinics_list_${Date.now()}.xlsx`
    );
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error in exportClinicsList:", error);
    next(error);
  }
};


const exportAppointmentsList = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }

    const {
      patient_search = "",
      status,
      checked_in_status,
      doctor_id,
      date_range,
      branch_id = null,
      country,
      state,
      city,
    } = req.body;

    const params = [];
    let baseCondition = "a.delete_status = 0";

    if (branch_id) {
      baseCondition += " AND a.branch_id = ?";
      params.push(branch_id);
    }

    if (patient_search && patient_search.trim()) {
      baseCondition += " AND (p.full_name LIKE ? OR a.appointment_id LIKE ? OR p.email LIKE ? OR p.phone_number LIKE ?)";
      const searchTerm = `%${patient_search.trim()}%`;
      params.push(searchTerm, searchTerm, searchTerm, searchTerm);
    }

    if (status !== null && status !== undefined && status !== "") {
      if (status == 0) {
        baseCondition += " AND a.status IN (?,?) AND a.checked_in_status IN (?)";
        params.push(status, 2, 0);
      } else if (status == 1) {
        baseCondition += " AND a.status IN (?,?)";
        params.push(status, 4);
      } else {
        baseCondition += " AND a.status IN (?)";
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

    if (doctor_id) {
      baseCondition += " AND a.doctor_id = ?";
      params.push(doctor_id);
    }

    if (city) {
      baseCondition += " AND c.clinic_city LIKE ?";
      params.push(`%${city.trim()}%`);
    }
    if (state) {
      baseCondition += " AND c.clinic_state LIKE ?";
      params.push(`%${state.trim()}%`);
    }
    if (country) {
      baseCondition += " AND c.clinic_country LIKE ?";
      params.push(`%${country.trim()}%`);
    }

    if (date_range && typeof date_range === "string" && date_range.trim() !== "" && date_range.trim().toLowerCase() !== "all" && date_range.trim().toLowerCase() !== "pick_a_date") {
      const today = new Date();
      const normRange = date_range.trim().toLowerCase().replace(/ /g, "_");
      let startDate = null;
      let endDate = null;

      if (/^\d{4}-\d{2}-\d{2}$/.test(normRange)) {
        startDate = endDate = normRange;
      } else if (/^\d{4}-\d{2}-\d{2},\d{4}-\d{2}-\d{2}$/.test(normRange)) {
        const [start, end] = normRange.split(",");
        startDate = start;
        endDate = end;
      } else {
        switch (normRange) {
          case "today": {
            const todayStr = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())).toISOString().split("T")[0];
            startDate = endDate = todayStr;
            break;
          }
          case "this_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - day + 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), startDate.getUTCDate() + 6));
            break;
          }
          case "next_week": {
            const day = today.getUTCDay() || 7;
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - day + 8));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), startDate.getUTCDate() + 6));
            break;
          }
          case "this_month": {
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 0));
            break;
          }
          case "last_month": {
            startDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1));
            endDate = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
            break;
          }
        }
      }

      if (startDate && endDate) {
        const start = typeof startDate === "string" ? startDate : startDate.toISOString().split("T")[0];
        const end = typeof endDate === "string" ? endDate : endDate.toISOString().split("T")[0];
        baseCondition += " AND (IFNULL(ar.rescheduled_date, a.appointment_date) BETWEEN ? AND ?)";
        params.push(start, end);
      }
    }

    const query = `
      SELECT 
        a.id, a.appointment_id, a.status, a.checked_in_status, a.appointment_type, a.follow_up_status,
        IFNULL(ar.rescheduled_date, a.appointment_date) AS appointment_date,
        IFNULL(ar.rescheduled_time_slot, a.appointment_time_slot) AS appointment_time_slot,
        IFNULL(ar.doctor_id, a.doctor_id) AS doctor_id,
        a.reason_to_visit, a.user_id, a.branch_id,
        p.full_name AS patient_name, p.email AS patient_email, p.phone_number AS patient_phone, p.phone_country_code,
        c.clinic_name, c.clinic_city,
        du.full_name AS doctor_name
      FROM appointments a
      LEFT JOIN appointments_reschedule ar 
        ON ar.appointment_id = a.id AND a.status IN(1,3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      LEFT JOIN users p ON a.user_id = p.id
      JOIN clinics c ON a.branch_id = c.id
      LEFT JOIN doctors d ON (IFNULL(ar.doctor_id, a.doctor_id) = d.id)
      LEFT JOIN users du ON d.user_id = du.id
      WHERE ${baseCondition}
      ORDER BY 
        IFNULL(ar.rescheduled_date, a.appointment_date) DESC,
        a.id DESC
    `;

    const [appointments] = await db.query(query, params);

    const apptIds = appointments.map(a => a.id).filter(Boolean);
    const balanceMap = {};
    if (apptIds.length > 0) {
      try {
        const [billRows] = await db.query(
          `SELECT appointment_id, SUM(GREATEST(0, COALESCE(total_amount, amount, 0) - paid_amount)) as due_sum
           FROM bills 
           WHERE appointment_id IN (?) AND status != 'discontinued'
           GROUP BY appointment_id`,
          [apptIds]
        );
        billRows.forEach(b => {
          if (b.appointment_id) {
            balanceMap[b.appointment_id] = Number(b.due_sum || 0);
          }
        });
      } catch (err) {
        console.error("Error fetching bills balance for export:", err.message);
      }
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Appointments");

    worksheet.columns = [
      { header: "Appointment ID", key: "appointment_id", width: 20 },
      { header: "Patient Name", key: "patient_name", width: 25 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "Email", key: "email", width: 28 },
      { header: "Date", key: "date", width: 16 },
      { header: "Time Slot", key: "time_slot", width: 22 },
      { header: "Clinic / Hospital Name", key: "clinic_name", width: 28 },
      { header: "City", key: "clinic_city", width: 18 },
      { header: "Doctor Name", key: "doctor_name", width: 22 },
      { header: "Consulting For", key: "reason_to_visit", width: 25 },
      { header: "Type", key: "type", width: 16 },
      { header: "Status", key: "status", width: 16 },
      { header: "Balance Amount", key: "balance_amount", width: 18 },
    ];

    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1B365D" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    appointments.forEach((appt) => {
      let statusLabel = "Scheduled";
      if (appt.status === 1 || appt.status === 4) statusLabel = "Completed";
      else if (appt.status === 3) statusLabel = "Cancelled";
      else if (appt.status === 5) statusLabel = "No-Show";
      else if (appt.checked_in_status === 2) statusLabel = "Engaged";
      else if (appt.checked_in_status === 1) statusLabel = "Check-In";
      else if (appt.status === 0 || appt.status === 2) statusLabel = "Scheduled";

      let formattedDate = "";
      if (appt.appointment_date) {
        try {
          formattedDate = moment(appt.appointment_date).format("DD-MMM-YYYY");
        } catch (e) {
          formattedDate = String(appt.appointment_date);
        }
      }

      const formattedPhone = appt.patient_phone
        ? `${appt.phone_country_code ? (String(appt.phone_country_code).startsWith("+") ? appt.phone_country_code : `+${appt.phone_country_code}`) : "+91"} ${appt.patient_phone}`
        : "N/A";

      const balance = balanceMap[appt.id] || 0;

      worksheet.addRow({
        appointment_id: appt.appointment_id || String(appt.id),
        patient_name: appt.patient_name || "N/A",
        phone_number: formattedPhone,
        email: appt.patient_email || "N/A",
        date: formattedDate || "N/A",
        time_slot: appt.appointment_time_slot || "N/A",
        clinic_name: appt.clinic_name || "N/A",
        clinic_city: appt.clinic_city || "N/A",
        doctor_name: appt.doctor_name || "Unassigned",
        reason_to_visit: appt.reason_to_visit || "N/A",
        type: appt.appointment_type || "N/A",
        status: statusLabel,
        balance_amount: balance > 0 ? `₹${balance.toLocaleString()}` : "₹0",
      });
    });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename=appointments_${Date.now()}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error in exportAppointmentsList:", error);
    next(error);
  }
};

const exportClinicUsersList = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }

    const search = req.body.search?.trim().toLowerCase() || "";
    const filterUserType = req.body.user_type?.toLowerCase() || "";
    const { clinic_id, status } = req.body;

    let recepquery = "SELECT r.*, 'receptionist' AS user_type FROM receptionists r JOIN users u ON r.user_id = u.id WHERE u.delete_status=0";
    let recepparams = [];
    if (clinic_id) {
      recepquery += " AND r.branch_id = ?";
      recepparams.push(clinic_id);
    }
    if (status !== undefined && status !== null && status !== "") {
      recepquery += " AND u.status = ?";
      recepparams.push(status);
    }
    const [receptionists] = await db.query(recepquery, recepparams);

    let docquery = `SELECT d.*, 'doctor' AS user_type FROM doctors d JOIN users u ON d.user_id = u.id AND u.is_a_doctor=0 WHERE u.delete_status=0`;
    let docparams = [];
    if (clinic_id) {
      docquery += " AND d.branch_id = ?";
      docparams.push(clinic_id);
    }
    if (status !== undefined && status !== null && status !== "") {
      docquery += " AND u.status = ?";
      docparams.push(status);
    }
    const [doctors] = await db.query(docquery, docparams);

    let clinicquery = "SELECT c.*, 'admin' AS user_type, c.id AS clinic_table_id FROM clinics c JOIN users u ON c.user_id = u.id WHERE u.delete_status=0";
    let clinicparams = [];
    if (clinic_id) {
      clinicquery += " AND c.id = ?";
      clinicparams.push(clinic_id);
    }
    if (status !== undefined && status !== null && status !== "") {
      clinicquery += " AND u.status = ?";
      clinicparams.push(status);
    }
    const [clinics] = await db.query(clinicquery, clinicparams);

    let combinedRaw = [...receptionists, ...doctors, ...clinics];

    if (filterUserType) {
      const matchType = filterUserType === "hospital_admin" ? "admin" : filterUserType;
      combinedRaw = combinedRaw.filter(item => item.user_type === matchType);
    }

    const userIds = combinedRaw.map(row => row.user_id).filter(Boolean);
    const clinicIds = Array.from(new Set(combinedRaw.flatMap(r => [r.clinic_id, r.branch_id, r.clinic_table_id]).filter(Boolean)));

    let allUsers = [];
    let allClinics = [];
    if (userIds.length > 0) {
      [allUsers] = await db.query("SELECT * FROM users WHERE id IN (?)", [userIds]);
    }
    if (clinicIds.length > 0) {
      [allClinics] = await db.query("SELECT * FROM clinics WHERE id IN (?)", [clinicIds]);
    }

    const usersMap = new Map(allUsers.map(u => [u.id, u]));
    const clinicsMap = new Map(allClinics.map(c => [c.id, c]));

    let formatted = combinedRaw.map(item => {
      const u = usersMap.get(item.user_id) || {};
      const clinicData = clinicsMap.get(item.clinic_id || item.branch_id || item.clinic_table_id) || {};
      const roleLabel = item.user_type === "admin" ? "Hospital Admin" : item.user_type.charAt(0).toUpperCase() + item.user_type.slice(1);
      return {
        id: item.id,
        user_id: item.user_id,
        full_name: u.full_name || "N/A",
        email: u.email || "N/A",
        phone_number: u.phone_number || "N/A",
        phone_country_code: u.phone_country_code || "+91",
        gender: u.gender || "N/A",
        role: roleLabel,
        clinic_name: clinicData.clinic_name || item.clinic_name || "N/A",
        status: u.status === 0 ? "Active" : "Inactive",
        created_at: u.created_at,
      };
    });

    if (search) {
      formatted = formatted.filter(item => {
        const fn = item.full_name.toLowerCase();
        const em = item.email.toLowerCase();
        const cn = item.clinic_name.toLowerCase();
        return fn.includes(search) || em.includes(search) || cn.includes(search);
      });
    }

    formatted.sort((a, b) => b.user_id - a.user_id);

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Clinic Users");

    worksheet.columns = [
      { header: "Name", key: "full_name", width: 25 },
      { header: "Role", key: "role", width: 18 },
      { header: "Clinic / Branch", key: "clinic_name", width: 28 },
      { header: "Email", key: "email", width: 28 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "Gender", key: "gender", width: 12 },
      { header: "Status", key: "status", width: 14 },
    ];

    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1B365D" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    formatted.forEach((user) => {
      const formattedPhone = user.phone_number && user.phone_number !== "N/A"
        ? `${user.phone_country_code ? (String(user.phone_country_code).startsWith("+") ? user.phone_country_code : `+${user.phone_country_code}`) : "+91"} ${user.phone_number}`
        : "N/A";

      worksheet.addRow({
        full_name: user.full_name,
        role: user.role,
        clinic_name: user.clinic_name,
        email: user.email,
        phone_number: formattedPhone,
        gender: user.gender,
        status: user.status,
      });
    });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename=clinic_users_${Date.now()}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error in exportClinicUsersList:", error);
    next(error);
  }
};

const exportPatientsList = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }

    const search = req.body.search?.trim() || "";

    let query = `
      SELECT DISTINCT a.user_id, u.* 
      FROM appointments a 
      JOIN users u ON u.id = a.user_id
      LEFT JOIN appointments_reschedule ar 
        ON ar.appointment_id = a.id AND a.status IN(1,3,2,4,5) AND ar.status IN(0,1,3,5) AND ar.delete_status = 0
      WHERE a.delete_status = 0 AND u.delete_status = 0
    `;
    const params = [];

    if (search) {
      query += " AND (u.full_name LIKE ? OR u.email LIKE ? OR u.phone_number LIKE ?)";
      const s = `%${search}%`;
      params.push(s, s, s);
    }

    query += " ORDER BY u.id DESC";

    const [patients] = await db.query(query, params);
    const userIds = patients.map(p => p.id);

    let appointmentsData = [];
    let treatmentData = [];
    if (userIds.length > 0) {
      [appointmentsData] = await db.query(`
        SELECT user_id, COUNT(*) AS appointments_count, MAX(created_at) AS latest_appointment_date
        FROM appointments
        WHERE user_id IN (?) AND delete_status = 0
        GROUP BY user_id
      `, [userIds]);

      [treatmentData] = await db.query(`
        SELECT user_id, COUNT(id) AS total_treatments
        FROM user_treatments
        WHERE delete_status = 0 AND type = 1 AND user_id IN (?)
        GROUP BY user_id
      `, [userIds]);
    }

    const appointmentMap = new Map(appointmentsData.map(a => [a.user_id, a]));
    const treatmentMap = new Map(treatmentData.map(t => [t.user_id, t.total_treatments]));

    let relationMap = new Map();
    if (userIds.length > 0) {
      const [relations] = await db.query(`
        SELECT parent_id, COUNT(id) AS relations_count
        FROM relations
        WHERE parent_id IN (?)
        GROUP BY parent_id
      `, [userIds]);
      relations.forEach(r => relationMap.set(r.parent_id, r.relations_count));
    }

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet("Patients");

    worksheet.columns = [
      { header: "Patient Name", key: "full_name", width: 25 },
      { header: "Email", key: "email", width: 28 },
      { header: "Phone Number", key: "phone_number", width: 20 },
      { header: "Gender", key: "gender", width: 12 },
      { header: "Total Appointments", key: "appointments_count", width: 20 },
      { header: "Latest Appointment Date", key: "latest_appointment_date", width: 24 },
      { header: "Total Treatments Taken", key: "total_treatments", width: 24 },
      { header: "Family Members Count", key: "relations_count", width: 22 },
      { header: "Status", key: "status", width: 14 },
    ];

    worksheet.getRow(1).eachCell((cell) => {
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF1B365D" },
      };
      cell.alignment = { vertical: "middle", horizontal: "center" };
    });

    patients.forEach((p) => {
      const appt = appointmentMap.get(p.id) || {};
      const totalTreatments = treatmentMap.get(p.id) || 0;
      const relationsCount = relationMap.get(p.id) || 0;

      let formattedLatestAppt = "N/A";
      if (appt.latest_appointment_date) {
        try {
          formattedLatestAppt = moment(appt.latest_appointment_date).format("DD-MMM-YYYY");
        } catch (e) {
          formattedLatestAppt = String(appt.latest_appointment_date);
        }
      }

      const formattedPhone = p.phone_number
        ? `${p.phone_country_code ? (String(p.phone_country_code).startsWith("+") ? p.phone_country_code : `+${p.phone_country_code}`) : "+91"} ${p.phone_number}`
        : "N/A";

      worksheet.addRow({
        full_name: p.full_name || "N/A",
        email: p.email || "N/A",
        phone_number: formattedPhone,
        gender: p.gender || "N/A",
        appointments_count: appt.appointments_count || 0,
        latest_appointment_date: formattedLatestAppt,
        total_treatments: totalTreatments,
        relations_count: relationsCount,
        status: p.status === 0 ? "Active" : "Inactive",
      });
    });

    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename=patients_${Date.now()}.xlsx`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (error) {
    console.error("Export error in exportPatientsList:", error);
    next(error);
  }
};



const approvePaymentSplit = async (req, res, next) => {
  try {
    const currentUser = req.user;
    if (currentUser && currentUser.role_id !== 1) {
      return res.status(403).json({ success: false, message: "Unauthorized. Super Admin access only." });
    }

    const { clinic_payment_id, timeframe = "instant", custom_date } = req.body;
    if (!clinic_payment_id) {
      return res.status(400).json({ success: false, message: "clinic_payment_id is required." });
    }

    const [rows] = await db.query(
      `SELECT cp.*, b.bill_id AS display_bill_id, c.clinic_name, ca.payout_account_id, ca.bank_account_number, ca.bank_ifsc
       FROM clinic_payments_cashfree cp
       JOIN bills b ON cp.bill_id = b.id
       JOIN clinics c ON cp.clinic_id = c.id
       LEFT JOIN cashfree_clinic_accounts ca ON cp.clinic_id = ca.clinic_id
       WHERE cp.id = ?`,
      [clinic_payment_id]
    );

    if (!rows.length) {
      return res.status(404).json({ success: false, message: "Payment record not found." });
    }

    const record = rows[0];

    // Helper to calculate business day (skips Saturday and Sunday)
    function getNextBusinessDay(daysToAdd = 1) {
      const d = new Date();
      let added = 0;
      while (added < daysToAdd) {
        d.setDate(d.getDate() + 1);
        const dayOfWeek = d.getDay();
        if (dayOfWeek !== 0 && dayOfWeek !== 6) {
          added++;
        }
      }
      return d.toISOString().split("T")[0];
    }

    // Compute eligible_settlement_date based on timeframe
    let eligibleDateStr;
    if (timeframe === "t_plus_1" || timeframe === "24_hours") {
      eligibleDateStr = getNextBusinessDay(1);
    } else if (timeframe === "t_plus_2") {
      eligibleDateStr = getNextBusinessDay(2);
    } else if (timeframe === "custom" && custom_date) {
      eligibleDateStr = new Date(custom_date).toISOString().split("T")[0];
    } else {
      eligibleDateStr = new Date().toISOString().split("T")[0];
    }

    if (timeframe === "instant") {
      if (!record.payout_account_id) {
        await db.query(
          `UPDATE clinic_payments_cashfree 
           SET settlement_status = 'approved', eligible_settlement_date = CURDATE() 
           WHERE id = ?`,
          [clinic_payment_id]
        );
        return res.status(200).json({
          success: true,
          message: "Split approved. Clinic bank account is pending Cashfree verification; payout will execute automatically once verified.",
          settlement_status: "approved",
          eligible_settlement_date: eligibleDateStr,
        });
      }

      // Execute Instant Payout via Cashfree
      try {
        const { getCashfreeToken, sendPayout } = require("../cashfree/payoutsController");
        const token = await getCashfreeToken();
        const transferId = `settlement_${record.id}_${Date.now()}`;
        const payoutResp = await sendPayout(token, record.payout_account_id, Number(record.clinic_share), transferId);
        
        const payout_status = ["FAILED", "REJECTED"].includes(payoutResp.status) ? "failed" : payoutResp.status === "SUCCESS" ? "settled" : "processing";
        
        await db.query(
          `UPDATE clinic_payments_cashfree 
           SET settlement_status = ?, payout_id = ?, eligible_settlement_date = CURDATE() 
           WHERE id = ?`,
          [payout_status, payoutResp.transfer_id || transferId, record.id]
        );

        await db.query(
          `INSERT INTO cf_settlements 
          (payment_id, clinic_id, amount, payout_status, status_code,
          status_description, payout_id, cf_payout_id, account_id, fees,
          tax, utr, mode, account_number, ifsc_code,
          initiated_on, updated_on, fund_source_id)
          VALUES (?,?,?,?,?, ?,?,?,?,?, ?,?,?,?,?, ?,?,?)`,
          [
            record.id,
            record.clinic_id,
            payoutResp.transfer_amount || record.clinic_share,
            payoutResp.status,
            payoutResp.status_code || "200",
            payoutResp.status_description || "Instant Payout",
            payoutResp.transfer_id || transferId,
            payoutResp.cf_transfer_id || null,
            record.payout_account_id,
            payoutResp.status === "SUCCESS" ? (payoutResp.transfer_service_charge || 0) : 0,
            payoutResp.status === "SUCCESS" ? (payoutResp.transfer_service_tax || 0) : 0,
            payoutResp.transfer_utr || null,
            payoutResp.transfer_mode || "IMPS",
            record.bank_account_number || null,
            record.bank_ifsc || null,
            payoutResp.added_on || new Date(),
            payoutResp.updated_on || new Date(),
            payoutResp.fundsource_id || null
          ]
        );

        return res.status(200).json({
          success: true,
          message: `Split approved! Instant payout of ₹${record.clinic_share} initiated (${payout_status}).`,
          settlement_status: payout_status,
          utr: payoutResp.transfer_utr || null,
        });
      } catch (payoutErr) {
        console.error("Instant payout error:", payoutErr.message);
        await db.query(
          `UPDATE clinic_payments_cashfree 
           SET settlement_status = 'approved', eligible_settlement_date = CURDATE() 
           WHERE id = ?`,
          [clinic_payment_id]
        );
        return res.status(200).json({
          success: true,
          message: `Split approved. Instant payout gateway reported: ${payoutErr.message}. Scheduled for automated settlement.`,
          settlement_status: "approved",
          eligible_settlement_date: eligibleDateStr,
        });
      }
    } else {
      // Scheduled timeframe (24_hours, t_plus_2, or custom)
      await db.query(
        `UPDATE clinic_payments_cashfree 
         SET settlement_status = 'approved', eligible_settlement_date = ? 
         WHERE id = ?`,
        [eligibleDateStr, clinic_payment_id]
      );

      return res.status(200).json({
        success: true,
        message: `Split approved! Payout scheduled for ${eligibleDateStr}.`,
        settlement_status: "approved",
        eligible_settlement_date: eligibleDateStr,
      });
    }
  } catch (error) {
    console.error("Error in approvePaymentSplit:", error);
    next(error);
  }
};

module.exports = {
  approvePaymentSplit,

  exportAppointmentsList,
  exportClinicUsersList,
  exportPatientsList,

  registerSuperAdmin,
  getAllClinics,
  getClinicById,
  getClinicInfoById,
  getClinicCreatedInfoById,
  getBranches,
  getClinicStatistics,
  getMainClinicsReportlist,
  userManagmentStats,
  getTotalOverviewData,
  getAllAppointmentsReports,
  getDoctorsReports,
  getMainClinicsReport,
  getTreatmentReports,
  catalogCount,
  getClinicInfoByUserId,
  getDoctors,
  getAllAppointments,
  getStatsSummary,
  executiveRegisterOrUpdate,
  customerCareRegisterOrUpdate,
  receptionistRegisterOrUpdate,
  updateMedicationBillingStatus,
  updateTreatmentBillingAndCurrency,
  deleteClinic,
  executiveStatus,
  verifyPassword,
  clinicStatus,
  exportAppointmentsReport,
  sendAppointmentsReport,
  exportDoctorsReports,
  sendDoctorsReport,
  exportTreatmentReports,
  sendTreatmentReports,
  exportMainClinicsReport,
  sendMainClinicsReport,
  exportCombinedDoctorAppointmentReport,
  sendAllReports,
  fetchBankAccountRequests,
  getPatientCountries,
  getPatientStates,
  getPatientSignups,
  getReferralSources,
  exportPatientSignups,
  exportClinicsList,
};
