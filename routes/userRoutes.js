const express = require('express');
const router = express.Router();
const {
    superadminorAgentLogin,
     registerSendOTP,
     verifyOtp,
    verifyOtpAndRegisterUser,
    RegisterUser,
    updatePassword,
    changePasswordByUser,
    updateUserDetails,
    addRelatedUser,
    getPatientById,
    activateRelatedUser,
    addOrUpdateDoctor,
    getDoctors,
    getDoctorById,
    getReceptionistById,
    getPatientsByAppointment,
    patientLoginWithOtp,
    selectPatientRelation,
    verifyPatientLogin,
    getStatsSummary,
    logoutCurrentDevice,
    Login,
    getBranchesforLogin,
    getPatientRelations,
    deletePatientRelation,
    getUserById,
    downloadFile,
    statuschange,
    verifyemailandsendotp,
    verifyemailandotp,
    changePassword,
    changePasswordWithCurrentPassword,
    changePasswordBySuperAdmin,
    sendNotificationn,
    insertFcmToken,
    sendMsg9Otp,
    verifyEmailorMobileOtp,
    sendreportOtp,
    verifyreportotp,
    sendOtpTousuperAdmins,
    verifysuperadminsOtp,
    verifyuserdata,
    updateEmailOrPhoneSendOtp,
    verifyupdateEmailOrPhoneOtp,
    fetchSettings,
    checkemailormobileexists,
    checkDoctorExists,
    sendPageAccessOtp,
    verifyPageAccessOtp
    } = require('../controllers/user/userController');
 
    const {getbranchuserslist, deleteuser, activeandInactiveuser} = require('../controllers/clinics/doctorSlotsController');
const {getallNotifications,
    changeNotificationstatus,
    deleteNotification,
changeNotificationviewstatus} = require('../controllers/user/notificationsController');

const { authMiddleware } = require('../middleware/authMiddleware');
 
router.post('/superadminoragentlogin',superadminorAgentLogin);
router.post('/signup',registerSendOTP);
router.post('/verifyandregister',verifyOtpAndRegisterUser);
router.post('/verifyotp',RegisterUser);
router.post('/verifyonlyotp',verifyOtp);
router.post('/updatepassword',updatePassword);
router.post('/userupdate',authMiddleware,updateUserDetails);
router.post('/addrelateduser', authMiddleware, addRelatedUser);
router.post('/activaterelateduser',authMiddleware,activateRelatedUser);
router.post('/getpatientbyid',authMiddleware,getPatientById);
router.post('/addorupdatedoctor',authMiddleware,addOrUpdateDoctor);
router.post('/getalldoctors',authMiddleware,getDoctors);
router.post('/getdoctor',authMiddleware,getDoctorById);
router.post('/getreceptionistbyid',authMiddleware,getReceptionistById);
router.get('/getpatients',authMiddleware,getPatientsByAppointment);
router.post('/patientloginwithotp',patientLoginWithOtp);
router.post('/selectpatientrelation',authMiddleware,selectPatientRelation);
router.post('/verifypatientlogin',verifyPatientLogin);
router.get('/getstats',authMiddleware,getStatsSummary);
router.post('/logout',authMiddleware,logoutCurrentDevice);
router.post('/login',Login);
router.get('/getbranchesforlogin',authMiddleware,getBranchesforLogin);
router.get('/getrelations',authMiddleware,getPatientRelations);
router.post('/deleterelation',authMiddleware,deletePatientRelation);
router.post('/getuserbyid',authMiddleware,getUserById);
router.post('/clinic/users', authMiddleware, getbranchuserslist);
router.post('/clinic/userdelete', authMiddleware, deleteuser);
router.post('/clinic/user/status', authMiddleware, activeandInactiveuser);
router.post('/download',authMiddleware,downloadFile);
router.post('/statuschange',authMiddleware,statuschange);
router.post('/verify/userdata',authMiddleware,verifyuserdata);

router.post('/verifyemailandsendotp',verifyemailandsendotp);
router.post('/verifyemailandotp',verifyemailandotp);
router.post('/changepassword',changePassword);
router.post('/change-password',authMiddleware,changePasswordWithCurrentPassword);
router.post('/passwordreset',authMiddleware,changePasswordBySuperAdmin);
router.post('/changepasswordbyuser',changePasswordByUser);

// to update email or number send otp
router.post('/sendotptouser',authMiddleware,updateEmailOrPhoneSendOtp);
router.post('/verify/updateotp',authMiddleware,verifyupdateEmailOrPhoneOtp);
router.post('/verify/check',authMiddleware,checkemailormobileexists);
router.post('/check-doctor-exists',authMiddleware,checkDoctorExists);

// Supervisor Page Access OTP for restricted roles (Executive & Customer Care)
router.post('/page-access/send-otp', authMiddleware, sendPageAccessOtp);
router.post('/page-access/verify-otp', authMiddleware, verifyPageAccessOtp);

//fcm token
router.post('/sendnotification',authMiddleware,sendNotificationn);
router.post('/addfcmtoken',authMiddleware,insertFcmToken);
//msg91
router.post('/sendotptomobile',sendMsg9Otp);
router.post('/verifyemailormobileotp',verifyEmailorMobileOtp);

//user reports access
router.post('/sendreportotp',authMiddleware,sendreportOtp);
router.post('/verifyreportotp',authMiddleware,verifyreportotp);

//notifications
router.get('/getallnotification',authMiddleware,getallNotifications);
router.post('/changenotificationstatus',authMiddleware,changeNotificationstatus);
router.post('/deletenotification',authMiddleware,deleteNotification);
router.post('/changesinglenotificationstatus',authMiddleware,changeNotificationviewstatus)

//superadmin otp's
router.post('/sendsuperadminotp',authMiddleware,sendOtpTousuperAdmins);
router.post('/verifysuperadminsotp',authMiddleware,verifysuperadminsOtp);

//settings
router.get('/settings',authMiddleware,fetchSettings);
module.exports = router;