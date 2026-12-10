const express = require('express');
const router = express.Router();
const {addOrUpdateDiagnosisType,getAllDiagnosisTypesZero, getAllDiagnosisTypes, getDiagnosisTypeById, deleteAllDiagnosisTypes, deleteDiagnosisTypeById } = require('../../controllers/treatments/diagnosisController');
const { authMiddleware } = require('../../middleware/authMiddleware');

router.post('/diagnosis_type', authMiddleware, addOrUpdateDiagnosisType);
router.post('/diagnosis_types', authMiddleware, getAllDiagnosisTypes);
router.post('/diagnosis_types/zero', authMiddleware,getAllDiagnosisTypesZero);
router.get('/diagnosis_type/:id', authMiddleware, getDiagnosisTypeById);
router.delete('/diagnosis_types', authMiddleware, deleteAllDiagnosisTypes);
router.delete('/diagnosis_type', authMiddleware, deleteDiagnosisTypeById);

module.exports = router;
