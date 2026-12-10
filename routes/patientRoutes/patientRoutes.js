const express = require('express');
const router = express.Router();
const {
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
  getAllCountryList,
  getStatesByCountry,
  getCitiesByState,
  getallclinicStateslist
} = require('../../controllers/patientController/patientController');
const { authMiddleware, checkModulePermission } = require('../../middleware/authMiddleware');

router.get('/getuserstats', authMiddleware, getUserHealthStats);
router.get('/getappointments', authMiddleware, getAllPatientAppointments);
router.get('/getallclinicsforfilter', authMiddleware, getallclinicsforfilter);
router.post('/getallappointments', authMiddleware, getAllAppointments);
router.post('/getalldoctors', authMiddleware, getDoctorsforPatient);
router.get('/getallexaminations', authMiddleware, getUserExaminations);
router.get('/getalltreatments', authMiddleware, getUserTreatments);
router.get('/getallmedications', authMiddleware, getAllMedicationsForUser);
router.post('/getallmedicationsbyid', authMiddleware, getAllMedicationsForUserbyId);
router.post('/sendemail/medications', authMiddleware, sendAllMedicationsForUserbyId);
router.get('/getclinicstates', authMiddleware, getallclinicStateslist);

router.get('/getallcountries', authMiddleware, getAllCountryList);
router.post('/getstatesBycountry', authMiddleware, getStatesByCountry);
router.post('/getcitiesBystate', authMiddleware, getCitiesByState);

module.exports = router;