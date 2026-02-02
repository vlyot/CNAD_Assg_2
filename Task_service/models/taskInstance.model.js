const mongoose = require("mongoose");

const taskInstanceSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },

    taskId: { type: mongoose.Schema.Types.ObjectId, ref: "Task", required: true },

    // which schedule generated it (optional but useful)
    scheduleId: { type: mongoose.Schema.Types.ObjectId, ref: "Schedule", default: null },

    // the day this instance is for
    scheduledDate: {
      type: String,
      required: true,
      index: true,
      validate: {
        validator: (v) => /^\d{4}-\d{2}-\d{2}$/.test(v),
        message: "scheduledDate must be YYYY-MM-DD",
      },
    },

    // the specific time (HH:MM)
    scheduledTime: {
      type: String,
      required: true,
      validate: {
        validator: (v) => /^([01]?[0-9]|2[0-3]):[0-5][0-9]$/.test(v),
        message: "scheduledTime must be HH:MM",
      },
    },

    status: {
      type: String,
      enum: ["pending", "in_progress", "completed", "snoozed", "missed"],
      default: "pending",
    },

    completedAt: { type: Date, default: null },
    time_taken: { type: Number, default: 0 },
  },
  { timestamps: true }
);

taskInstanceSchema.index({ userId: 1, scheduledDate: 1, scheduledTime: 1 });

module.exports = mongoose.model("TaskInstance", taskInstanceSchema);