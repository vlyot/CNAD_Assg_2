// task_service/controllers/staff.controller.js
const mongoose = require('mongoose');
const Schedule = require('../models/schedule.model');
const Task = require('../models/task.model');
const TaskInstance = require('../models/taskInstance.model');

function isoDate(d = new Date()) {
  return d.toISOString().slice(0, 10);
}

function dayOfWeek1to7(d) {
  const js = d.getDay(); // 0..6
  return js === 0 ? 7 : js;
}

/**
 * Ensure TaskInstances exist for the given date based on active schedules.
 * This makes the dashboard non-empty even if you didn't pre-generate instances.
 */
async function ensureInstancesForDate(targetDate) {
  const dateStr = isoDate(targetDate);
  const dow = dayOfWeek1to7(targetDate);

  const schedules = await Schedule.find({
    isActive: true,
    days: { $in: [dow] },
    $or: [{ startDate: { $lte: targetDate } }, { startDate: { $exists: false } }],
    $or: [{ endDate: { $gte: targetDate } }, { endDate: { $exists: false } }]
  }).lean();

  for (const s of schedules) {
    const exists = await TaskInstance.findOne({
      userId: s.userId,
      scheduleId: s._id,
      scheduledDate: dateStr
    }).lean();

    if (exists) continue;

    await TaskInstance.create({
      userId: s.userId,
      taskId: s.taskId,
      scheduleId: s._id,
      scheduledDate: dateStr,
      scheduledTime: s.time,
      status: 'pending'
    });
  }
}

// =============================
// Staff Dashboard: Overview
// =============================

// Helpers
function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}
function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

/**
 * GET /staff/overview?date=YYYY-MM-DD&residentIds=id1,id2,id3
 * returns completed/total per resident for that date
 */
 exports.getStaffOverview = async (req, res) => {
    try {
      const dateStr = req.query.date || isoDate(new Date());
      const residentIdsRaw = String(req.query.residentIds || "")
        .split(",")
        .map(s => s.trim())
        .filter(Boolean);
  
      if (residentIdsRaw.length === 0) {
        return res.status(400).json({ message: "residentIds is required (comma-separated)" });
      }
  
      const day = new Date(dateStr);
      const from = startOfDay(day);
      const to = endOfDay(day);
  
      // tasks.userId is STRING in your DB (screenshot shows that)
      const stats = await Task.aggregate([
        {
          $match: {
            userId: { $in: residentIdsRaw },
            createdAt: { $gte: from, $lte: to }
          }
        },
        {
          $group: {
            _id: "$userId",
            total: { $sum: 1 },
            completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } }
          }
        }
      ]);
  
      const map = new Map(stats.map(s => [String(s._id), s]));
  
      res.status(200).json({
        date: dateStr,
        stats: residentIdsRaw.map(uid => {
          const s = map.get(uid) || { total: 0, completed: 0 };
          return { userId: uid, total: s.total, completed: s.completed };
        })
      });
    } catch (e) {
      res.status(500).json({ message: e.message });
    }
  };
  
  /**
   * GET /api/staff/user/:userId/details?date=YYYY-MM-DD
   * Returns today's task timeline + 7-day history.
   */
   exports.getResidentDetails = async (req, res) => {
    try {
      const { userId } = req.params;
      const dateStr = req.query.date || isoDate(new Date());
      const targetDate = new Date(dateStr);
  
      // IMPORTANT: TaskInstance.userId is ObjectId in your schema
      const userObjectId = new mongoose.Types.ObjectId(userId);
  
      // 1) Make sure today's instances exist (so dashboard isn't empty)
      await ensureInstancesForDate(targetDate);
  
      // 2) Fetch today's instances (this is your "Today's Task Timeline")
      const todayInstances = await TaskInstance.find({
        userId: userObjectId,
        scheduledDate: dateStr,
      })
        .populate("taskId", "name description category priority time_taken")
        .sort({ scheduledTime: 1 })
        .lean();
  
      const timeline = todayInstances.map((it) => ({
        instanceId: it._id,
        scheduledTime: it.scheduledTime,
        status: it.status,
        completedAt: it.completedAt,
        time_taken: it.time_taken,
        task: it.taskId
          ? {
              _id: it.taskId._id,
              name: it.taskId.name,
              description: it.taskId.description,
              category: it.taskId.category,
              priority: it.taskId.priority,
              default_time_taken: it.taskId.time_taken,
            }
          : null,
      }));
  
      // 3) Progress summary for the top progress bar
      const total = timeline.length;
      const completed = timeline.filter((t) => t.status === "completed").length;
  
      // 4) 7-day completion history (for your bottom chart/table)
      // last 7 days including today
      const end = new Date(dateStr);
      const start = new Date(end);
      start.setDate(start.getDate() - 6);
  
      const startStr = isoDate(start);
      const endStr = isoDate(end);
  
      const historyAgg = await TaskInstance.aggregate([
        {
          $match: {
            userId: userObjectId,
            scheduledDate: { $gte: startStr, $lte: endStr },
          },
        },
        {
          $group: {
            _id: "$scheduledDate",
            total: { $sum: 1 },
            completed: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
          },
        },
        { $sort: { _id: 1 } },
      ]);
  
      const historyMap = new Map(historyAgg.map((h) => [h._id, h]));
      const history = [];
      for (let i = 0; i < 7; i++) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const ds = isoDate(d);
        const v = historyMap.get(ds) || { total: 0, completed: 0 };
        history.push({ date: ds, total: v.total, completed: v.completed });
      }
  
      res.status(200).json({
        userId,
        date: dateStr,
        summary: { total, completed, completionRate: total ? completed / total : 0 },
        today: timeline,
        history7Days: history,
      });
    } catch (e) {
      res.status(500).json({ message: e.message });
    }
  };

// =============================
// Staff edits daily schedule (instances)
// =============================

/**
 * POST /staff/instances
 * body: { userId, taskId, scheduledDate, scheduledTime }
 * Creates a one-off daily task instance (adds to that resident's day)
 */
exports.createTaskInstance = async (req, res) => {
  try {
    const { userId, taskId, scheduledDate, scheduledTime } = req.body;

    if (!userId || !taskId || !scheduledDate || !scheduledTime) {
      return res.status(400).json({ message: 'userId, taskId, scheduledDate, scheduledTime are required' });
    }

    // Validate Task exists (template)
    const task = await Task.findById(taskId).lean();
    if (!task) return res.status(404).json({ message: 'Task template not found' });

    const instance = await TaskInstance.create({
      userId: new mongoose.Types.ObjectId(userId),
      taskId: new mongoose.Types.ObjectId(taskId),
      scheduledDate,
      scheduledTime,
      status: 'pending',
      createdBy: req.user ? req.user.id : null
    });

    const populated = await TaskInstance.findById(instance._id)
      .populate('taskId', 'name description category priority')
      .lean();

    res.status(201).json(populated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

/**
 * PUT /staff/instances/:id
 * body: { scheduledTime?, status?, time_taken? }
 */
exports.updateTaskInstance = async (req, res) => {
  try {
    const { status, scheduledTime, time_taken } = req.body;

    const patch = {};
    if (scheduledTime !== undefined) patch.scheduledTime = scheduledTime;
    if (time_taken !== undefined) patch.time_taken = time_taken;

    if (status !== undefined) {
      if (!['pending', 'in_progress', 'completed', 'snoozed', 'missed'].includes(status)) {
        return res.status(400).json({ message: 'Invalid status' });
      }
      patch.status = status;
      patch.completedAt = status === 'completed' ? new Date() : null;
    }

    const updated = await TaskInstance.findByIdAndUpdate(req.params.id, patch, { new: true })
      .populate('taskId', 'name description category priority')
      .lean();

    if (!updated) return res.status(404).json({ message: 'Task instance not found' });

    res.status(200).json(updated);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

/**
 * DELETE /staff/instances/:id
 */
exports.deleteTaskInstance = async (req, res) => {
  try {
    const deleted = await TaskInstance.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: 'Task instance not found' });

    res.status(200).json({ message: 'Task instance deleted successfully' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};