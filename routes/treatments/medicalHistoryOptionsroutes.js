const express = require('express');
const router = express.Router();
const { addOrUpdateMedicalHistoryOption,
     getAllMedicalHistoryOptions,
     getAllMedicalHistoryOptionsForApt,
      getMedicalHistoryOptionById,
      // deleteAllMedicalHistoryOptions,
        deleteMedicalHistoryOptionById,
        getAllMedicalHistoryOptionszero,
    updateseveritystatus  } = require('../../controllers/treatments/medicalHistoryOptionsController');
const { authMiddleware } = require('../../middleware/authMiddleware');

router.post('/medical_history_options/add',authMiddleware, addOrUpdateMedicalHistoryOption);
router.post('/medical_history_options',authMiddleware, getAllMedicalHistoryOptions);
router.post('/medical_history_options/apt',authMiddleware, getAllMedicalHistoryOptionsForApt);
router.post('/medical_history_options/zero',authMiddleware,getAllMedicalHistoryOptionszero);
router.get('/medical_history_options/:id',authMiddleware, getMedicalHistoryOptionById);
//router.delete('/medical_history_options', authMiddleware,deleteAllMedicalHistoryOptions);
router.delete('/medical_history_options', authMiddleware,deleteMedicalHistoryOptionById);
router.post('/updateseveritystatus',authMiddleware,updateseveritystatus);

module.exports = router;
