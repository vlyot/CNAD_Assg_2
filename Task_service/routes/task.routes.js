// task_service/routes/task.routes.js
const express = require('express');
const router = express.Router();
const taskController = require('../controllers/task.controller');

// Schedule and Timetable routes
router.get('/user/:userId/timetable', taskController.getUserTimetable);

// Alert routes
router.get('/user/:userId/alerts', taskController.getUserAlerts);
router.post('/alerts', taskController.createAlert);
router.patch('/alerts/:id/acknowledge', taskController.acknowledgeAlert);
router.patch('/alerts/:id/dismiss', taskController.dismissAlert);


// Task routes for schedules
router.get("/schedules", taskController.getResidentSchedule);
router.get("/schedules/all", taskController.getAllSchedules);
router.post("/schedules", taskController.createSchedule);

// Task routes for tasks
router.get('/', taskController.getAllTasks);
router.post('/', taskController.createTask);
router.get('/:id', taskController.getTaskById);
router.put('/:id', taskController.updateTask);
router.delete('/:id', taskController.deleteTask);
router.patch('/:id/status', taskController.updateTaskStatus);
// task.routes.js
router.patch("/schedules/:scheduleId/tasks/:taskItemId/status", taskController.updateEmbeddedTaskStatus);


module.exports = router;
