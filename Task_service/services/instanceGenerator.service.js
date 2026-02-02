const Schedule = require("../models/schedule.model");
const TaskInstance = require("../models/taskInstance.model");

function isoDate(d) {
  return d.toISOString().slice(0, 10);
}
function dayOfWeek1to7(d) {
  const js = d.getDay(); // 0 Sun..6 Sat
  return js === 0 ? 7 : js; // 1 Mon..7 Sun
}

async function generateInstancesForDate(targetDate = new Date()) {
  const dateStr = isoDate(targetDate);
  const dow = dayOfWeek1to7(targetDate);

  // Find all active schedules applicable for that day
  const schedules = await Schedule.find({
    isActive: true,
    days: { $in: [dow] },
    $or: [{ startDate: { $lte: targetDate } }, { startDate: { $exists: false } }],
    $or: [{ endDate: { $gte: targetDate } }, { endDate: { $exists: false } }],
  }).lean();

  // Create instances if not exist
  for (const s of schedules) {
    const exists = await TaskInstance.findOne({
      userId: s.userId,
      scheduleId: s._id,
      scheduledDate: dateStr,
    }).lean();

    if (exists) continue;

    await TaskInstance.create({
      userId: s.userId,
      taskId: s.taskId,
      scheduleId: s._id,
      scheduledDate: dateStr,
      scheduledTime: s.time,
      status: "pending",
    });
  }

  return { dateStr, createdFromSchedules: schedules.length };
}

module.exports = { generateInstancesForDate };