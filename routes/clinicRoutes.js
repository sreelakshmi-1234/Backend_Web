const express = require('express');
const router = express.Router();
const multer = require('multer');
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 }, // 50MB
}).fields([
  { name: 'clinic_logo', maxCount: 1 },
  { name: 'admin_photo', maxCount: 1 },
  { name: 'clinic_photos', maxCount: 10 },
  { name: 'letter_head', maxCount: 1 },
]);

const handleMulterErrors = (req, res, next) => {
  upload(req, res, function (err) {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ success: false, message: err.message });
    } else if (err) {
      return res.status(500).json({ success: false, message: "Upload failed", error: err.message });
    }
    next();
  });
};
const {clinicScheduleslots,
  addClinicBreakOrLeave,
  getuserbreakdatalist,
  getClinicsheduleslots,
  getDoctorScheduleWithBreaks,
  getclinicDurationSlots,
  updateclinicdurationslots,
  getclinicbreaklist,
  deleteclinicBreaks
} = require('./../controllers/clinics/clinicSlotsController');
const { getSlotAvailability } = require('../controllers/clinics/slotAvailabilityController');
const {addOrUpdateClinic, 
    getAllClinics,
    deleteClinicImages,
    getClinicByUserId,
    getallpatientsandappointmentscount,
    getallClinicsData,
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
      } = require('../controllers/clinics/clinicController');

const { authMiddleware } = require('../middleware/authMiddleware');


router.post('/addclinic',authMiddleware,handleMulterErrors, addOrUpdateClinic);
// router.post('/addclinic',authMiddleware,addOrUpdateClinic);
router.post('/deleteclinicimage',authMiddleware,deleteClinicImages);
router.get('/getclinic', authMiddleware,getAllClinics);
router.post('/getclinicbyid',authMiddleware, getClinicByUserId);
router.get('/getpatientscount',authMiddleware,getallpatientsandappointmentscount);
router.post('/getallpatients',authMiddleware,getallPatients);
router.post('/getallpatients/sendotp',authMiddleware,senddataaccessOtp);
router.post('/getallpatients/verifyotp',authMiddleware,verifydataaccessotp);
router.post('/adminlogin',adminLogin);
router.post('/getclinicsbylocation',authMiddleware,getallClinicsData);
router.post('/branchselect',authMiddleware, branchSelect);
router.post('/updateprefix',authMiddleware,updatePrefix);
router.get('/getprefix',authMiddleware, getPrefixByBranch);
router.post('/searchdata', authMiddleware, searchappointmentanduser);
router.post('/addadmin',authMiddleware,addAdmin);
router.get('/getalladmins',authMiddleware,getAllAdmins);
router.post('/updateshowdoctors',authMiddleware,showdoctorsforapointments);
router.get('/getdoctorstatusforappointment',authMiddleware,getshowdoctorsforapointmentsstatus);
router.post('/gettreatmentreports',authMiddleware,gettreatmentreports);
router.post('/getalldoctors',authMiddleware,getAlldoctors);
router.post('/getcataloghistory',authMiddleware,getCatalogHistory);
router.post('/request/addbankaccount',authMiddleware,requestAddBankAccount);

// clinic slots & durations & breaks
router.post('/shedule/slots',authMiddleware,clinicScheduleslots);
router.post('/break/add', authMiddleware, addClinicBreakOrLeave);
router.post('/breaks/list', authMiddleware, getuserbreakdatalist);
router.post('/shedulelist',authMiddleware,getClinicsheduleslots);
router.post('/getclinicslots',authMiddleware,getDoctorScheduleWithBreaks);
router.post('/slot-availability', authMiddleware, getSlotAvailability);
router.post('/shedule/list', authMiddleware, getclinicbreaklist);
router.post('/break/delete',authMiddleware,deleteclinicBreaks);

//duration slots
router.get('/duration/slots',authMiddleware,getclinicDurationSlots);
router.post('/duration/slot/update',authMiddleware,updateclinicdurationslots);

//countries,states and cities
router.get('/countries', getCountries);
router.post('/states', getStates);
router.post('/cities', getCities);

// Real-time SSE stream for clinic configuration updates
const { addClinicClient } = require('../utils/clinicEvents');
const db = require('../db');

router.get('/events/:clinicId', (req, res) => {
  const { clinicId } = req.params;
  if (!clinicId) {
    return res.status(400).end();
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (res.flushHeaders) {
    res.flushHeaders();
  }

  addClinicClient(clinicId, res);

  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', clinic_id: Number(clinicId) })}\n\n`);

  const keepAlive = setInterval(() => {
    res.write(': ping\n\n');
  }, 25000);

  res.on('close', () => {
    clearInterval(keepAlive);
  });
});

// Fast endpoint to fetch current clinic configuration
router.get('/config/:clinicId', async (req, res) => {
  const { clinicId } = req.params;
  try {
    const [[clinic]] = await db.query(
      `SELECT id, medication_billing_status, treatment_billing_status, currency, status FROM clinics WHERE id = ?`,
      [clinicId]
    );
    if (!clinic) {
      return res.status(404).json({ success: false, message: 'Clinic not found' });
    }
    return res.status(200).json({
      success: true,
      clinic_id: Number(clinic.id),
      medication_billing_status: Number(clinic.medication_billing_status || 0),
      treatment_billing_status: clinic.treatment_billing_status !== undefined && clinic.treatment_billing_status !== null ? Number(clinic.treatment_billing_status) : 1,
      currency: clinic.currency || 'INR',
      status: Number(clinic.status || 0),
    });
  } catch (error) {
    console.error('Error fetching clinic config:', error);
    return res.status(500).json({ success: false, message: 'Failed to fetch clinic config' });
  }
});

module.exports = router;