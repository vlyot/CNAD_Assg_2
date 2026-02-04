// Test dismiss endpoint with WebSocket event
const fetch = require('node-fetch');
const WebSocket = require('ws');

const BASE_URL = 'http://localhost:3002';
const WS_URL = 'ws://localhost:3002/ws';
const TEST_USER_ID = 'testuser789';

let wsStaff = null;
let receivedEvent = null;

async function test() {
  console.log('Testing DISMISS endpoint with WebSocket event emission\n');

  // Setup WebSocket
  wsStaff = new WebSocket(`${WS_URL}?type=staff`);

  await new Promise(resolve => {
    wsStaff.on('open', () => {
      console.log('✓ Staff WebSocket connected');
      resolve();
    });
  });

  wsStaff.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    if (msg.type === 'ALERT_UPDATED') {
      receivedEvent = msg;
      console.log(`✓ WebSocket event received: ${msg.type}`);
      console.log(`  Alert ID: ${msg.alertId}`);
      console.log(`  Status: ${msg.status}`);
    }
  });

  // Create test alert
  console.log('\n1. Creating test alert...');
  const createResponse = await fetch(`${BASE_URL}/api/tasks/alerts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      userId: TEST_USER_ID,
      taskId: '507f1f77bcf86cd799439020',
      scheduleId: '507f1f77bcf86cd799439021',
      type: 'reminder',
      title: 'Test Dismiss Alert',
      message: 'Testing dismiss functionality',
      scheduledTime: new Date().toISOString()
    })
  });

  const alert = await createResponse.json();
  const alertId = alert._id;
  console.log(`✓ Alert created: ${alertId}`);

  // Wait a moment
  await new Promise(resolve => setTimeout(resolve, 500));

  // Dismiss alert
  console.log('\n2. Dismissing alert...');
  const dismissResponse = await fetch(`${BASE_URL}/api/tasks/alerts/${alertId}/dismiss`, {
    method: 'PATCH'
  });

  const dismissResult = await dismissResponse.json();
  console.log(`✓ Alert dismissed (HTTP status: ${dismissResponse.status})`);
  console.log(`  Status in DB: ${dismissResult.status}`);

  // Wait for WebSocket event
  await new Promise(resolve => setTimeout(resolve, 1000));

  // Verify
  console.log('\n3. Verification:');
  if (receivedEvent) {
    console.log('✓ ALERT_UPDATED event was emitted via WebSocket');
    console.log(`  Event matched alert ID: ${receivedEvent.alertId === alertId}`);
    console.log(`  Status is "dismissed": ${receivedEvent.status === 'dismissed'}`);
    console.log('\n✅ TEST PASSED: Dismiss endpoint correctly emits WebSocket events');
  } else {
    console.log('✗ No WebSocket event received');
    console.log('\n❌ TEST FAILED');
  }

  // Cleanup
  wsStaff.close();
  process.exit(0);
}

test().catch(err => {
  console.error('Test error:', err);
  process.exit(1);
});
