const express = require('express');
const router = express.Router();
const { addOrUpdateChiefComplaint,
     getAllChiefComplaints,
      getChiefComplaintById,
       deleteAllChiefComplaints,
        deleteChiefComplaintById,
    updateviewstatus,
getAllChiefComplaintszero } = require('../../controllers/treatments/chiefComplaintsController');
const { authMiddleware } = require('../../middleware/authMiddleware');
router.post('/chief_complaint',authMiddleware, addOrUpdateChiefComplaint);  
router.post('/chief_complaints',authMiddleware, getAllChiefComplaints);  
router.post('/chief_complaints/zero',authMiddleware,getAllChiefComplaintszero);
router.get('/chief_complaint/:id',authMiddleware, getChiefComplaintById);  
router.delete('/chief_complaints',authMiddleware, deleteAllChiefComplaints); 
router.delete('/chief_complaint',authMiddleware, deleteChiefComplaintById); 

//update view status
router.post('/updatecatalog/viewstatus',authMiddleware,updateviewstatus);

module.exports = router;
