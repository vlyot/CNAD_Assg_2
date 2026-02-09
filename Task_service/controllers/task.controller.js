// task_service/controllers/task.controller.js
const Task = require('../models/task.model');
const Schedule = require('../models/schedule.model');
const Alert = require('../models/alert.model');
// Load User stub model to satisfy Mongoose references
const User = require('../models/user.model');
const notificationService = require('../services/notification.service');
const { iconForCategory } = require('../constants/iconMap');
const fetch = require('node-fetch');

// Helper function to fetch username from Account Service
async function fetchUsername(userId) {
  try {
    const response = await fetch(`http://localhost:3001/api/users/${userId}`);
    if (!response.ok) {
      console.warn(`Failed to fetch username for userId ${userId}`);
      return 'Unknown User';
    }
    const userData = await response.json();
    return userData.username || 'Unknown User';
  } catch (error) {
    console.error(`Error fetching username for userId ${userId}:`, error.message);
    return 'Unknown User';
  }
}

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

// Get all schedules
exports.getAllSchedules = async (req, res) => {
  try {
    const schedules = await Schedule.find().sort({ createdAt: -1 });

    res.status(200).json(schedules);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.createSchedule = async (req, res) => {
  try {
    const schedule = await Schedule.create(req.body);
    res.status(201).json(schedule);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

exports.createTask = async (req, res) => {
  try {
    const taskData = {
      ...req.body,
      createdBy: req.user ? req.user.id : null
    };

    const task = await Task.create(taskData);

    // If schedule is provided, upsert and push task into schedule.tasks
    if (req.body.schedule) {
      const residentUserId = req.body.schedule.userId ?? req.body.userId;

      if (!residentUserId) {
        return res.status(400).json({ message: "Resident userId is required" });
      }

      const scheduleItem = {
        taskId: task._id,
        name: task.name,
        description: task.description,
        category: task.category,
        icon: task.icon || '',
        priority: task.priority,
        status: task.status,
        time: req.body.schedule.time,                       // task time (local HH:MM)
        days: req.body.schedule.days || [1,2,3,4,5,6,7],
        time_taken: task.time_taken || 0,
        tzOffsetMinutes: req.body.schedule.tzOffsetMinutes || 0,
      };

      await Schedule.findOneAndUpdate(
        {
          userId: residentUserId,
          type: req.body.schedule.type || "daily",
          isActive: true,
        },
        {
          $setOnInsert: {
            userId: residentUserId,
            type: req.body.schedule.type || "daily",
            time: req.body.schedule.time || "00:00",         // schedule doc needs time (required)
            days: req.body.schedule.days || [1,2,3,4,5,6,7],
            isActive: true,
            startDate: new Date(),
          },
          $addToSet: { schedule: scheduleItem }
        },
        { upsert: true }
      );

      // Re-fetch as a live Mongoose document so we can trigger the pre-save
      // hook that recalculates nextTrigger.  findOneAndUpdate bypasses hooks.
      const scheduleDoc = await Schedule.findOne({
        userId: residentUserId,
        type: req.body.schedule.type || "daily",
        isActive: true,
      });
      scheduleDoc.calculateNextTrigger();
      await scheduleDoc.save();

      // If the new task's time is already due (within 60 s) or overdue (15+ min),
      // create and emit an alert immediately so the resident isn't left waiting
      // for the next scheduler tick.
      const now = new Date();
      const [tH, tM] = (req.body.schedule.time || '00:00').split(':').map(Number);
      const tzOffset = req.body.schedule.tzOffsetMinutes || 0;
      const taskEpoch = new Date(now);
      taskEpoch.setUTCHours(tH, tM, 0, 0);
      taskEpoch.setUTCMinutes(taskEpoch.getUTCMinutes() + tzOffset); // local → UTC
      const diffSeconds = (now - taskEpoch) / 1000;

      console.log(`[createTask] Immediate alert check: taskTime=${req.body.schedule.time}, now=${now.toTimeString()}, diffSeconds=${diffSeconds}`);

      // Helper: create + emit alert for this task at the given moment
      const fireAlert = async (atTime) => {
        const isOverdue = ((atTime - taskEpoch) / 1000) >= 900;
        const alertType = isOverdue ? 'overdue' : 'reminder';

        const existing = await Alert.findOne({
          taskId: task._id,
          scheduleId: scheduleDoc._id,
          type: alertType,
          status: { $nin: ['acknowledged', 'dismissed'] },
        });
        if (existing) {
          console.log(`[createTask] Alert already exists, skipping: ${existing._id}`);
          return;
        }

        const taskName = task.name || 'Task';

        // Fetch username for staff message (only for overdue alerts)
        const username = isOverdue ? await fetchUsername(residentUserId) : '';

        const alert = new Alert({
          userId: residentUserId,
          taskId: task._id,
          scheduleId: scheduleDoc._id,
          type: alertType,
          title: isOverdue ? `Task Overdue: ${taskName}` : `Task Reminder: ${taskName}`,
          taskName,
          username,
          message: isOverdue
            ? `You missed your scheduled task: ${taskName}. Please complete it as soon as possible.`
            : `It's time to ${taskName.toLowerCase()}. ${task.description || ''}`,
          staffMessage: isOverdue
            ? `${username} missed their scheduled task: ${taskName}. Please follow up as soon as possible.`
            : '',
          scheduledTime: atTime,
          taskIcon: task.icon || iconForCategory(task.category),
          isStaffNotified: isOverdue,
        });
        await alert.save();
        console.log(`[createTask] Alert saved: ${alert._id}, emitting to userId: ${residentUserId}`);

        if (isOverdue) {
          notificationService.emitStaffAlert(alert);
        }
        notificationService.emitResidentAlert(residentUserId, alert);
      };

      if (diffSeconds >= 0) {
        // Task time already passed — fire immediately
        console.log(`[createTask] Task time has passed (diffSeconds=${diffSeconds}), firing now`);
        await fireAlert(taskEpoch);
      } else if (diffSeconds >= -120) {
        // Task time is within the next 120 seconds — schedule a delayed fire
        // so the resident gets the alert right on time, regardless of whether
        // the scheduler tick happens to align.
        const delayMs = Math.abs(diffSeconds) * 1000;
        console.log(`[createTask] Task time is ${Math.round(Math.abs(diffSeconds))}s away, scheduling alert in ${delayMs}ms`);
        setTimeout(() => fireAlert(taskEpoch), delayMs);
      } else {
        console.log(`[createTask] Task time is ${Math.round(Math.abs(diffSeconds))}s away, scheduler will handle it`);
      }

      return res.status(201).json({ task, schedule: scheduleDoc });
    }



    return res.status(201).json(task);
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

exports.getResidentSchedule = async (req, res) => {
  try {
    const { userId, isActive } = req.query;

    // Lazy-init: guarantee at least one active schedule doc exists for this user.
    // $setOnInsert is a no-op when the doc already exists.
    if (userId) {
      await Schedule.findOneAndUpdate(
        { userId, isActive: true },
        {
          $setOnInsert: {
            userId,
            type: 'daily',
            time: '00:00',
            days: [1, 2, 3, 4, 5, 6, 7],
            isActive: true,
            schedule: [],
          },
        },
        { upsert: true }
      );
    }

    const filter = {};
    if (userId) filter.userId = userId;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const schedules = await Schedule.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    res.status(200).json(schedules);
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
    if (!task) return res.status(404).json({ message: "Task not found" });

    // Remove from Schedule embedded arrays
    await Schedule.updateMany(
      { "schedule.taskId": task._id },
      { $pull: { schedule: { taskId: task._id } } }
    );

    // CASCADE DELETE: Remove all associated alerts to prevent ghost alerts
    const deletedAlerts = await Alert.deleteMany({ taskId: task._id });
    console.log(`[deleteTask] Deleted ${deletedAlerts.deletedCount} alerts for task ${task._id}`);

    res.status(200).json({
      message: "Task deleted successfully",
      deletedAlerts: deletedAlerts.deletedCount
    });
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

exports.updateEmbeddedTaskStatus = async (req, res) => {
  try {
    const { scheduleId, taskItemId } = req.params;
    const { status } = req.body;

    if (!['pending', 'in_progress', 'completed', 'snoozed', 'missed'].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const updated = await Schedule.findOneAndUpdate(
      { _id: scheduleId, "schedule._id": taskItemId },
      {
        $set: {
          "schedule.$.status": status
        }
      },
      { new: true }
    );

    if (!updated) return res.status(404).json({ message: "Schedule/task not found" });

    res.status(200).json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update time and/or days on a single embedded schedule task
exports.updateEmbeddedTaskFields = async (req, res) => {
  try {
    const { scheduleId, taskItemId } = req.params;
    const { time, days, tzOffsetMinutes } = req.body;

    if (!time && !days) {
      return res.status(400).json({ message: "At least one of 'time' or 'days' is required" });
    }

    if (time !== undefined) {
      if (!/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(time)) {
        return res.status(400).json({ message: `'${time}' is not a valid time format (HH:MM)` });
      }
    }

    if (days !== undefined) {
      if (!Array.isArray(days) || days.length === 0 || !days.every(d => d >= 1 && d <= 7)) {
        return res.status(400).json({ message: "days must be a non-empty array of integers 1–7" });
      }
    }

    const setFields = {};
    if (time !== undefined) {
      setFields["schedule.$.time"] = time;
      setFields["schedule.$.tzOffsetMinutes"] = tzOffsetMinutes || 0;
    }
    if (days !== undefined) setFields["schedule.$.days"] = days;

    const updated = await Schedule.findOneAndUpdate(
      { _id: scheduleId, "schedule._id": taskItemId },
      { $set: setFields },
      { new: true }
    );

    if (!updated) return res.status(404).json({ message: "Schedule or task item not found" });

    res.status(200).json(updated);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get user's timetable
exports.getUserTimetable = async (req, res) => {
  try {
    const { userId } = req.params;
    const { date } = req.query;

    console.log(`[getUserTimetable] Fetching for userId: ${userId}, date: ${date}`);

    const targetDate = date ? new Date(date) : new Date();
    // Set to end of day to ensure startDate comparison works correctly
    const endOfDay = new Date(targetDate);
    endOfDay.setHours(23, 59, 59, 999);
    const dayOfWeek = targetDate.getDay() === 0 ? 7 : targetDate.getDay(); // Sun -> 7

    const schedules = await Schedule.find({
      isActive: true,
      $and: [
        { $or: [{ userId }, { userId: null }, { userId: { $exists: false } }] },
        { $or: [{ startDate: { $lte: endOfDay } }, { startDate: { $exists: false } }] },
        { $or: [{ endDate: { $gte: targetDate } }, { endDate: { $exists: false } }] }
      ]
    }).lean();

    // Flatten embedded tasks into rows for the UI
    const rows = schedules.flatMap((s) => {
      const tasks = Array.isArray(s.schedule) ? s.schedule : [];
      return tasks
        .filter((t) => {
          const tDays = Array.isArray(t.days) ? t.days : s.days;
          return !tDays || tDays.includes(dayOfWeek);
        })
        .map((t) => ({
          _id: `${s._id}:${t._id}`,
          scheduleId: s._id,
          taskItemId: t._id,
          userId: s.userId,
          time: t.time,
          days: t.days,
          task: t
        }));
    });
    rows.sort((a, b) => (a.time || "").localeCompare(b.time || ""));
    res.status(200).json(rows);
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

    // Mark the embedded task as completed in the schedule
    // This ensures the resident dashboard shows the task as completed
    if (alert.scheduleId && alert.taskId) {
      await Schedule.updateOne(
        {
          _id: alert.scheduleId,
          'schedule.taskId': alert.taskId
        },
        {
          $set: {
            'schedule.$.status': 'completed'
          }
        }
      );
    }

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

// DEV-ONLY: Receive frontend debug logs
exports.receiveFrontendLogs = async (req, res) => {
  if (process.env.NODE_ENV === 'production') {
    return res.status(403).json({ message: 'Not available in production' });
  }

  try {
    const { type, data } = req.body;
    console.log(`[Frontend Debug] ${type}:`, JSON.stringify(data, null, 2));
    
    // Special handling for dashboard tasks
    if (type === 'dashboard_tasks') {
      console.log(`[Frontend Debug] Task Summary:`);
      console.log(`  - Total tasks: ${data.totalTasks}`);
      console.log(`  - Dishes tasks: ${data.dishesTasksCount}`);
      console.log(`  - Completed tasks: ${data.completedTasks.length}`);
      console.log(`  - Upcoming tasks: ${data.upcomingTasks.length}`);
      
      if (data.dishesTasksCount > 0) {
        console.log(`[Frontend Debug] Dishes tasks found:`, data.dishesTasks);
      } else {
        console.log(`[Frontend Debug] ❌ No dishes tasks found in frontend!`);
        console.log(`[Frontend Debug] All tasks:`, data.tasks.map(t => `${t.name} (${t.status})`));
      }
    }
    
    res.status(200).json({ received: true });
  } catch (error) {
    console.error('[receiveFrontendLogs] Error:', error);
    res.status(500).json({ message: error.message });
  }
};

// CASCADE DELETE: Delete all user data (tasks, schedules, alerts)
exports.deleteUserData = async (req, res) => {
  try {
    const { userId } = req.params;

    console.log(`[deleteUserData] Deleting all data for userId: ${userId}`);

    // Delete all tasks created by or assigned to this user
    const tasksResult = await Task.deleteMany({
      $or: [
        { userId },
        { assignedTo: userId },
        { createdBy: userId }
      ]
    });
    console.log(`[deleteUserData] Deleted ${tasksResult.deletedCount} tasks`);

    // Delete all schedules for this user
    const schedulesResult = await Schedule.deleteMany({ userId });
    console.log(`[deleteUserData] Deleted ${schedulesResult.deletedCount} schedules`);

    // Delete all alerts for this user
    const alertsResult = await Alert.deleteMany({ userId });
    console.log(`[deleteUserData] Deleted ${alertsResult.deletedCount} alerts`);

    res.status(200).json({
      message: 'User data deleted successfully',
      deletedTasks: tasksResult.deletedCount,
      deletedSchedules: schedulesResult.deletedCount,
      deletedAlerts: alertsResult.deletedCount
    });
  } catch (error) {
    console.error('[deleteUserData] Error:', error);
    res.status(500).json({ message: error.message });
  }
};
