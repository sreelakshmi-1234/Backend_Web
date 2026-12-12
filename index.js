const express = require('express');
const cors = require('cors');
const db = require('./db');
require('dotenv').config();
const { sendTelegramAlert } = require('./utils/telegramAlert');

// Process-level crash monitors
process.on('uncaughtException', (err) => {
  console.error('CRITICAL: Uncaught Exception:', err);
  sendTelegramAlert({
    method: 'CRASH',
    url: 'uncaughtException',
    status: 'CRITICAL',
    errorMessage: err.message,
    stack: err.stack,
  });
});

process.on('unhandledRejection', (reason) => {
  console.error('CRITICAL: Unhandled Rejection:', reason);
  sendTelegramAlert({
    method: 'CRASH',
    url: 'unhandledRejection',
    status: 'CRITICAL',
    errorMessage: reason && reason.message ? reason.message : String(reason),
    stack: reason && reason.stack ? reason.stack : '',
  });
});

const path = require('path');
const http = require('http');
require('./utils/automation');
const errorLogger = require("./utils/errorLogs");

const { createUsersTable } = require('./models/users/usersModel');
const { createAuthTable } = require('./models/users/authModel');
const { createOtpTable } = require('./models/users/otpModel');
const { createOtpRateLimitTable } = require('./models/users/otpRateLimitModel');
const { createRelationsTable } = require('./models/users/relationsModel');
const { createDoctorsTable } = require('./models/users/doctorModel');
const { createAppointmentTable } = require('./models/appointments/appointmentModel');
const { createAppointmentRescheduleTable } = require('./models/appointments/rescheduleModel');
const { createFollowupTable } = require('./models/appointments/followupModel');
const { createClinicsTable } = require ('./models/clinics/clinicModel');
const { createClinicAdminsTable } = require('./models/clinics/clinicAdminsmodel');
const { createClinicImagesTable } = require ('./models/clinics/clinicimagesModel');
const { createMedicationsTable } = require ('./models/clinics/medicationsModel');
const {createTreatmentMedicationsTable} = require('./models/admin/treatmentMedicationsModel');
const { createroleTable} = require ('./models/users/roleModel');
const { createRoleModulePermission } = require('./models/users/roleModulePermissionModel');
const {createRoleModules} = require('./models/users/roleModulesModel');
const { createModuleTable } = require('./models/users/moduleModel');
const { createTreatmentTypesTable } = require('./models/treatments/treatmentTypesModel');
const { createChiefComplaintsTable } = require('./models/treatments/chiefComplaintsModel');
const { createDiagnosisTypeTable } = require('./models/treatments/diagnosisTypeModel');
const { createMedicalHistoryOptionsTable } = require('./models/treatments/medicalHistoryOptionsModel');
const { createDoctorSlotDurationsTable } = require('./models/users/doctorTimeSlotsModel');
const { createScheduleTable } = require('./models/users/scheduleModel');
const { createDoctorBreakTable } = require('./models/users/doctorsbreaksModel');
const { createClinicRelationTable } = require('./models/clinics/clinicRelationModel');
const {createPrefixTable} = require('./models/clinics/prefixModel');
const {createLogsTable} = require('./models/logs/logsModel');
const {createSettingsTable}= require ('./models/clinics/settingsModel');
const {createClinicMedicationsTable} = require('./models/cliniccatalogs/clinic_medicationsModel');
const {createClinicChiefComplaintsTable} = require('./models/cliniccatalogs/clinic_chiefcomplaintsModel');
const {createClinicDiagnosisTypeTable} = require('./models/cliniccatalogs/clinic_diagnosisTypeModel');
const {createClinicTreatmentTypesTable} = require('./models/cliniccatalogs/clinic_treatmenttypesModel');
const { createAppointmentMedicalHistory} = require('./models/appointments/appointmenMedicalHistoryModel');
const {createClinicBreakTable} = require('./models/clinics/clinicBreaks');
const {createClinicSlotDurationsTable} = require('./models/clinics/clinicslotdurationsModel');
const {createClinicScheduleTable} = require('./models/clinics/clinicscheduleslots');
const {createUserFcmTokensTable}= require('./models/users/user_fcm_tokensModel');
const {createReportsAccessTable} = require('./models/users/reports_accessModel');
const {createNotificationsTable} = require('./models/users/notificationsModel');
const {createMedicationTemplatesTable} = require('./models/cliniccatalogs/medicationTemplatesModel')
const {createClinicMedicalHistoryOptionsTable}= require('./models/cliniccatalogs/clinic_medical_historyModel');
const {createExaminationDiagnosisTable}= require('./models/admin/examination_diagnosisModel');
const {createBillsTable} = require('./models/bills/billsModel');
const {createBillItemsTable}= require('./models/bills/bill_items_Model');
const {createBillItemsPaymentsTable}= require('./models/bills/bill_item_payments Model');
const {createPatientDataAccessTable} = require('./models/clinics/patient_data_view_accessModel');
const {createCatalogUpdateHistoryTable} = require('./models/cliniccatalogs/catalogUpdateHistoryModel');

//cashfree
const {createClinicPaymentsCashfreeTable} = require('./models/cashfree/clinicPaymentModel');
const {createCashfreeClinicAccountTable} = require('./models/cashfree/clinicAccountsModel');
const {createCashFreeSettlementsTable} = require('./models/cashfree/createSettlementsModel');

const userRoutes = require('./routes/userRoutes');
const authRoutes = require('./routes/authRoutes');
const appointmentRoutes = require('./routes/appointmentRoutes');
const clinicRoutes = require('./routes/clinicRoutes');
const medicationRoutes = require('./routes/medicationRoutes');
const rolepermissions = require('./routes/permissionRoutes');
const doctorslots = require('./routes/sheduleRoutes');
const superadminRoutes = require('./routes/superadminRoutes');
const treatmentTypesRoutes = require('./routes/treatments/treatmentTypesRoutes');
const chiefComplaintsRoutes = require('./routes/treatments/chiefComplaintsRoutes');
const diagnosisTypeRoutes = require('./routes/treatments/diagnosisRoutes');
const MedicalHistoryRoutes = require('./routes/treatments/medicalHistoryOptionsroutes');
const AdminUserTreatmentRoutes = require('./routes/admin/usertreatmentsRoutes');
const paymentRoutes = require('./routes/payments/paymentsRoutes');
const patientRoutes = require('./routes/patientRoutes/patientRoutes');
const roleModuleRoutes = require('./routes/roleModules/roleModulesRoutes');
const { createReceptionistsTable } = require('./models/users/receptionistModel');
const { createUserExaminationTable } = require('./models/admin/userexaminationModel');
const { createUserTreatmentTable } = require('./models/admin/usertreamentModel');
const { createUserMedicalHistory } = require('./models/admin/usermedicalhistoryModel');
const { createTreatmentVisitsTable } = require('./models/admin/usertreatmentvisitModel');
const { createUserReportsTable } = require('./models/admin/userreportModel');
const { createClinicAccountTable } = require('./models/payments/clinicAccountsModel');
const { createClinicPaymentsTable } = require('./models/payments/clinicPaymentModel');
const { createSettlementsTable } = require('./models/payments/createSettlementsModel');


const app = express();
const server = http.createServer(app);

// On production/dev servers, Nginx reverse proxy already adds CORS headers.
// Setting them in Express as well causes browsers to reject duplicate headers ("Multiple Values: https://dev-app.atidinricare.com, ...").
// Only attach CORS headers in Express for local development (localhost / 127.0.0.1).
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (origin.includes('localhost') || origin.includes('127.0.0.1') || origin.includes('surge.sh') || origin.includes('trycloudflare.com') || origin.includes('loca.lt'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, x-page-access-token, bypass-tunnel-reminder, X-Request-ID');
    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
  }
  next();
});

app.use(express.json({limit: '25mb',
   verify: (req, res, buf) => {
      req.rawBody = buf.toString(); 
    }
} ));

app.use(express.urlencoded({ extended: true ,limit: '100mb'}));
app.use(express.static(path.join(__dirname, 'public')));


app.use('/uploads', express.static('uploads'));

// Routes
app.use('/api/user', userRoutes);
app.use('/auth', authRoutes);
app.use('/api/appointment',appointmentRoutes); 
app.use('/api/clinic',clinicRoutes);
app.use('/api/medication', medicationRoutes);
app.use('/api/permissions', rolepermissions);
app.use('/api/doctor', doctorslots);
app.use('/api', treatmentTypesRoutes);
app.use('/api', chiefComplaintsRoutes);
app.use('/api', diagnosisTypeRoutes);
app.use('/api', MedicalHistoryRoutes);
app.use('/api', AdminUserTreatmentRoutes);
app.use('/api/superadmin',superadminRoutes);
app.use('/api/patient',patientRoutes);
app.use('/api', paymentRoutes);
app.use('/api/rolemodules',roleModuleRoutes);

(async () => {
  try {
    await db.initDB();
    await createUsersTable();
    await createOtpTable();
    await createOtpRateLimitTable();
    await createAuthTable();
    await createRelationsTable();
    await createDoctorsTable();
    await createAppointmentTable();
    await createAppointmentRescheduleTable();
    await createFollowupTable();
    await createClinicsTable();
    await createClinicAdminsTable();
    await createClinicImagesTable();
    await createMedicationsTable();
    await createTreatmentMedicationsTable();
    await createroleTable();
    await createRoleModulePermission();
    await createModuleTable();
    await createTreatmentTypesTable();
    await createChiefComplaintsTable();
    await createDiagnosisTypeTable();
    await createMedicalHistoryOptionsTable();
    await createDoctorSlotDurationsTable();
    await createScheduleTable();
    await createDoctorBreakTable();
    await createClinicRelationTable();
    await createReceptionistsTable();
    await createPrefixTable();
    await createUserExaminationTable();
    await createUserTreatmentTable();
    await createUserMedicalHistory();
    await createTreatmentVisitsTable();
    await createUserReportsTable();
    await createLogsTable();
    await createSettingsTable();
    await createClinicMedicationsTable();
    await createClinicChiefComplaintsTable();
    await createClinicDiagnosisTypeTable();
    await createClinicTreatmentTypesTable();
    await createClinicMedicalHistoryOptionsTable();
    await createAppointmentMedicalHistory();
    await createClinicBreakTable();
    await createClinicSlotDurationsTable();
    await createClinicScheduleTable();
    await createRoleModules();
    await createUserFcmTokensTable();
    await createReportsAccessTable();
    await createNotificationsTable();
    await createMedicationTemplatesTable();
    // await createClinicAccountTable();
    // await createClinicPaymentsTable();
    await createSettlementsTable();
    await createExaminationDiagnosisTable();
    await createBillsTable();
    await createBillItemsTable();
    await createBillItemsPaymentsTable();
    await createPatientDataAccessTable();
    await createCatalogUpdateHistoryTable();

    //cashfree
    await createClinicPaymentsCashfreeTable();
    await createCashfreeClinicAccountTable();
    await createCashFreeSettlementsTable();
  const PORT = process.env.PORT;
  server.listen(PORT, () => {
    console.log(`  Server running at http://localhost:${PORT}`);
  });
  } catch (err) {
    console.error("  Error during table creation:", err);
  }

  
})();
app.use(errorLogger);

module.exports = app;
