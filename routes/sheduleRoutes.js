const express = require('express');
const router = express.Router();
const {doctorScheduleslots,getDoctorDurationSlots,deleteDoctorBreaks,deleteDoctorDurationSlot, getDoctorScheduleWithBreaks, getuserbreakdatalist, addDoctordurationslots, getuserbreaklist, addDoctorBreakOrLeave, getdoctorsheduleslots} = require('../controllers//clinics/doctorSlotsController');

const { authMiddleware } = require('../middleware/authMiddleware');

//Treatments Routes

router.post('/shedule/slots', authMiddleware, doctorScheduleslots);
router.post('/duration/slots', authMiddleware, getDoctorDurationSlots);
router.delete('/duration/slots', authMiddleware, deleteDoctorDurationSlot);
router.post('/slots', authMiddleware, getDoctorScheduleWithBreaks);
router.post('/duration/slot/add', authMiddleware, addDoctordurationslots);
router.post('/break/add', authMiddleware, addDoctorBreakOrLeave);
router.post('/break/delete',authMiddleware,deleteDoctorBreaks);
router.post('/shedulelist', authMiddleware, getdoctorsheduleslots);
router.post('/shedule/list', authMiddleware, getuserbreaklist);
router.post('/breaks/list', authMiddleware, getuserbreakdatalist);
module.exports = router;