/**
 * seed-alerts.js
 *
 * Creates the exact dataset the Phase 4 test scenarios need.
 * Run AFTER seed.js (or independently — it only touches documents
 * owned by TEST_USER so it won't collide with the main seed).
 *
 * Usage:  node scripts/seed-alerts.js
 *
 * Prints the alert _id values you need for the curl commands.
 */

const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config({ path: require('path').resolve(__dirname, './.env') });

const MONGODB_URI = process.env.MONGODB_URI;
const TASK_DB_NAME = process.env.TASK_DB_NAME || 'Task';

if (!MONGODB_URI) {
  console.error('Error: MONGODB_URI is not defined in .env file');
  process.exit(1);
}

// ── stable IDs (self-consistent within this script) ─────────────────────────
const TEST_USER = 'test-resident-001';

const taskIds  = [new ObjectId(), new ObjectId(), new ObjectId()];
const schedIds = [new ObjectId(), new ObjectId(), new ObjectId()];

// ── time anchors ─────────────────────────────────────────────────────────────
const now             = new Date();
const sixteenMinAgo   = new Date(now.getTime() - 16 * 60 * 1000);
const fifteenMinAgo   = new Date(now.getTime() - 15 * 60 * 1000);
const snoozedUntilFut = new Date(now.getTime() + 15 * 60 * 1000); // still active snooze
const tomorrowSame    = new Date(now.getTime() + 24 * 60 * 60 * 1000);

// ── tasks (every required field present) ────────────────────────────────────
const tasks = [
  { _id: taskIds[0], name: 'Take Medication', userId: TEST_USER, description: 'Blood pressure medication',    category: 'medication', scheduledTime: '14:00', status: 'pending',  priority: 'high'   },
  { _id: taskIds[1], name: 'Brush Teeth',     userId: TEST_USER, description: 'Brush teeth for 2 minutes',    category: 'hygiene',   scheduledTime: '08:00', status: 'pending',  priority: 'medium' },
  { _id: taskIds[2], name: 'Eat Lunch',       userId: TEST_USER, description: 'Prepare and eat lunch',        category: 'meals',     scheduledTime: '12:30', status: 'pending',  priority: 'medium' }
];

// ── schedules (Edison embedded schema: one doc per user, tasks in schedule[]) ─
// lastTriggered is 16 min ago  → checkOverdueTasks (threshold 15 min) picks it up
const schedules = [
  {
    _id: schedIds[0],
    userId: TEST_USER,
    type: 'daily',
    time: '08:00',
    days: [1,2,3,4,5,6,7],
    isActive: true,
    lastTriggered: sixteenMinAgo,
    nextTrigger: tomorrowSame,
    schedule: [
      { taskId: taskIds[0], name: 'Take Medication',  description: 'Blood pressure medication',    category: 'medication', priority: 'high',   status: 'pending', time: '14:00', days: [1,2,3,4,5,6,7], time_taken: 0 },
      { taskId: taskIds[1], name: 'Brush Teeth',      description: 'Brush teeth for 2 minutes',    category: 'hygiene',   priority: 'medium', status: 'pending', time: '08:00', days: [1,2,3,4,5,6,7], time_taken: 0 },
      { taskId: taskIds[2], name: 'Eat Lunch',        description: 'Prepare and eat lunch',        category: 'meals',     priority: 'medium', status: 'pending', time: '12:30', days: [1,2,3,4,5,6,7], time_taken: 0 }
    ]
  }
];

// ── alerts ───────────────────────────────────────────────────────────────────
const alertA1 = new ObjectId(); // Test 1 — pending reminder (resident sees it)
const alertA2 = new ObjectId(); // Test 2 — snoozed  (expire endpoint → scheduler reappears)
const alertA3 = new ObjectId(); // Test 3 — overdue + staff-notified (already in staff feed)

const alerts = [
  // ── Test 1: alert exists, is pending, visible to resident ──
  {
    _id: alertA1, userId: TEST_USER, taskId: taskIds[0], scheduleId: schedIds[0],
    type: 'reminder',
    title: 'Task Reminder: Take Medication',
    message: "It's time to take medication. Blood pressure medication",
    scheduledTime: now,
    taskIcon: '💊',
    status: 'pending', isVisible: true, snoozeCount: 0,
    isStaffNotified: false
  },

  // ── Test 2: snoozed — hit expire-snooze, wait ≤60 s, check reappear ──
  {
    _id: alertA2, userId: TEST_USER, taskId: taskIds[1], scheduleId: schedIds[0],
    type: 'reminder',
    title: 'Task Reminder: Brush Teeth',
    message: "It's time to brush teeth. Brush teeth for 2 minutes",
    scheduledTime: now,
    taskIcon: '🪥',
    status: 'snoozed', isVisible: false, snoozeCount: 1,
    snoozedUntil: snoozedUntilFut,
    isStaffNotified: false
  },

  // ── Test 3: overdue + staff-notified — appears in GET /alerts/staff ──
  {
    _id: alertA3, userId: TEST_USER, taskId: taskIds[2], scheduleId: schedIds[0],
    type: 'overdue',
    title: 'Task Overdue: Eat Lunch',
    message: 'You missed your scheduled task: Eat Lunch. Please complete it as soon as possible.',
    scheduledTime: sixteenMinAgo,
    taskIcon: '🍽️',
    status: 'pending', isVisible: true, snoozeCount: 0,
    isStaffNotified: true
  }
];

// ── Test 4: snooze-stats abuse detection ─────────────────────────────────────
// Need 10 total alerts for TEST_USER, 6 with snoozeCount > 0  →  60% rate → needsAttention: true
// We already have A1 (count 0), A2 (count 1), A3 (count 0).
// Add 5 more snoozed  →  total snoozed = 6 (A2 + 5 new)
// Add 2 more pending  →  total alerts = 10  (3 existing + 5 snoozed + 2 pending)
for (let i = 0; i < 5; i++) {
  alerts.push({
    _id: new ObjectId(), userId: TEST_USER, taskId: taskIds[0], scheduleId: schedIds[0],
    type: 'reminder',
    title: `Task Reminder: Take Medication (past ${i + 1})`,
    message: 'Blood pressure medication',
    scheduledTime: new Date(now.getTime() - (i + 1) * 3600000),
    taskIcon: '💊',
    status: 'snoozed', isVisible: false, snoozeCount: 1,
    snoozedUntil: snoozedUntilFut,
    isStaffNotified: false
  });
}
for (let i = 0; i < 2; i++) {
  alerts.push({
    _id: new ObjectId(), userId: TEST_USER, taskId: taskIds[0], scheduleId: schedIds[0],
    type: 'reminder',
    title: `Task Reminder: Take Medication (extra ${i + 1})`,
    message: 'Blood pressure medication',
    scheduledTime: new Date(now.getTime() - (i + 6) * 3600000),
    taskIcon: '💊',
    status: 'pending', isVisible: true, snoozeCount: 0,
    isStaffNotified: false
  });
}
// Sanity: 3 + 5 + 2 = 10 alerts, 6 snoozed (A2 + 5 loop)

// ── main ─────────────────────────────────────────────────────────────────────
async function seedAlerts() {
  const client = new MongoClient(MONGODB_URI, {
    serverApi: { version: ServerApiVersion.v1, strict: true, deprecationErrors: true }
  });

  try {
    await client.connect();
    const db = client.db(TASK_DB_NAME);

    // Wipe only TEST_USER documents — safe to run repeatedly
    await db.collection('tasks').deleteMany({ userId: TEST_USER });
    await db.collection('schedules').deleteMany({ userId: TEST_USER });
    await db.collection('alerts').deleteMany({ userId: TEST_USER });

    await db.collection('tasks').insertMany(tasks);
    await db.collection('schedules').insertMany(schedules);
    await db.collection('alerts').insertMany(alerts);

    console.log('\n✅ Seeded Phase 4 test data');
    console.log(`   Tasks:     ${tasks.length}`);
    console.log(`   Schedules: ${schedules.length} (1 doc, 3 embedded tasks)`);
    console.log(`   Alerts:    ${alerts.length}  (6 snoozed, 3 pending, 1 overdue+staff)`);
    console.log('');
    console.log('── curl references ──────────────────────────────────────────');
    console.log(`  A1 (pending reminder)  → ${alertA1.toString()}`);
    console.log(`  A2 (snoozed)           → ${alertA2.toString()}`);
    console.log(`  A3 (overdue / staff)   → ${alertA3.toString()}`);
    console.log('');
    console.log('── quick-check endpoints ────────────────────────────────────');
    console.log(`  GET  /api/tasks/user/${TEST_USER}/alerts`);
    console.log(`  GET  /api/tasks/alerts/staff`);
    console.log(`  GET  /api/tasks/user/${TEST_USER}/snooze-stats`);
    console.log(`  POST /api/tasks/alerts/${alertA2.toString()}/test/expire-snooze`);
    console.log('');
  } catch (err) {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  } finally {
    await client.close();
  }
}

seedAlerts();
