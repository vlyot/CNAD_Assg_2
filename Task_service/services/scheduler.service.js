// task_service/services/scheduler.service.js
const Schedule = require('../models/schedule.model');
const Alert = require('../models/alert.model');
const Task = require('../models/task.model');
// Load User stub model to satisfy Mongoose references
const User = require('../models/user.model');
const notificationService = require('./notification.service');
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

class SchedulerService {
  constructor() {
    this.isRunning = false;
    this.intervalId = null;
    this.lastResetDate = null;
  }

  // Start the scheduler
  start() {
    if (this.isRunning) {
      console.log('Scheduler is already running');
      return;
    }

    console.log('Starting task scheduler...');
    this.isRunning = true;

    // Check for due tasks every minute
    this.intervalId = setInterval(async () => {
      await this.checkDailyReset();
      await this.checkAndCreateAlerts();
      await this.checkSnoozeExpiry();
    }, 60000); // 1 minute

    // Run immediately on start
    this.checkDailyReset();
    this.checkAndCreateAlerts();
    this.checkSnoozeExpiry();
  }

  // Stop the scheduler
  stop() {
    if (!this.isRunning) {
      console.log('Scheduler is not running');
      return;
    }

    console.log('Stopping task scheduler...');
    this.isRunning = false;

    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  // Check if it's a new day and reset all completed/missed tasks to pending
  async checkDailyReset() {
    try {
      const now = new Date();
      const currentDate = now.toISOString().split('T')[0]; // YYYY-MM-DD

      // Skip if we already reset today
      if (this.lastResetDate === currentDate) {
        return;
      }

      console.log(`[Daily Reset] New day detected: ${currentDate}. Starting daily task reset...`);

      // Reset all tasks with status 'completed', 'missed', or 'snoozed' back to 'pending'
      // This allows recurring tasks (everyday or specific days of the week) to reset each day
      const result = await Schedule.updateMany(
        {
          isActive: true,
          'schedule.status': { $in: ['completed', 'missed', 'snoozed'] }
        },
        {
          $set: {
            'schedule.$[elem].status': 'pending'
          }
        },
        {
          arrayFilters: [
            { 'elem.status': { $in: ['completed', 'missed', 'snoozed'] } }
          ]
        }
      );

      this.lastResetDate = currentDate;
      console.log(`[Daily Reset] Successfully reset ${result.modifiedCount} schedules. Tasks are now pending for ${currentDate}.`);

    } catch (error) {
      console.error('[Daily Reset] Error resetting tasks:', error);
    }
  }

  // Check schedules and create alerts — scans every embedded task's own time
  async checkAndCreateAlerts() {
    try {
      const now = new Date();
      const todayDow = now.getDay() === 0 ? 7 : now.getDay(); // 1=Mon … 7=Sun
      const nowH = now.getHours();
      const nowM = now.getMinutes();

      // Load ALL active schedules — we filter per-item below
      const activeSchedules = await Schedule.find({ isActive: true });

      for (const schedule of activeSchedules) {
        const items = schedule.schedule || [];

        for (const item of items) {
          if (['completed', 'missed'].includes(item.status)) continue;
          if (!item.taskId) continue;

          // Day-of-week gate: skip items not scheduled for today
          const itemDays = Array.isArray(item.days) && item.days.length > 0
            ? item.days
            : schedule.days;
          if (!itemDays.includes(todayDow)) continue;

          // Time gate: fire if the task time fell within the last 120 seconds.
          // 120 s covers two full scheduler ticks so that no task slips through
          // even if setInterval drifts.  The 5-minute duplicate guard below
          // prevents double-firing.
          // item.time is local HH:MM as entered by the admin browser;
          // tzOffsetMinutes converts it to true UTC for comparison.
          const [itemH, itemM] = item.time.split(':').map(Number);
          const offset = item.tzOffsetMinutes || 0;
          const itemEpoch = new Date(now);
          itemEpoch.setUTCHours(itemH, itemM, 0, 0);
          itemEpoch.setUTCMinutes(itemEpoch.getUTCMinutes() + offset);
          const diffSeconds = (now - itemEpoch) / 1000;
          if (diffSeconds < 0 || diffSeconds > 120) continue;

          // Duplicate guard: no reminder/pending alert for this task in the last 5 min
          const existingAlert = await Alert.findOne({
            taskId: item.taskId,
            scheduleId: schedule._id,
            type: 'reminder',
            status: { $nin: ['acknowledged', 'dismissed'] },
            createdAt: { $gte: new Date(now.getTime() - 300000) }
          });
          if (existingAlert) continue;

          // Validate task still exists in Task collection
          const taskExists = await Task.findById(item.taskId).select('_id').lean();
          if (!taskExists) {
            console.log(`[Scheduler] Skipping alert for deleted task ${item.taskId}`);
            continue;
          }

          const taskName = item.name || 'Task';
          const taskDesc = item.description || '';

          const alert = new Alert({
            userId: schedule.userId,
            taskId: item.taskId,
            scheduleId: schedule._id,
            type: 'reminder',
            title: `Task Reminder: ${taskName}`,
            taskName,
            message: `It's time to ${taskName.toLowerCase()}. ${taskDesc}`,
            scheduledTime: itemEpoch,
            taskIcon: item.icon || iconForCategory(item.category)
          });

          await alert.save();
          console.log(`Created alert for task "${taskName}" (${item.time}) for user ${schedule.userId}`);

          notificationService.emitResidentAlert(schedule.userId, alert);
        }
      }

      // Check for overdue tasks
      await this.checkOverdueTasks(now);

    } catch (error) {
      console.error('Error in scheduler:', error);
    }
  }

  // Check for overdue tasks — item is overdue when its scheduled time is 15+ min in the past
  async checkOverdueTasks(now) {
    try {
      const todayDow = now.getDay() === 0 ? 7 : now.getDay();

      const activeSchedules = await Schedule.find({ isActive: true });

      for (const schedule of activeSchedules) {
        const items = schedule.schedule || [];

        for (const item of items) {
          if (['completed', 'missed'].includes(item.status)) continue;
          if (!item.taskId) continue;

          // Day-of-week gate
          const itemDays = Array.isArray(item.days) && item.days.length > 0
            ? item.days
            : schedule.days;
          if (!itemDays.includes(todayDow)) continue;

          // Item is overdue if its time is 15+ minutes in the past.
          // Apply tzOffsetMinutes (same local→UTC conversion as the reminder loop).
          const [itemH, itemM] = item.time.split(':').map(Number);
          const offset = item.tzOffsetMinutes || 0;
          const itemEpoch = new Date(now);
          itemEpoch.setUTCHours(itemH, itemM, 0, 0);
          itemEpoch.setUTCMinutes(itemEpoch.getUTCMinutes() + offset);
          const overdueSeconds = (now - itemEpoch) / 1000;
          if (overdueSeconds < 900) continue; // not yet overdue (< 15 min)

          // 20-minute cutoff: mark as missed and stop alerting
          if (overdueSeconds > 1200) {
            if (item.status !== 'missed') {
              await Schedule.updateOne(
                { _id: schedule._id, 'schedule._id': item._id },
                { $set: { 'schedule.$.status': 'missed' } }
              );
              console.log(`Task "${item.name}" marked as missed (20+ min overdue)`);
            }
            continue;
          }

          // Duplicate guard: no unresolved overdue alert in the last 60 min
          const sixtyMinutesAgo = new Date(now.getTime() - 3600000);
          const existingOverdueAlert = await Alert.findOne({
            taskId: item.taskId,
            scheduleId: schedule._id,
            type: 'overdue',
            status: { $nin: ['acknowledged', 'dismissed'] },
            createdAt: { $gte: sixtyMinutesAgo }
          });
          if (existingOverdueAlert) continue;

          // Validate task still exists in Task collection
          const taskExists = await Task.findById(item.taskId).select('_id').lean();
          if (!taskExists) {
            console.log(`[Scheduler] Skipping overdue alert for deleted task ${item.taskId}`);
            continue;
          }

          const taskName = item.name || 'Task';

          // Fetch username for staff message
          const username = await fetchUsername(schedule.userId);

          const alert = new Alert({
            userId: schedule.userId,
            taskId: item.taskId,
            scheduleId: schedule._id,
            type: 'overdue',
            title: `Task Overdue: ${taskName}`,
            taskName,
            username,
            message: `You missed your scheduled task: ${taskName}. Please complete it as soon as possible.`,
            staffMessage: `${username} missed their scheduled task: ${taskName}. Please follow up as soon as possible.`,
            scheduledTime: itemEpoch,
            taskIcon: item.icon || iconForCategory(item.category),
            isStaffNotified: true
          });

          await alert.save();
          console.log(`Created overdue alert for task "${taskName}" (${item.time}) for user ${schedule.userId}`);

          notificationService.emitStaffAlert(alert);
          notificationService.emitResidentAlert(schedule.userId, alert);
        }
      }

    } catch (error) {
      console.error('Error checking overdue tasks:', error);
    }
  }

  // Check for snoozed alerts that should reappear
  async checkSnoozeExpiry() {
    try {
      const now = new Date();

      // Find alerts where snooze period ended
      const expiredSnoozes = await Alert.find({
        status: 'snoozed',
        snoozedUntil: { $lte: now },
        isVisible: false
      });

      for (const alert of expiredSnoozes) {
        await alert.reappearAfterSnooze();
        console.log(`Alert ${alert._id} reappeared after snooze for user ${alert.userId}`);

        // Emit WebSocket event to resident tablet
        notificationService.emitResidentAlert(alert.userId, alert);
      }

      if (expiredSnoozes.length > 0) {
        console.log(`Checked snooze expiry: ${expiredSnoozes.length} alerts reappeared`);
      }
    } catch (error) {
      console.error('Error checking snooze expiry:', error);
    }
  }

  // Get scheduler status
  getStatus() {
    return {
      isRunning: this.isRunning,
      intervalId: this.intervalId
    };
  }
}

module.exports = new SchedulerService();
