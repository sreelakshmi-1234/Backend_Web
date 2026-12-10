const express = require('express');
const router = express.Router();
const {assignModulesToRole } = require('../../controllers/user/roleModulePermissionController');
const { authMiddleware, checkModulePermission  } = require('../../middleware/authMiddleware');
const { addUserTreatments,
       deleteusertreatment,
       addTreatmentMedications,
       updateTreatmentMedication,
       getMedicationById,
       getMedicationsByTreatmentId,
       deleteMedicationById ,
       getUserReports,
       adduserreports,
       deleteUserReport,
       getUserTreatments,
       getUserExaminations,
       getUserExaminationById,
       addfollowupvisits,
       getuserreportsdata,
       addTocurrentTreatment,
       addUserMedicalHistory,
       deleteUserMedicalHistory,
       addUserExamination,
       getComplaints,
       examinatiostatus, 
       deleteexaminatiostatus,
       updateTreatmentStatus,
       uploadSingleImage,
       deleteProfileImage,
       getUserTreatmentsSimplified,
       addExtraTooth,
  addviewaccess,
  generatePatientReportAndSend,
  downloadReport,
  generateMedicationBillDirect,
} = require('../../controllers/admin_user/treamentsController');
const {getallusersdata, getalldatareports, getAllSuperAdminUserslist,getUserById} = require('../../controllers/super_admin/super_adminController');


router.post('/addreports', authMiddleware, adduserreports);
router.post('/getreports', authMiddleware, getUserReports);
router.post('/report/delete', authMiddleware, deleteUserReport);
router.post('/download-report',authMiddleware, downloadReport);
router.post('/addviewaccesstoreport',authMiddleware,addviewaccess);
router.post('/user/medicalhistory/add', authMiddleware, addUserMedicalHistory);
router.post('/user/medicalhistory/delete', deleteUserMedicalHistory);
router.post('/user/examination/add', authMiddleware, addUserExamination);
router.post('/getcomplaints',authMiddleware,getComplaints);
router.post('/user/examination/status', authMiddleware, examinatiostatus);
router.post('/user/examination/delete', authMiddleware, deleteexaminatiostatus);
router.post('/user/treatment/add', authMiddleware, addUserTreatments);
router.post('/user/treatment/delete', authMiddleware, deleteusertreatment);
router.post('/updateextratooth',authMiddleware,addExtraTooth);
router.post('/addmedication',authMiddleware,addTreatmentMedications);
router.post('/generatemedicationbill',authMiddleware,generateMedicationBillDirect);
router.post('/updatemedication',authMiddleware,updateTreatmentMedication);
router.post('/getmedicationbyid',authMiddleware,getMedicationById);
router.post('/getallmedications',authMiddleware,getMedicationsByTreatmentId);
router.delete('/treatmentmedication/delete',authMiddleware,deleteMedicationById );
router.post('/user/reports', authMiddleware, getuserreportsdata);
router.post('/user/treatment/status', authMiddleware, addTocurrentTreatment);
router.post('/user/treatment/updatestatus',authMiddleware,updateTreatmentStatus);
router.post('/user/treatment/visits', authMiddleware, addfollowupvisits);
router.post('/user/examinations', authMiddleware, getUserExaminations);
router.post('/user/getuserexaminationbyid',authMiddleware,getUserExaminationById);
router.post('/user/treatments', authMiddleware, getUserTreatments);
router.post('/user/treatmentsless',authMiddleware,getUserTreatmentsSimplified);
router.post('/getusers', authMiddleware, getallusersdata);
router.post('/admin/reports', authMiddleware, getalldatareports);
router.get('/superadmin/users', authMiddleware, getAllSuperAdminUserslist);
router.post('/getexecutivedetails',authMiddleware,getUserById);
router.post('/upload',uploadSingleImage);
router.delete('/deletefile',deleteProfileImage);
router.post('/data/exportpatient',authMiddleware,generatePatientReportAndSend);


module.exports = router;