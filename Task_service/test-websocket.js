// Simple WebSocket connection test
const WebSocket = require('ws');

console.log('=== WebSocket Connection Test ===\n');

// Test 1: Staff connection
console.log('Test 1: Connecting as staff...');
const staffWs = new WebSocket('ws://localhost:3002/ws?type=staff');

staffWs.on('open', () => {
  console.log('✓ Staff connected successfully');
});

staffWs.on('message', (data) => {
  const message = JSON.parse(data.toString());
  console.log('✓ Staff received:', message.type, message.message || '');
});

staffWs.on('error', (error) => {
  console.error('✗ Staff connection error:', error.message);
});

// Test 2: Resident connection
setTimeout(() => {
  console.log('\nTest 2: Connecting as resident (userId: test123)...');
  const residentWs = new WebSocket('ws://localhost:3002/ws?type=resident&userId=test123');

  residentWs.on('open', () => {
    console.log('✓ Resident connected successfully');
  });

  residentWs.on('message', (data) => {
    const message = JSON.parse(data.toString());
    console.log('✓ Resident received:', message.type, message.message || '');
  });

  residentWs.on('error', (error) => {
    console.error('✗ Resident connection error:', error.message);
  });

  // Clean up and exit after 3 seconds
  setTimeout(() => {
    console.log('\n=== Test Complete ===');
    staffWs.close();
    residentWs.close();
    process.exit(0);
  }, 3000);
}, 1000);

// Handle process termination
process.on('SIGINT', () => {
  console.log('\n\nTest interrupted');
  process.exit(0);
});
