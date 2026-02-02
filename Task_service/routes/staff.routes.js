const express = require('express');
const router = express.Router();
const staffController = require('../controllers/staff.controller');

router.get('/overview', staffController.getStaffOverview);
router.get('/user/:userId/details', staffController.getResidentDetails);

router.post('/instances', staffController.createTaskInstance);
router.put('/instances/:id', staffController.updateTaskInstance);
router.delete('/instances/:id', staffController.deleteTaskInstance);

module.exports = router;