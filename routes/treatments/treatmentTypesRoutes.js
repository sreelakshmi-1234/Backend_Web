const express = require('express');
const router = express.Router();
const { addOrUpdateTreatmentType,getAllTreatmentTypesZero, getTreatmentTypes, getAllTreatmentTypes, deleteTreatmentTypeById, getTreatmentTypeById  } = require('../../controllers/treatments/treatmentTypesController');
const {authMiddleware} = require('../../middleware/authMiddleware');

router.post('/treatmenttype', authMiddleware, addOrUpdateTreatmentType);
router.get('/treatmenttype', authMiddleware, getTreatmentTypes);
router.post('/getalltreatmenttypes',authMiddleware,getAllTreatmentTypes);
router.post('/getalltreatmenttypes/zero',authMiddleware,getAllTreatmentTypesZero);
router.delete('/treatmenttype', authMiddleware, deleteTreatmentTypeById);
router.get('/treatmenttype/:id', authMiddleware, getTreatmentTypeById );

module.exports = router;
