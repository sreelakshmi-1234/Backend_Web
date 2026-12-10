const express = require('express');
const router = express.Router();
const {
    addOrUpdateMedication,
    getMedById,
    getAllMeds,
    deleteMedication,
    addMedicationtemplate,
    getMedicationTemplates,
    deleteMedicationTemplate,
    getAllMedszero,
      } = require('../controllers/clinics/medicationController');

const { authMiddleware } = require('../middleware/authMiddleware');
      
//For SuperAdmin
router.post('/addorupdate',authMiddleware,addOrUpdateMedication);
router.delete('/delete',authMiddleware, deleteMedication);
router.post('/getmedbyid',authMiddleware,getMedById);
router.post('/getallmeds',authMiddleware,getAllMeds);
router.post('/getallmeds/zero',authMiddleware,getAllMedszero);
//Medication Templates
router.post('/addmedtemplate',authMiddleware,addMedicationtemplate);
router.post('/getalltemplates',authMiddleware,getMedicationTemplates);
router.post('/deletetemplate',authMiddleware,deleteMedicationTemplate);

module.exports = router;
