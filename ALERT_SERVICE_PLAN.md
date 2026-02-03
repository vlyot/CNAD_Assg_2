# Alert Service Implementation Plan

## Overview

We're implementing a **minimal, focused alert system** that creates notifications when scheduled tasks are due, allows residents to snooze once (15 min), and notifies staff when tasks are missed (15+ min overdue).

**Key Decision**: Consolidate alerts into Task Service (Port 3002) since it already has advanced alert models. Alert Service (Port 3003) will be deprecated as its basic cron functionality is duplicated.

**Reusing Existing UI**: The polished task notification modal (bell icon + time + Lunch card + Snooze/Complete buttons) will be reused - no new UI needed, just backend integration.

---

## Core Functionality (Minimal MVP)

### What We're Building
1. **Alert Generation**: Scheduler creates alerts when tasks become due (based on Schedule.nextTrigger)
2. **Snooze**: Resident can snooze once per task (15 min), button disabled after use
3. **Staff Notifications**: When task 15+ min overdue, staff dashboard gets notified
4. **Alert Lifecycle**: pending → snoozed → acknowledged/dismissed

### What We're NOT Building (Out of Scope)
- ❌ Color-coded alert states (green/amber/red) - single UI design
- ❌ SMS/email notifications - WebSocket + in-app only
- ❌ Complex retry logic beyond existing exponential backoff
- ❌ Alert Service migration - just deprecate it
- ❌ Offline sync - existing IndexedDB sufficient

---

## Implementation Phases

### Phase 1: Backend Alert Infrastructure (Day 1-2)

#### 1.1 Enhance Alert Model
**File**: `Task_service/models/alert.model.js` (EXISTS - needs updates)

**Current State**: Has retry logic, status tracking, type enum
**Changes Needed**:
```javascript
// ADD these fields to existing schema
snoozeCount: { type: Number, default: 0, max: 1 },
snoozedUntil: { type: Date, default: null },
isStaffNotified: { type: Boolean, default: false },
audioPlayed: { type: Boolean, default: false },
isVisible: { type: Boolean, default: true } // Controls modal visibility
```

**Add methods**:
```javascript
// After existing methods (acknowledge, dismiss, incrementRetry)
alertSchema.methods.snooze = function() {
  if (this.snoozeCount >= 1) {
    throw new Error('Task already snoozed once');
  }
  this.status = 'snoozed';
  this.snoozedUntil = new Date(Date.now() + 15 * 60 * 1000); // +15 min
  this.snoozeCount += 1;
  this.isVisible = false; // Hide modal
  return this.save();
};

alertSchema.methods.canSnooze = function() {
  return this.snoozeCount < 1;
};

alertSchema.methods.reappearAfterSnooze = function() {
  this.status = 'pending';
  this.isVisible = true;
  return this.save();
};
```

**Why**: Enables 1× snooze limit, tracks modal visibility, supports staff notification filtering

---

#### 1.2 Enhanced Scheduler Service
**File**: `Task_service/services/scheduler.service.js` (EXISTS - needs enhancements)

**Current State**:
- Runs every 60 seconds
- `checkAndCreateAlerts()` - creates reminders when nextTrigger due
- `checkOverdueTasks()` - creates overdue alerts after 5 min

**Changes Needed**:

```javascript
// ADD new function (after checkOverdueTasks)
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

      // TODO Phase 2: Emit WebSocket event to tablet
      // notificationService.emitResidentAlert(alert.userId, alert);
    }
  } catch (error) {
    console.error('Error checking snooze expiry:', error);
  }
}

// UPDATE checkOverdueTasks threshold: 5 min → 15 min
async checkOverdueTasks(now) {
  const fifteenMinutesAgo = new Date(now.getTime() - 900000); // Changed from 300000 (5min)

  const overdueSchedules = await Schedule.find({
    isActive: true,
    lastTriggered: { $lte: fifteenMinutesAgo }
  })
  .populate({
    path: 'taskId',
    match: { status: { $nin: ['completed'] } }
  });

  for (const schedule of overdueSchedules) {
    if (!schedule.taskId) continue;

    const existingOverdueAlert = await Alert.findOne({
      scheduleId: schedule._id,
      type: 'overdue',
      status: { $nin: ['acknowledged', 'dismissed'] },
      createdAt: { $gte: fifteenMinutesAgo }
    });

    if (existingOverdueAlert) continue;

    // Create overdue alert with staff notification flag
    const alert = new Alert({
      userId: schedule.userId,
      taskId: schedule.taskId._id,
      scheduleId: schedule._id,
      type: 'overdue',
      title: `Task Overdue: ${schedule.taskId.name}`,
      message: `You missed your scheduled task: ${schedule.taskId.name}. Please complete it as soon as possible.`,
      scheduledTime: now,
      isStaffNotified: true // ADDED
    });

    await alert.save();
    console.log(`Created overdue alert for task "${schedule.taskId.name}" for user ${schedule.userId}`);

    // TODO Phase 2: Emit to staff dashboard
    // notificationService.emitStaffAlert(alert);
  }
}

// UPDATE start() to include snooze check
start() {
  if (this.isRunning) {
    console.log('Scheduler is already running');
    return;
  }

  console.log('Starting task scheduler...');
  this.isRunning = true;

  this.intervalId = setInterval(async () => {
    await this.checkAndCreateAlerts();
    await this.checkSnoozeExpiry(); // ADDED
  }, 60000);

  // Run immediately on start
  this.checkAndCreateAlerts();
  this.checkSnoozeExpiry(); // ADDED
}
```

**Why**:
- Snooze expiry check brings back modal after 15 min
- 15-min overdue threshold matches PRD requirements
- Staff notification flag enables filtering in dashboard

---

#### 1.3 New Alert Endpoints
**File**: `Task_service/controllers/task.controller.js` (EXISTS - append to end)

**Current State**: Has CRUD, status update, alert list endpoints
**Add to END of file** (after line ~200):

```javascript
// Snooze alert (resident action)
exports.snoozeAlert = async (req, res) => {
  try {
    const alert = await Alert.findById(req.params.alertId);

    if (!alert) {
      return res.status(404).json({ message: 'Alert not found' });
    }

    if (!alert.canSnooze()) {
      return res.status(400).json({
        message: 'Alert has already been snoozed once',
        snoozeCount: alert.snoozeCount
      });
    }

    await alert.snooze();

    res.status(200).json({
      message: 'Alert snoozed for 15 minutes',
      alert: {
        _id: alert._id,
        snoozedUntil: alert.snoozedUntil,
        snoozeCount: alert.snoozeCount,
        isVisible: alert.isVisible
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get staff-facing alerts (for dashboard feed)
exports.getStaffAlerts = async (req, res) => {
  try {
    const alerts = await Alert.find({
      isStaffNotified: true,
      status: { $nin: ['dismissed'] }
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

// Get snooze statistics for a user (dashboard metric)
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
      warningThreshold: 50, // Flag if >50%
      needsAttention: snoozeRate > 50
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
```

**File**: `Task_service/routes/task.routes.js` (EXISTS - append routes)

**Add after existing routes**:
```javascript
// Alert routes (APPEND to existing routes)
router.post('/alerts/:alertId/snooze', taskController.snoozeAlert);
router.get('/alerts/staff', taskController.getStaffAlerts);
router.get('/user/:userId/snooze-stats', taskController.getSnoozeStats);
```

**Why**:
- Snooze endpoint enables 15-min postpone with validation
- Staff alerts endpoint filters overdue tasks for dashboard
- Snooze stats enables >50% abuse detection

---

### Phase 2: Real-Time Notifications (Day 3-4) ✅ IMPLEMENTED

#### 2.1 WebSocket Server Setup
**File**: `Task_service/index.js` (EXISTS - add WebSocket)

**Current State**: Express server on port 3002
**Add after Express setup**:

```javascript
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const http = require('http'); // ADD
const WebSocket = require('ws'); // ADD - npm install ws
const taskRoutes = require('./routes/task.routes');
const schedulerService = require('./services/scheduler.service');

const app = express();
const PORT = process.env.PORT || 3002;

// Middleware
app.use(cors());
app.use(express.json());

// Routes
app.use('/api/tasks', taskRoutes);

// Health check
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'UP' });
});

// CREATE HTTP SERVER (wrap Express)
const server = http.createServer(app);

// WEBSOCKET SERVER
const wss = new WebSocket.Server({
  server,
  path: '/ws' // Access via ws://localhost:3002/ws
});

// Store connected clients by type
const clients = {
  staff: new Set(),
  residents: new Map() // Map<userId, WebSocket>
};

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const clientType = url.searchParams.get('type'); // 'staff' or 'resident'
  const userId = url.searchParams.get('userId'); // For resident connections

  if (clientType === 'staff') {
    clients.staff.add(ws);
    console.log('Staff client connected');
  } else if (clientType === 'resident' && userId) {
    clients.residents.set(userId, ws);
    console.log(`Resident ${userId} connected`);
  }

  ws.on('close', () => {
    if (clientType === 'staff') {
      clients.staff.delete(ws);
      console.log('Staff client disconnected');
    } else if (clientType === 'resident' && userId) {
      clients.residents.delete(userId);
      console.log(`Resident ${userId} disconnected`);
    }
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

// Export broadcast functions for scheduler
app.locals.broadcastToStaff = (data) => {
  clients.staff.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      client.send(JSON.stringify(data));
    }
  });
};

app.locals.sendToResident = (userId, data) => {
  const client = clients.residents.get(userId);
  if (client && client.readyState === WebSocket.OPEN) {
    client.send(JSON.stringify(data));
  }
};

// Connect to MongoDB
mongoose
  .connect(process.env.MONGODB_URI, {
    useNewUrlParser: true,
    useUnifiedTopology: true,
  })
  .then(() => {
    console.log('Connected to MongoDB');

    // Start scheduler
    schedulerService.start();

    // Start server (use 'server' not 'app')
    server.listen(PORT, () => {
      console.log(`Task Service running on port ${PORT}`);
      console.log(`WebSocket server running on ws://localhost:${PORT}/ws`);
    });
  })
  .catch((err) => {
    console.error(`MongoDB connection error: ${err.message}`);
    process.exit(1);
  });

module.exports = app;
```

**Dependencies**: `npm install ws` in Task_service

---

#### 2.2 Notification Service (Emit Events)
**File**: `Task_service/services/notification.service.js` (NEW)

**Create new file**:
```javascript
// Service to emit WebSocket notifications
class NotificationService {
  constructor() {
    this.app = null;
  }

  // Initialize with Express app (has broadcast functions)
  init(app) {
    this.app = app;
  }

  // Notify staff of overdue task
  emitStaffAlert(alert) {
    if (!this.app || !this.app.locals.broadcastToStaff) return;

    this.app.locals.broadcastToStaff({
      type: 'ALERT_CREATED',
      alert: {
        _id: alert._id,
        userId: alert.userId,
        taskName: alert.title,
        message: alert.message,
        scheduledTime: alert.scheduledTime,
        createdAt: alert.createdAt
      }
    });
  }

  // Notify resident of alert (snooze expiry, new task)
  emitResidentAlert(userId, alert) {
    if (!this.app || !this.app.locals.sendToResident) return;

    this.app.locals.sendToResident(userId, {
      type: 'ALERT_VISIBLE',
      alert: {
        _id: alert._id,
        title: alert.title,
        message: alert.message,
        canSnooze: alert.canSnooze(),
        snoozedUntil: alert.snoozedUntil
      }
    });
  }

  // Notify when alert acknowledged/dismissed
  emitAlertUpdate(alertId, status) {
    if (!this.app || !this.app.locals.broadcastToStaff) return;

    this.app.locals.broadcastToStaff({
      type: 'ALERT_UPDATED',
      alertId,
      status
    });
  }
}

module.exports = new NotificationService();
```

**Update scheduler.service.js** to use notifications:
```javascript
// At top of scheduler.service.js
const notificationService = require('./notification.service');

// In checkOverdueTasks, after creating alert:
await alert.save();
console.log(`Created overdue alert...`);
notificationService.emitStaffAlert(alert); // ADD

// In checkSnoozeExpiry, after reappearing:
await alert.reappearAfterSnooze();
console.log(`Alert reappeared...`);
notificationService.emitResidentAlert(alert.userId, alert); // ADD
```

**Update index.js** to initialize notification service:
```javascript
const notificationService = require('./services/notification.service');

// After creating app, before MongoDB connection
notificationService.init(app);
```

---

### Phase 3: Frontend Integration (Day 5-6)

#### 3.1 WebSocket Hook for Real-Time Updates
**File**: `Frontend_service/src/hooks/useWebSocketAlerts.ts` (NEW)

```typescript
import { useEffect, useState, useRef } from 'react';

interface Alert {
  _id: string;
  userId: string;
  taskName: string;
  message: string;
  scheduledTime: string;
  createdAt: string;
}

export function useWebSocketAlerts(type: 'staff' | 'resident', userId?: string) {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  useEffect(() => {
    const baseUrl = import.meta.env.VITE_TASK_API || 'http://localhost:3002';
    const wsUrl = baseUrl.replace('http', 'ws') + '/ws';

    const params = new URLSearchParams({ type });
    if (type === 'resident' && userId) {
      params.append('userId', userId);
    }

    const ws = new WebSocket(`${wsUrl}?${params}`);
    wsRef.current = ws;

    ws.onopen = () => {
      console.log('WebSocket connected');
      setIsConnected(true);
    };

    ws.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);

        if (data.type === 'ALERT_CREATED') {
          setAlerts(prev => [data.alert, ...prev]);
        } else if (data.type === 'ALERT_UPDATED') {
          setAlerts(prev => prev.filter(a => a._id !== data.alertId));
        } else if (data.type === 'ALERT_VISIBLE') {
          // Trigger modal display for resident
          // This will be handled by resident dashboard component
          setAlerts(prev => [data.alert, ...prev]);
        }
      } catch (error) {
        console.error('WebSocket message parse error:', error);
      }
    };

    ws.onclose = () => {
      console.log('WebSocket disconnected');
      setIsConnected(false);
    };

    ws.onerror = (error) => {
      console.error('WebSocket error:', error);
    };

    return () => {
      ws.close();
    };
  }, [type, userId]);

  return { alerts, isConnected };
}
```

---

#### 3.2 Update Existing Alert Modal
**File**: `Frontend_service/src/components/resident/TaskAlertModal.tsx` (FIND EXISTING or CREATE)

**Assumption**: Modal already exists based on screenshot. If not, create:

```tsx
import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';

interface TaskAlertModalProps {
  alert: {
    _id: string;
    title: string;
    taskName: string;
    scheduledTime: string;
    snoozedUntil?: string;
    canSnooze: boolean;
  };
  onSnooze: (alertId: string) => void;
  onComplete: (alertId: string) => void;
}

export function TaskAlertModal({ alert, onSnooze, onComplete }: TaskAlertModalProps) {
  const [currentTime, setCurrentTime] = useState(new Date());

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const displayTime = alert.snoozedUntil
    ? `Snoozed until ${new Date(alert.snoozedUntil).toLocaleTimeString()}`
    : `Scheduled for ${alert.scheduledTime}`;

  return (
    <div className="fixed inset-0 bg-black/90 flex items-center justify-center z-50">
      <div className="bg-gray-900 rounded-lg p-8 max-w-md w-full">
        {/* Bell icon */}
        <div className="flex justify-center mb-4">
          <span className="text-4xl">🔔</span>
        </div>

        {/* Current time */}
        <div className="text-center text-white text-5xl font-bold mb-8">
          {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
        </div>

        {/* Task card */}
        <div className="text-center mb-8">
          <div className="text-6xl mb-4">🍽️</div>
          <h2 className="text-white text-2xl font-semibold mb-2">{alert.taskName}</h2>
          <p className="text-gray-400">{displayTime}</p>
        </div>

        {/* Action buttons */}
        <div className="grid grid-cols-2 gap-4">
          <Button
            variant="outline"
            size="lg"
            onClick={() => onSnooze(alert._id)}
            disabled={!alert.canSnooze}
            className="bg-gray-800 text-white border-gray-700"
          >
            {alert.canSnooze ? 'Snooze' : 'Already snoozed'}
          </Button>
          <Button
            size="lg"
            onClick={() => onComplete(alert._id)}
            className="bg-white text-black"
          >
            Complete
          </Button>
        </div>
      </div>
    </div>
  );
}
```

---

#### 3.3 Update Resident Dashboard
**File**: `Frontend_service/src/pages/resident/DashboardPage.tsx` (EXISTS - add WebSocket)

**Add imports and hook**:
```typescript
import { useWebSocketAlerts } from '@/hooks/useWebSocketAlerts';
import { TaskAlertModal } from '@/components/resident/TaskAlertModal';

// Inside component
const { user } = useTabletAuth(); // Existing
const { alerts } = useWebSocketAlerts('resident', user?.id);
const [visibleAlert, setVisibleAlert] = useState(null);

// Show modal when alert arrives
useEffect(() => {
  if (alerts.length > 0 && alerts[0].isVisible) {
    setVisibleAlert(alerts[0]);
  }
}, [alerts]);

// Snooze handler
const handleSnooze = async (alertId: string) => {
  try {
    await fetch(`${TASK_API}/api/tasks/alerts/${alertId}/snooze`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${token}` }
    });
    setVisibleAlert(null); // Hide modal
  } catch (error) {
    console.error('Snooze failed:', error);
  }
};

// Complete handler (existing task completion logic)
const handleComplete = async (alertId: string) => {
  // Find associated task and mark complete
  // Existing logic...
  setVisibleAlert(null);
};

// Render modal
return (
  <>
    {/* Existing dashboard content */}

    {visibleAlert && (
      <TaskAlertModal
        alert={visibleAlert}
        onSnooze={handleSnooze}
        onComplete={handleComplete}
      />
    )}
  </>
);
```

---

#### 3.4 Update Staff Dashboard Alert Feed
**File**: `Frontend_service/src/components/AlertsPanel.tsx` (EXISTS - add WebSocket)

**Current State**: Polls every 30 seconds
**Update**:

```typescript
import { useWebSocketAlerts } from '@/hooks/useWebSocketAlerts';

// Inside component
const { alerts: wsAlerts, isConnected } = useWebSocketAlerts('staff');
const [alerts, setAlerts] = useState([]);

// Merge WebSocket alerts with polled alerts
useEffect(() => {
  if (isConnected) {
    setAlerts(wsAlerts);
  } else {
    // Fallback to polling if WebSocket fails
    fetchAlerts();
  }
}, [wsAlerts, isConnected]);

// Add connection status indicator
return (
  <div>
    <div className="flex items-center justify-between mb-4">
      <h2>Alerts</h2>
      {isConnected ? (
        <span className="text-green-500">● Live</span>
      ) : (
        <span className="text-yellow-500">● Polling</span>
      )}
    </div>
    {/* Rest of alert list */}
  </div>
);
```

---

### Phase 4: Testing & Validation (Day 7)

#### 4.1 Manual Test Scenarios

**Test 1: Alert Creation**
```bash
# Create schedule via admin panel (or API)
curl -X POST http://localhost:3002/api/tasks \
  -H "Content-Type: application/json" \
  -d '{
    "name": "Take Medication",
    "userId": "user123",
    "description": "Blood pressure medication",
    "category": "medication",
    "scheduledTime": "14:00",
    "schedule": {
      "userId": "user123",
      "type": "daily",
      "time": "14:00",
      "days": [1,2,3,4,5,6,7]
    }
  }'

# Wait until 14:00 or manually update nextTrigger
# Check alert created: GET http://localhost:3002/api/tasks/user/user123/alerts
```

**Test 2: Snooze Flow**
1. Open resident dashboard at scheduled time
2. Modal appears with "Snooze" button enabled
3. Click Snooze → Modal disappears, shows "Snoozed until 14:15"
4. Wait 15 minutes
5. Modal reappears with "Already snoozed" button disabled

**Test 3: Staff Notification**
1. Let task go 15+ minutes without completion
2. Staff dashboard receives WebSocket event
3. Alert appears in staff feed with task details
4. Staff clicks acknowledge → Alert removed from feed

**Test 4: Snooze Stats**
```bash
# Create 10 alerts for user, snooze 6 of them
# Check stats
curl http://localhost:3002/api/tasks/user/user123/snooze-stats

# Response:
{
  "userId": "user123",
  "totalAlerts": 10,
  "snoozedAlerts": 6,
  "snoozeRate": 60,
  "warningThreshold": 50,
  "needsAttention": true
}
```

---

#### 4.2 Integration Test Checklist

- [ ] Scheduler creates alerts when nextTrigger reached
- [ ] Alert modal appears on tablet with correct task details
- [ ] Snooze button works (15 min delay, disabled after use)
- [ ] Complete button dismisses modal and marks task done
- [ ] Snoozed alert reappears after 15 minutes
- [ ] Staff gets WebSocket notification for 15+ min overdue
- [ ] Staff acknowledge removes alert from feed but keeps on tablet
- [ ] WebSocket reconnects after connection loss
- [ ] Polling fallback works when WebSocket unavailable
- [ ] Snooze stats show correct percentage

---

## Integration with Teammate's Schedule Work

### When Their Changes Merge

**Their Work**: Admin panel creates tasks with embedded schedules
**Our Work**: Scheduler reads those schedules, creates alerts

#### Integration Steps

1. **Confirm Schedule Model Compatibility**
   - Check their `Schedule` schema has: `userId`, `time`, `nextTrigger`, `taskId`
   - Our code already uses these fields (no changes needed)

2. **Test End-to-End Flow**
   ```
   Admin Panel (Their UI)
     → POST /api/tasks with schedule
     → Creates Task + Schedule
     → Scheduler (Our Code) reads Schedule.nextTrigger
     → Creates Alert when due
     → Tablet shows modal (Our UI integration)
   ```

3. **Merge controller.js**
   - Their code: Lines 40-58 (schedule creation)
   - Our code: Lines 200+ (alert endpoints)
   - **Resolution**: Accept both sections, no conflict

4. **Verify Scheduler Compatibility**
   - Their `calculateNextTrigger()` → Sets `nextTrigger` Date
   - Our `checkAndCreateAlerts()` → Reads `nextTrigger`
   - **Compatible**: No changes needed

#### Pre-Merge Validation

```bash
# After their PR merges to main
git checkout main
git pull origin main
git checkout Kai
git rebase main

# Resolve conflicts (only controller.js expected)
# Test integration
npm run dev # Start all services
# Create schedule via their admin UI
# Verify alert appears at scheduled time
```

---

## Files Changed Summary

### Backend (Task Service)
| File | Change Type | Lines Changed |
|------|-------------|---------------|
| `models/alert.model.js` | Enhance | +30 (fields + methods) |
| `services/scheduler.service.js` | Enhance | +60 (snooze check, updated threshold) |
| `services/notification.service.js` | **NEW** | +70 (WebSocket emitter) |
| `controllers/task.controller.js` | Append | +80 (3 new endpoints) |
| `routes/task.routes.js` | Append | +3 (route registrations) |
| `index.js` | Enhance | +50 (WebSocket server) |
| `package.json` | Update | +1 (ws dependency) |

### Frontend
| File | Change Type | Lines Changed |
|------|-------------|---------------|
| `hooks/useWebSocketAlerts.ts` | **NEW** | +80 (WebSocket hook) |
| `components/resident/TaskAlertModal.tsx` | Enhance/New | +120 (modal UI) |
| `pages/resident/DashboardPage.tsx` | Enhance | +40 (WebSocket + snooze) |
| `components/AlertsPanel.tsx` | Enhance | +30 (WebSocket + status) |

### Documentation
| File | Change Type |
|------|-------------|
| `ALERT_SERVICE_PLAN.md` | **NEW** (this file) |
| `CLAUDE.md` | Update API endpoints section |
| `alert_service/README.md` | Add deprecation notice |

**Total**: 11 files modified, 3 new files, ~560 lines added

---

## Deployment Steps

### 1. Install Dependencies
```bash
cd Task_service
npm install ws
```

### 2. Update Environment Variables (if needed)
```bash
# No new env vars required - uses existing MONGODB_URI, PORT
```

### 3. Database Migration (None Required)
- Alert model already exists, just adding fields (backward compatible)
- Existing alerts will get default values for new fields

### 4. Docker Compose (if using)
```yaml
# docker-compose.yml - No changes needed
# Task service already exposed on 3002, WebSocket uses same port
```

### 5. Restart Services
```bash
# Development
npm run dev

# Production (Docker)
docker-compose up --build task-service
docker-compose up --build frontend-service
```

---

## Rollback Plan

If issues arise:
1. **Backend**: Revert scheduler.service.js changes → Old 5-min threshold still works
2. **Frontend**: Remove WebSocket hook import → Falls back to polling
3. **Critical**: Alert model fields are optional → Existing code continues working

**Safe rollback**: Each phase is incremental, can deploy Phase 1 without Phase 2/3

---

## Success Criteria

### Phase 1 Complete
- [ ] Snooze endpoint returns 200 with snoozedUntil timestamp
- [ ] Staff alerts endpoint returns only overdue tasks
- [ ] Scheduler logs "Alert reappeared after snooze"

### Phase 2 Complete
- [ ] WebSocket connects successfully (ws://localhost:3002/ws?type=staff)
- [ ] Staff dashboard receives ALERT_CREATED event
- [ ] Resident tablet receives ALERT_VISIBLE event

### Phase 3 Complete
- [ ] Modal appears at scheduled time
- [ ] Snooze button disables after first use
- [ ] Staff feed shows real-time alerts with ● Live indicator

### All Phases Complete
- [ ] All 4 test scenarios pass
- [ ] Integration with teammate's schedule creation works
- [ ] WebSocket fallback to polling works
- [ ] Snooze abuse detection (>50%) shows warning

---

## Timeline Estimate

| Phase | Duration | Blocking Dependencies |
|-------|----------|----------------------|
| Phase 1 (Backend) | 1-2 days | None |
| Phase 2 (WebSocket) | 1-2 days | Phase 1 complete |
| Phase 3 (Frontend) | 1-2 days | Phase 2 complete |
| Phase 4 (Testing) | 1 day | All phases done |
| **Total** | **5-7 days** | - |

**Can start**: Immediately (Phase 1 independent of teammate's work)
**Integration**: When teammate's schedule UI merges, test end-to-end (1-2 hours)

---

## Next Steps

1. ✅ Review this plan
2. Start Phase 1.1 (Alert model enhancement)
3. Test snooze endpoint with curl
4. Continue to Phase 1.2 (Scheduler)
5. Deploy Phase 1, validate before starting Phase 2

**tokens used: 6,842**
