// task_service/models/schedule.model.js
const mongoose = require('mongoose');

// add this NEW schema near the top (below embeddedTaskSchema or replace it)
const scheduleTaskSchema = new mongoose.Schema({
  taskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task" },
  name: { type: String, required: true },
  description: { type: String, default: "" },
  category: { type: String, default: "other" },
  icon:     { type: String, default: "" },
  priority: { type: String, default: "medium" },
  status: { type: String, default: "pending" },
  time: { type: String, required: true },
  days: { type: [Number], default: [1,2,3,4,5,6,7] },
  time_taken: { type: Number, default: 0 },
  tzOffsetMinutes: { type: Number, default: 0 }  // browser offset at creation; added to local HH:MM → UTC
});

const scheduleSchema = new mongoose.Schema({
  taskId: [{
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Task',
    required: false
  }],
  // Added this part
  userId: {
    type: String,
    required: false,
    default: null,
    index: true
  },
  type: {
    type: String,
    enum: ['daily', 'weekly', 'custom'],
    default: 'daily'
  },
  time: {
    type: String,
    required: true,
    validate: {
      validator: function(v) {
        return /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(v);
      },
      message: props => `${props.value} is not a valid time format (HH:MM)`
    }
  },
  days: {
    type: [Number],
    default: [1, 2, 3, 4, 5, 6, 7], // 1 = Monday, 7 = Sunday
    validate: {
      validator: function(v) {
        return v.every(day => day >= 1 && day <= 7);
      },
      message: 'Days must be between 1 (Monday) and 7 (Sunday)'
    }
  },
  // embedded task object you added in MongoDB
  schedule: {
    type: [scheduleTaskSchema],
    default: []
  },
  startDate: {
    type: Date,
    default: Date.now
  },
  endDate: {
    type: Date
  },
  isActive: {
    type: Boolean,
    default: true
  },
  lastTriggered: {
    type: Date
  },
  nextTrigger: {
    type: Date
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  }
}, {
  timestamps: true
});

// Index for efficient querying
scheduleSchema.index({ taskId: 1 });
scheduleSchema.index({ userId: 1 });
scheduleSchema.index({ isActive: 1 });
scheduleSchema.index({ nextTrigger: 1 });

// Pre-save hook to calculate next trigger time
scheduleSchema.pre('save', function(next) {
  if (this.isModified('time') || this.isModified('days') || this.isModified('isActive')) {
    this.calculateNextTrigger();
  }
  next();
});

// Method to calculate next trigger time — scans all embedded task times
// and picks the earliest upcoming one, respecting each item's own days array.
scheduleSchema.methods.calculateNextTrigger = function() {
  if (!this.isActive) {
    this.nextTrigger = null;
    return;
  }

  const now = new Date();
  let earliest = null;

  const items = Array.isArray(this.schedule) ? this.schedule : [];

  // If there are embedded tasks, derive nextTrigger from them
  if (items.length > 0) {
    for (const item of items) {
      if (item.status === 'completed') continue;
      const [h, m] = (item.time || '00:00').split(':').map(Number);
      const itemDays = Array.isArray(item.days) && item.days.length > 0
        ? item.days
        : this.days;

      // Start from today at item.time, shifted to true UTC via stored offset
      const offset = item.tzOffsetMinutes || 0;
      let candidate = new Date(now);
      candidate.setHours(h, m, 0, 0);
      candidate.setMinutes(candidate.getMinutes() + offset);

      // If already passed today, start from tomorrow
      if (candidate <= now) {
        candidate.setDate(candidate.getDate() + 1);
      }

      // Walk forward up to 7 days to find a valid day-of-week
      for (let i = 0; i < 7; i++) {
        const dow = candidate.getDay() === 0 ? 7 : candidate.getDay();
        if (itemDays.includes(dow)) break;
        candidate.setDate(candidate.getDate() + 1);
      }

      if (!earliest || candidate < earliest) {
        earliest = candidate;
      }
    }
  } else {
    // Fallback: use the schedule-level time (legacy / empty schedule)
    const [h, m] = (this.time || '00:00').split(':').map(Number);
    earliest = new Date(now);
    earliest.setHours(h, m, 0, 0);
    if (earliest <= now) earliest.setDate(earliest.getDate() + 1);

    for (let i = 0; i < 7; i++) {
      const dow = earliest.getDay() === 0 ? 7 : earliest.getDay();
      if (this.days.includes(dow)) break;
      earliest.setDate(earliest.getDate() + 1);
    }
  }

  if (this.endDate && earliest && earliest > this.endDate) {
    this.nextTrigger = null;
    this.isActive = false;
  } else {
    this.nextTrigger = earliest;
  }
};

module.exports = mongoose.model('Schedule', scheduleSchema);
