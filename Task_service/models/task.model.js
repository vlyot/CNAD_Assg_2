// task_service/models/task.model.js
const mongoose = require('mongoose');

const taskSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  userId: {
    type: String,
    required: true,
    index: true
  },
  description: {
    type: String,
    required: true
  },
  category: {
    type: String,
    enum: ['hygiene', 'medication', 'meals', 'chores', 'other'],
    default: 'other'
  },
  // ✅ NEW: date for daily schedule (YYYY-MM-DD)
  scheduledDate: {
    type: String,
    required: true,
    index: true,
    validate: {
      validator: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v),
      message: props => `${props.value} is not a valid date format (YYYY-MM-DD)`
    }
  },
  scheduledTime: {
    type: String,
    required: true
  },
  status: {
    type: String,
    enum: ['pending', 'in_progress', 'completed', 'snoozed', 'missed'],
    default: 'pending'
  },
  // ✅ NEW: mark when completed (useful for badges/history)
  completedAt: { 
    type: Date, 
    default: null 
  },
  time_taken: {
    type: Number,
    default: 0
  },
  priority: {
    type: String,
    enum: ['low', 'medium', 'high'],
    default: 'medium'
  },
  assignedTo: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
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

// ✅ Helpful compound index for fast "today tasks per user"
taskSchema.index({ userId: 1, scheduledDate: 1, scheduledTime: 1 });

module.exports = mongoose.model('Task', taskSchema);
