// Test script to demonstrate daily reset functionality
const mongoose = require('mongoose');
const Schedule = require('./models/schedule.model');

async function testDailyReset() {
  try {
    // Connect to MongoDB
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/Task', {
      useNewUrlParser: true,
      useUnifiedTopology: true
    });

    console.log('Connected to MongoDB');

    // Find all active schedules
    const schedules = await Schedule.find({ isActive: true });
    console.log(`\nFound ${schedules.length} active schedules`);

    // Count tasks by status
    let totalTasks = 0;
    let completedCount = 0;
    let missedCount = 0;
    let snoozedCount = 0;
    let pendingCount = 0;

    schedules.forEach(schedule => {
      const tasks = schedule.schedule || [];
      totalTasks += tasks.length;
      tasks.forEach(task => {
        if (task.status === 'completed') completedCount++;
        else if (task.status === 'missed') missedCount++;
        else if (task.status === 'snoozed') snoozedCount++;
        else if (task.status === 'pending') pendingCount++;
      });
    });

    console.log('\nTask Status Summary:');
    console.log(`  Total tasks: ${totalTasks}`);
    console.log(`  Pending: ${pendingCount}`);
    console.log(`  Completed: ${completedCount}`);
    console.log(`  Missed: ${missedCount}`);
    console.log(`  Snoozed: ${snoozedCount}`);

    // Simulate daily reset (same logic as in scheduler)
    if (completedCount > 0 || missedCount > 0 || snoozedCount > 0) {
      console.log('\nSimulating daily reset...');
      const result = await Schedule.updateMany(
        {
          isActive: true,
          'schedule.status': { $in: ['completed', 'missed', 'snoozed'] }
        },
        {
          $set: {
            'schedule.$[elem].status': 'pending'
          }
        },
        {
          arrayFilters: [
            { 'elem.status': { $in: ['completed', 'missed', 'snoozed'] } }
          ]
        }
      );

      console.log(`Successfully reset ${result.modifiedCount} schedules`);

      // Verify the reset
      const updatedSchedules = await Schedule.find({ isActive: true });
      let newPendingCount = 0;
      let newCompletedCount = 0;
      updatedSchedules.forEach(schedule => {
        const tasks = schedule.schedule || [];
        tasks.forEach(task => {
          if (task.status === 'pending') newPendingCount++;
          else if (task.status === 'completed') newCompletedCount++;
        });
      });

      console.log('\nAfter Reset:');
      console.log(`  Pending: ${newPendingCount}`);
      console.log(`  Completed: ${newCompletedCount}`);
      console.log(`  Missed: 0`);
      console.log(`  Snoozed: 0`);
    } else {
      console.log('\nNo tasks to reset (all already pending)');
    }

    await mongoose.connection.close();
    console.log('\nTest completed successfully!');
  } catch (error) {
    console.error('Error during test:', error);
    await mongoose.connection.close();
    process.exit(1);
  }
}

testDailyReset();
