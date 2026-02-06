// Task_service/services/notification.service.js

/**
 * Notification Service - Centralized WebSocket event emitter
 *
 * Purpose: Emit real-time alerts to connected clients (staff and residents)
 * Events:
 *  - ALERT_CREATED: Broadcast to all staff when task becomes overdue (15+ min)
 *  - ALERT_VISIBLE: Send to specific resident when alert should appear (due or snooze expired)
 *  - ALERT_UPDATED: Notify when alert acknowledged/dismissed
 */

class NotificationService {
  constructor() {
    this.app = null;
  }

  /**
   * Initialize with Express app that has WebSocket broadcast functions
   * @param {Object} app - Express app with locals.broadcastToStaff and locals.sendToResident
   */
  init(app) {
    this.app = app;
    console.log('[NotificationService] Initialized');
  }

  /**
   * Emit staff alert when task becomes overdue (15+ min)
   * @param {Object} alert - Alert document from database
   */
  emitStaffAlert(alert) {
    if (!this.app || !this.app.locals.broadcastToStaff) {
      console.warn('[NotificationService] Cannot emit staff alert - WebSocket not initialized');
      return;
    }

    const payload = {
      type: 'ALERT_CREATED',
      alert: {
        _id: alert._id.toString(),
        userId: alert.userId,
        username: alert.username,
        taskName: alert.taskName || alert.title,
        message: alert.staffMessage || alert.message, // Use staffMessage for staff alerts
        scheduledTime: alert.scheduledTime,
        createdAt: alert.createdAt
      }
    };

    this.app.locals.broadcastToStaff(payload);
    console.log(`[NotificationService] Emitted ALERT_CREATED to staff for user ${alert.userId}`);
  }

  /**
   * Emit resident alert when task due or snooze expired
   * @param {String} userId - Target resident user ID
   * @param {Object} alert - Alert document from database
   */
  emitResidentAlert(userId, alert) {
    if (!this.app || !this.app.locals.sendToResident) {
      console.warn('[NotificationService] Cannot emit resident alert - WebSocket not initialized');
      return;
    }

    const payload = {
      type: 'ALERT_VISIBLE',
      alert: {
        _id: alert._id.toString(),
        title: alert.title,
        message: alert.message,
        canSnooze: alert.canSnooze ? alert.canSnooze() : alert.snoozeCount < 1,
        snoozedUntil: alert.snoozedUntil,
        taskName: alert.taskName || alert.title,
        taskIcon: alert.taskIcon || '📋',
        // Send the ISO string directly - let the client format it in their timezone
        scheduledTime: alert.scheduledTime ? alert.scheduledTime.toISOString() : new Date().toISOString()
      }
    };

    this.app.locals.sendToResident(String(userId), payload);
    console.log(`[NotificationService] Emitted ALERT_VISIBLE to resident ${userId}`);
  }

  /**
   * Emit alert update when acknowledged or dismissed
   * @param {String} alertId - Alert ID
   * @param {String} status - New status (acknowledged/dismissed)
   */
  emitAlertUpdate(alertId, status) {
    if (!this.app || !this.app.locals.broadcastToStaff) {
      console.warn('[NotificationService] Cannot emit alert update - WebSocket not initialized');
      return;
    }

    const payload = {
      type: 'ALERT_UPDATED',
      alertId: alertId.toString(),
      status
    };

    this.app.locals.broadcastToStaff(payload);
    console.log(`[NotificationService] Emitted ALERT_UPDATED for alert ${alertId} (${status})`);
  }
}

// Export singleton instance
module.exports = new NotificationService();
