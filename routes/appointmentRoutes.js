const express = require('express');
const router = express.Router();
const {addOrUpdateAppointment,
       deleteAppointment,
       getAppointment,
       getAllAppointments,
       updateAppointmentStatus,
       updateDiagnosis,
       aptCompleted,
       appointmentReschedule,
       getFollowupAppointmentDetails,
       getAllDoctorAppointmentReports
       } = require('../controllers/appointments/appointmentController');

const { authMiddleware } = require('../middleware/authMiddleware');

router.post('/addappointment',authMiddleware, addOrUpdateAppointment);
router.post('/deleteappointment',authMiddleware,deleteAppointment);
router.post('/getappointment',authMiddleware,getAppointment);
router.post('/getallappointments',authMiddleware,getAllAppointments);
router.post('/updateappointmentstatus',authMiddleware,updateAppointmentStatus);
router.post('/updatediagnosis',authMiddleware,updateDiagnosis);
router.post('/completed',authMiddleware,aptCompleted);
router.post('/appointmentreschedule',authMiddleware,appointmentReschedule);
router.post('/getfollowupdetails',authMiddleware,getFollowupAppointmentDetails);
router.post('/export/docaptreports',authMiddleware,getAllDoctorAppointmentReports);
module.exports = router;