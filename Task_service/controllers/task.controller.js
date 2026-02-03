// task_service/controllers/task.controller.js
const Task = require('../models/task.model');
const Schedule = require('../models/schedule.model');
const Alert = require('../models/alert.model');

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

/*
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
        // userId: req.body.schedule.userId,
        userId: req.body.schedule.userId ?? req.body.userId ?? null,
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
}; */

exports.createSchedule = async (req, res) => {
  try {
    const schedule = await Schedule.create(req.body);
    res.status(201).json(schedule);
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
};

// Added this to test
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
        priority: task.priority,
        status: task.status,
        time: req.body.schedule.time,                       // task time
        days: req.body.schedule.days || [1,2,3,4,5,6,7],
        time_taken: task.time_taken || 0,
      };

      const scheduleDoc = await Schedule.findOneAndUpdate(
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
          // $push: { schedule: scheduleItem },        
          $addToSet: { schedule: scheduleItem }
          /*
          $addToSet: { schedule: { 
            taskId: task._id,
            name: task.name,
            description: task.description,
            category: task.category,
            priority: task.priority,
            status: task.status,
            time: req.body.schedule.time,
            days: req.body.schedule.days || [1,2,3,4,5,6,7],
            time_taken: task.time_taken
          }}*/            
        },
        { upsert: true, new: true }
      );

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

// Added this
exports.getResidentSchedule = async (req, res) => {
  try {
    const { userId, isActive } = req.query;

    const filter = {};
    if (userId) filter.userId = userId;
    if (isActive !== undefined) filter.isActive = isActive === 'true';

    const schedules = await Schedule.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    // Optionally: always return a "displayTitle" from embedded task
    const result = schedules.map(s => ({
      ...s,
      taskName: s.task?.name || "(no embedded task name)",
      taskStatus: s.task?.status || "pending",
    }));

    res.status(200).json(result);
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

    await Schedule.updateMany(
      { "schedule.taskId": task._id },
      { $pull: { schedule: { taskId: task._id } } }
    );

    res.status(200).json({ message: "Task deleted successfully" });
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

// Get user's timetable
// task_service/controllers/task.controller.js
exports.getUserTimetable = async (req, res) => {
  try {
    const { userId } = req.params;
    const { date } = req.query;

    const targetDate = date ? new Date(date) : new Date();
    const dayOfWeek = targetDate.getDay() === 0 ? 7 : targetDate.getDay(); // Sun -> 7

    // 1) find schedules for this user that are active and valid date range
    const schedules = await Schedule.find({
      isActive: true,
      $or: [{ userId }, { userId: null }, { userId: { $exists: false } }],
      $or: [{ startDate: { $lte: targetDate } }, { startDate: { $exists: false } }],
      $or: [{ endDate: { $gte: targetDate } }, { endDate: { $exists: false } }]
    }).lean();

    // 2) flatten embedded tasks into rows for the UI
    const rows = schedules.flatMap((s) => {
      const tasks = Array.isArray(s.schedule) ? s.schedule : [];
      return tasks
        .filter((t) => {
          const tDays = Array.isArray(t.days) ? t.days : s.days; // fallback
          return !tDays || tDays.includes(dayOfWeek);
        })
        .map((t) => ({
          _id: `${s._id}:${t._id}`,     // unique row id for UI
          scheduleId: s._id,            // keep schedule id
          taskItemId: t._id,            // embedded task id
          userId: s.userId,
          time: t.time,                 // IMPORTANT: task-level time
          days: t.days,
          task: t                       // IMPORTANT: embed as schedule.task for frontend
        }));
    });

    // sort by time
    rows.sort((a, b) => (a.time || "").localeCompare(b.time || ""));

    res.status(200).json(rows);
  } catch (error) {
    console.error("getUserTimetable error:", error);
    res.status(500).json({ message: error.message });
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
      .populate('scheduleId', 'time days')
      .populate('userId', 'username email');
    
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
    res.status(200).json(alert);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
