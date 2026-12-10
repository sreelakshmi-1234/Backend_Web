const express = require('express');
require('dotenv').config();
const axios = require('axios');
const router = express.Router();
const multer = require('multer');
const upload = multer();
const { registerSuperAdmin,
  getAllClinics,
  getClinicById,
  getClinicInfoById,
  getClinicCreatedInfoById,
  getBranches,
  getClinicStatistics,
  getTotalOverviewData,
  userManagmentStats,
  getAllAppointmentsReports,
  sendAppointmentsReport,
  exportAppointmentsReport,
  exportDoctorsReports,
  sendDoctorsReport,
  getDoctorsReports,
  getMainClinicsReportlist,
  exportTreatmentReports,
  sendTreatmentReports,
  exportCombinedDoctorAppointmentReport,
  sendAllReports,
  getMainClinicsReport,
  exportMainClinicsReport,
  sendMainClinicsReport,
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
  clinicStatus,
  verifyPassword,
  fetchBankAccountRequests,
  getPatientSignups,
  getReferralSources,
  getPatientCountries,
  getPatientStates,
  exportPatientSignups,
  exportClinicsList,
  exportAppointmentsList,
  exportClinicUsersList,
  exportPatientsList,
  approvePaymentSplit,
} = require('../controllers/super_admin/superadminController');

const { authMiddleware } = require('../middleware/authMiddleware');

router.post('/registersuperadmin', authMiddleware, registerSuperAdmin);
router.post('/getallclinics', authMiddleware, getAllClinics);
router.post('/clinics/export', authMiddleware, exportClinicsList);
router.post('/getclincbyid', authMiddleware, getClinicById);
router.post('/getclincinfobyid', authMiddleware, getClinicInfoById);
router.post('/getcliniccreatedbyid', authMiddleware, getClinicCreatedInfoById);
router.post('/getbranches', authMiddleware, getBranches);
router.delete('/deleteclinic', authMiddleware, deleteClinic);
router.get('/getclincsstats', authMiddleware, getClinicStatistics);
router.get('/getusermanagmentstats', authMiddleware, userManagmentStats);
router.post('/getreportsstats', authMiddleware, getTotalOverviewData);
router.post('/getallappoinementreports', authMiddleware, getAllAppointmentsReports);
router.post('/reports/appointments/export', authMiddleware, exportAppointmentsReport);
router.post('/reports/appointments/sendmail', authMiddleware, sendAppointmentsReport);
router.post('/getalldoctorreports', authMiddleware, getDoctorsReports);
router.post('/reports/doctors/export', authMiddleware, exportDoctorsReports);
router.post('/reports/doctors/sendmail', authMiddleware, sendDoctorsReport);
router.post('/getclinicsreports', authMiddleware, getMainClinicsReport);
router.post('/getclinicsreportlist', authMiddleware, getMainClinicsReportlist);
router.post('/gettreatmentreports', authMiddleware, getTreatmentReports);
router.post('/reports/clinics/export', authMiddleware, exportMainClinicsReport);
router.post('/reports/clinics/sendemail', authMiddleware, sendMainClinicsReport);
router.post('/reports/treatments/export', authMiddleware, exportTreatmentReports);
router.post('/reports/treatments/sendmail', authMiddleware, sendTreatmentReports);
router.post('/reports/allstats/export', authMiddleware, exportCombinedDoctorAppointmentReport);
router.post('/reports/allstats/sendmail', authMiddleware, sendAllReports);
router.get('/catalogcount', catalogCount);
router.post('/getalldoctors', authMiddleware, getDoctors);
router.post('/getallappointments', authMiddleware, getAllAppointments);
router.get('/getstats', authMiddleware, getStatsSummary);
router.post('/addexecutive', authMiddleware, executiveRegisterOrUpdate);
router.post('/addcustomercare', authMiddleware, customerCareRegisterOrUpdate);
router.post('/receptionist/add', upload.none(), authMiddleware, receptionistRegisterOrUpdate);
router.post('/billingstatus', authMiddleware, updateMedicationBillingStatus);
router.post('/treatmentbillingandcurrency', authMiddleware, updateTreatmentBillingAndCurrency);
router.get('/bank/requests', authMiddleware, fetchBankAccountRequests);
//User Managment
router.post('/getuserdetails', authMiddleware, getClinicInfoByUserId)
//Administration
router.post('/executivestatus', authMiddleware, executiveStatus);
router.post('/updateclinicstatus', authMiddleware, clinicStatus);
router.post('/verifypassword', authMiddleware, verifyPassword);
//Signups
router.post('/getpatientsignups', authMiddleware, getPatientSignups);
router.post('/patientsignups/export', authMiddleware, exportPatientSignups);
router.post('/appointments/export', authMiddleware, exportAppointmentsList);
router.post('/clinic-users/export', authMiddleware, exportClinicUsersList);
router.post('/patients/export', authMiddleware, exportPatientsList);
router.post('/bills/approve-split', authMiddleware, approvePaymentSplit);
router.get('/getpatientCountries', authMiddleware, getPatientCountries);
router.post('/getpatientStates', authMiddleware, getPatientStates);
router.get('/getreferralsources', authMiddleware, getReferralSources);

router.post('/api/timezone', async (req, res) => {
  const { country, state, city, zipCode, location: directLocation, timestamp } = req.body;
  const googleApiKey = process.env.GOOGLE_API_KEY;
  const effectiveTimestamp = timestamp || Math.floor(Date.now() / 1000);

  if ((!country && !state && !directLocation) || !googleApiKey) {
    return res.status(400).json({ error: 'Missing required parameters or API key' });
  }

  try {
    let location = directLocation;

    if (!location) {
      const addressParts = [city, state, zipCode, country].filter(Boolean).join(", ");
      const geocodeResp = await axios.get(
        "https://maps.googleapis.com/maps/api/geocode/json",
        {
          params: {
            address: addressParts,
            key: googleApiKey,
          },
        }
      );

      if (!geocodeResp.data.results.length) {
        return res.status(404).json({ error: "Location not found" });
      }

      const { lat, lng } = geocodeResp.data.results[0].geometry.location;
      location = `${lat},${lng}`;
    }

    const timezoneResp = await axios.get(
      "https://maps.googleapis.com/maps/api/timezone/json",
      {
        params: {
          location,
          timestamp: effectiveTimestamp,
          key: googleApiKey,
        },
      }
    );

    return res.json({
      country,
      state,
      city,
      location,
      ...timezoneResp.data,
    });

  } catch (error) {
    console.error("Error fetching time zone:", error);
    return res.status(500).json({ error: "Failed to fetch time zone" });
  }
});
router.get("/google-rating", async (req, res) => {
  try {
    const { name, location } = req.query;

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

    const placeId = placeRes.data?.candidates?.[0]?.place_id;
    if (!placeId) {
      return res.json({ rating: null, user_ratings_total: null });
    }

    const detailsRes = await axios.get(
      "https://maps.googleapis.com/maps/api/place/details/json",
      {
        params: {
          place_id: placeId,
          fields: "rating,user_ratings_total",
          key: process.env.GOOGLE_API_KEY,
        },
      }
    );

    const result = detailsRes.data?.result || {};
    res.json({
      rating: result.rating || null,
      user_ratings_total: result.user_ratings_total || null,
    });
  } catch (error) {
    console.error("Google rating error:", error.message);
    res.status(500).json({ error: "Failed to fetch rating" });
  }
});


module.exports = router;