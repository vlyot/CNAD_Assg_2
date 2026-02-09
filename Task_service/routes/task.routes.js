// task_service/routes/task.routes.js
const express = require('express');
const router = express.Router();
const taskController = require('../controllers/task.controller');

// Schedule and Timetable routes
router.get('/user/:userId/timetable', taskController.getUserTimetable);
router.delete('/user/:userId', taskController.deleteUserData);

// Alert routes (order matters: specific routes before parameterized routes)
router.get('/alerts/staff', taskController.getStaffAlerts);
router.get('/user/:userId/alerts', taskController.getUserAlerts);
router.get('/user/:userId/snooze-stats', taskController.getSnoozeStats);
router.post('/alerts', taskController.createAlert);
router.post('/alerts/:alertId/snooze', taskController.snoozeAlert);
router.patch('/alerts/:id/acknowledge', taskController.acknowledgeAlert);
router.patch('/alerts/:id/dismiss', taskController.dismissAlert);

// Dev-only test helper — not registered in production
if (process.env.NODE_ENV !== 'production') {
  router.post('/alerts/:alertId/test/expire-snooze', taskController.expireSnoozeTesting);
  router.post('/debug/frontend-logs', taskController.receiveFrontendLogs);
}

// Schedule routes
router.get("/schedules", taskController.getResidentSchedule);
router.get("/schedules/all", taskController.getAllSchedules);
router.post("/schedules", taskController.createSchedule);

// Task routes
router.get('/', taskController.getAllTasks);
router.post('/', taskController.createTask);
router.get('/:id', taskController.getTaskById);
router.put('/:id', taskController.updateTask);
router.delete('/:id', taskController.deleteTask);
router.patch('/:id/status', taskController.updateTaskStatus);
router.patch("/schedules/:scheduleId/tasks/:taskItemId/status", taskController.updateEmbeddedTaskStatus);
router.patch("/schedules/:scheduleId/tasks/:taskItemId/fields", taskController.updateEmbeddedTaskFields);

module.exports = router;
