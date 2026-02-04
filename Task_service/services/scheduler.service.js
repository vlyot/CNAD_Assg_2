// task_service/services/scheduler.service.js
const Schedule = require('../models/schedule.model');
const Alert = require('../models/alert.model');
const Task = require('../models/task.model');
// Load User stub model to satisfy Mongoose references
const User = require('../models/user.model');
const notificationService = require('./notification.service');

class SchedulerService {
  constructor() {
    this.isRunning = false;
    this.intervalId = null;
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
      await this.checkAndCreateAlerts();
      await this.checkSnoozeExpiry();
    }, 60000); // 1 minute

    // Run immediately on start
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

  // Check schedules and create alerts
  async checkAndCreateAlerts() {
    try {
      const now = new Date();
      const oneMinuteFromNow = new Date(now.getTime() + 60000); // 1 minute from now

      // Find schedules that need to trigger alerts
      const dueSchedules = await Schedule.find({
        isActive: true,
        nextTrigger: { $lte: oneMinuteFromNow, $gte: now }
      })
      .populate('taskId');

      for (const schedule of dueSchedules) {
        await this.createAlertForSchedule(schedule, now);
        
        // Update next trigger time
        schedule.lastTriggered = now;
        schedule.calculateNextTrigger();
        await schedule.save();
      }

      // Check for overdue tasks
      await this.checkOverdueTasks(now);

    } catch (error) {
      console.error('Error in scheduler:', error);
    }
  }

  // Create alert for a schedule
  async createAlertForSchedule(schedule, now) {
    try {
      // Check if alert already exists for this schedule and time
      const existingAlert = await Alert.findOne({
        scheduleId: schedule._id,
        scheduledTime: {
          $gte: new Date(now.getTime() - 300000), // 5 minutes ago
          $lte: new Date(now.getTime() + 300000)  // 5 minutes from now
        }
      });

      if (existingAlert) {
        return; // Alert already created
      }

      // ✅ prefer embedded task
      const taskName = schedule.task?.name || schedule.taskId?.name || "Task";
      const taskDesc = schedule.task?.description || schedule.taskId?.description || "";

      // Create new alert
      const alert = new Alert({
        userId: schedule.userId,
        taskId: schedule.taskId?.id || schedule.taskId,
        scheduleId: schedule._id,
        type: 'reminder',
        title: `Task Reminder: ${taskName}`,
        message: `It's time to ${taskName.toLowerCase()}. ${taskDesc}`,
        scheduledTime: now,
        taskIcon: schedule.task?.icon || schedule.taskId?.icon || '📋'
      });

      await alert.save();
      console.log(`Created alert for task "${taskName}" for user ${schedule.userId}`);

      // Emit WebSocket event to resident tablet
      notificationService.emitResidentAlert(schedule.userId, alert);

    } catch (error) {
      console.error('Error creating alert:', error);
    }
  }

  // Check for overdue tasks and create alerts
  async checkOverdueTasks(now) {
    try {
      const fifteenMinutesAgo = new Date(now.getTime() - 900000); // 15 minutes ago

      // Find schedules that should have triggered 15 minutes ago but task is not completed
      const overdueSchedules = await Schedule.find({
        isActive: true,
        lastTriggered: { $lte: fifteenMinutesAgo }
      })
      .populate({
        path: 'taskId',
        match: { status: { $nin: ['completed'] } }
      });

      for (const schedule of overdueSchedules) {
        if (!schedule.taskId) continue; // Skip if task is completed

        // Check if overdue alert already exists
        const existingOverdueAlert = await Alert.findOne({
          scheduleId: schedule._id,
          type: 'overdue',
          status: { $nin: ['acknowledged', 'dismissed'] },
          createdAt: { $gte: fifteenMinutesAgo }
        });

        if (existingOverdueAlert) continue;

        const taskName = schedule.task?.name || schedule.taskId?.name || "Task";
        const taskDesc = schedule.task?.description || schedule.taskId?.description || "";

        // Create overdue alert with staff notification flag
        const alert = new Alert({
          userId: schedule.userId,
          taskId: schedule.taskId?.id || schedule.taskId,
          scheduleId: schedule._id,
          type: 'overdue',
          title: `Task Overdue: ${taskName}`,
          message: `You missed your scheduled task: ${taskName}. Please complete it as soon as possible.`,
          scheduledTime: now,
          taskIcon: schedule.task?.icon || schedule.taskId?.icon || '📋',
          isStaffNotified: true
        });

        await alert.save();
        console.log(`Created overdue alert for task "${taskName}" for user ${schedule.userId}`);

        // Emit WebSocket event to staff dashboard
        notificationService.emitStaffAlert(alert);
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
