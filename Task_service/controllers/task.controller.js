// task_service/controllers/task.controller.js
const Task = require('../models/task.model');
const Schedule = require('../models/schedule.model');
const Alert = require('../models/alert.model');
// Load User stub model to satisfy Mongoose references
const User = require('../models/user.model');
const notificationService = require('../services/notification.service');

// Get all tasks
exports.getAllTasks = async (req, res) => {
  try {
    const filter = {}; // no filter by default

    const { userId, status, category } = req.query;

    if (userId) filter.userId = userId;
    if (status) filter.status = status;
    if (category) filter.category = category;

    const tasks = await Task.find(filter).sort({ createdAt: -1 });

    res.status(200).json(tasks);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};


// Create a new task (for staff)
exports.createTask = async (req, res) => {
  try {
    // Add createdBy from authenticated user
    const taskData = {
      ...req.body,
      createdBy: req.user ? req.user.id : null
    };
    
    const task = new Task(taskData);
    await task.save();
    
    // If schedule is provided, create it
    if (req.body.schedule) {
      const scheduleData = {
        taskId: task._id,
        userId: req.body.schedule.userId,
        type: req.body.schedule.type || 'daily',
        time: req.body.schedule.time,
        days: req.body.schedule.days || [1, 2, 3, 4, 5, 6, 7],
        startDate: req.body.schedule.startDate || new Date(),
        endDate: req.body.schedule.endDate,
        isActive: req.body.schedule.isActive !== false
      };
      
      const schedule = new Schedule(scheduleData);
      await schedule.save();
      
      // Return task with schedule
      task.schedule = schedule;
    }
    
    res.status(201).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get task by ID
exports.getTaskById = async (req, res) => {
  try {
    const task = await Task.findById(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }
    res.status(200).json(task);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update task
exports.updateTask = async (req, res) => {
  try {
    const task = await Task.findByIdAndUpdate(
      req.params.id,
      { ...req.body, updatedAt: Date.now() },
      { new: true }
    );
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }
    res.status(200).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Delete task
exports.deleteTask = async (req, res) => {
  try {
    const task = await Task.findByIdAndDelete(req.params.id);
    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }
    res.status(200).json({ message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update task status
exports.updateTaskStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['pending', 'in_progress', 'completed', 'snoozed', 'missed'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }

    const task = await Task.findByIdAndUpdate(
      req.params.id,
      { status, updatedAt: Date.now() },
      { new: true }
    );

    if (!task) {
      return res.status(404).json({ message: 'Task not found' });
    }

    res.status(200).json(task);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Get user's timetable for a specific date
exports.getUserTimetable = async (req, res) => {
  try {
    const { userId } = req.params;
    const { date } = req.query;

    console.log(`[getUserTimetable] Fetching for userId: ${userId}, date: ${date}`);

    const targetDate = date ? new Date(date) : new Date();
    const dayOfWeek = targetDate.getDay() === 0 ? 7 : targetDate.getDay(); // Sun -> 7

    console.log(`[getUserTimetable] Target date: ${targetDate}, Day of week: ${dayOfWeek}`);

    const query = {
      isActive: true,
      days: { $in: [dayOfWeek] },
      $and: [
        // user filter
        {
          $or: [
            { userId: userId },
            { userId: null },
            { userId: { $exists: false } }
          ]
        },
        // startDate filter
        {
          $or: [
            { startDate: { $lte: targetDate } },
            { startDate: { $exists: false } }
          ]
        },
        // endDate filter
        {
          $or: [
            { endDate: { $gte: targetDate } },
            { endDate: { $exists: false } }
          ]
        }
      ]
    };

    console.log('[getUserTimetable] Executing query...');

    // Step 1: Find schedules without populate first
    const schedulesRaw = await Schedule.find(query).sort({ time: 1 });
    console.log(`[getUserTimetable] Found ${schedulesRaw.length} schedules (before populate)`);

    if (schedulesRaw.length === 0) {
      console.log('[getUserTimetable] No schedules found, returning empty array');
      return res.status(200).json([]);
    }

    // Step 2: Try to populate
    let schedules;
    try {
      console.log('[getUserTimetable] Attempting to populate taskId...');
      schedules = await Schedule.find(query)
        .populate('taskId')
        .sort({ time: 1 });
      console.log(`[getUserTimetable] Populate successful, got ${schedules.length} schedules`);
    } catch (populateError) {
      console.error('[getUserTimetable] Populate failed:', populateError.message);
      // Fallback: return schedules without populated taskId
      console.log('[getUserTimetable] Returning schedules without populated task data');
      schedules = schedulesRaw;
    }

    // Step 3: Filter out schedules with null taskId (if populate failed)
    const validSchedules = schedules.filter(s => s.taskId);
    if (validSchedules.length < schedules.length) {
      console.warn(`[getUserTimetable] ${schedules.length - validSchedules.length} schedules have null/invalid taskId`);
    }

    console.log(`[getUserTimetable] Returning ${validSchedules.length} valid schedules`);
    res.status(200).json(validSchedules);

  } catch (error) {
    console.error("[getUserTimetable] Critical error:", error);
    console.error("[getUserTimetable] Stack:", error.stack);
    console.error("[getUserTimetable] Error name:", error.name);
    console.error("[getUserTimetable] Error code:", error.code);
    res.status(500).json({
      message: error.message,
      name: error.name,
      code: error.code,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
};

// Get user alerts
exports.getUserAlerts = async (req, res) => {
  try {
    const { userId } = req.params;
    const { status, type } = req.query;
    
    const filter = { userId };
    if (status) filter.status = status;
    if (type) filter.type = type;
    
    const alerts = await Alert.find(filter)
      .populate('taskId', 'name description category')
      .populate('scheduleId', 'time days')
      .sort({ scheduledTime: -1 });
    
    res.status(200).json(alerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Create alert
exports.createAlert = async (req, res) => {
  try {
    const alert = new Alert(req.body);
    await alert.save();
    
    const populatedAlert = await Alert.findById(alert._id)
      .populate('taskId', 'name description category')
      .populate('scheduleId', 'time days');

    res.status(201).json(populatedAlert);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Acknowledge alert
exports.acknowledgeAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'Alert not found' });
    }

    await alert.acknowledge();

    // Emit WebSocket event to notify staff dashboards
    notificationService.emitAlertUpdate(alert._id, alert.status);

    res.status(200).json(alert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Dismiss alert
exports.dismissAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.id);
    if (!alert) {
      return res.status(404).json({ message: 'Alert not found' });
    }

    await alert.dismiss();

    // Emit WebSocket event to notify staff dashboards
    notificationService.emitAlertUpdate(alert._id, alert.status);

    res.status(200).json(alert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Snooze alert (15-min postpone, 1× limit)
exports.snoozeAlert = async (req, res) => {
  try {
    const { alertId } = req.params;

    const alert = await Alert.findById(alertId);
    if (!alert) {
      return res.status(404).json({ message: 'Alert not found' });
    }

    if (!alert.canSnooze()) {
      return res.status(400).json({
        message: 'Alert cannot be snoozed (already snoozed or dismissed)',
        snoozeCount: alert.snoozeCount,
        status: alert.status
      });
    }

    await alert.snooze();

    res.status(200).json({
      message: 'Alert snoozed for 15 minutes',
      alert: {
        _id: alert._id,
        snoozedUntil: alert.snoozedUntil,
        snoozeCount: alert.snoozeCount,
        isVisible: alert.isVisible,
        status: alert.status,
        taskName: alert.title,
        taskIcon: alert.taskIcon || '📋'
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get staff-facing alerts (overdue tasks only)
exports.getStaffAlerts = async (req, res) => {
  try {
    const alerts = await Alert.find({
      isStaffNotified: true,
      status: { $nin: ['dismissed', 'acknowledged'] }
    })
    .populate('taskId', 'name description category')
    .populate('scheduleId', 'time days')
    .sort({ createdAt: -1 })
    .limit(50);

    res.status(200).json(alerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get snooze statistics for a user (abuse detection)
exports.getSnoozeStats = async (req, res) => {
  try {
    const { userId } = req.params;
    const { startDate, endDate } = req.query;

    const query = { userId };
    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) query.createdAt.$gte = new Date(startDate);
      if (endDate) query.createdAt.$lte = new Date(endDate);
    }

    const totalAlerts = await Alert.countDocuments(query);
    const snoozedAlerts = await Alert.countDocuments({
      ...query,
      snoozeCount: { $gt: 0 }
    });

    const snoozeRate = totalAlerts > 0
      ? Math.round((snoozedAlerts / totalAlerts) * 100)
      : 0;

    res.status(200).json({
      userId,
      totalAlerts,
      snoozedAlerts,
      snoozeRate,
      warningThreshold: 50,
      needsAttention: snoozeRate > 50
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// DEV-ONLY: Force snooze expiry so the scheduler reappears the alert
// within its next 60-second tick — avoids waiting the full 15 minutes
// in manual tests. Blocked entirely in production.
exports.expireSnoozeTesting = async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ message: 'Not available in production' });
  }

  try {
    const alert = await Alert.findById(req.params.alertId);
    if (!alert) {
      return res.status(404).json({ message: 'Alert not found' });
    }
    if (alert.status !== 'snoozed') {
      return res.status(400).json({
        message: 'Alert is not currently snoozed',
        status: alert.status
      });
    }

    // Move snoozedUntil to the past. The scheduler's existing
    // checkSnoozeExpiry() queries { status:'snoozed', snoozedUntil:{$lte:now} }
    // and will call reappearAfterSnooze() + emit ALERT_VISIBLE on next tick.
    alert.snoozedUntil = new Date(Date.now() - 1000);
    await alert.save();

    res.status(200).json({
      message: 'Snooze expiry forced. Scheduler will reappear this alert within 60s.',
      alert: { _id: alert._id, snoozedUntil: alert.snoozedUntil, status: alert.status }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
