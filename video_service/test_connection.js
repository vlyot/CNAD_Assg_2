import WebSocket from 'ws';

console.log('Testing WebSocket connection to video service...');

const ws = new WebSocket('ws://localhost:3005');

ws.on('open', function open() {
  console.log('✓ Connected to video service');
  
  // Request to start stream
  ws.send(JSON.stringify({ type: 'start_stream' }));
  console.log('✓ Sent start_stream request');
});
//test
ws.on('message', function message(data) {
  try {
    const parsed = JSON.parse(data);
    console.log('✓ Received message:', parsed.type);
    
    if (parsed.type === 'stream_started') {
      console.log('✓ Stream started successfully!');
      
      // Wait a few seconds then stop
      setTimeout(() => {
        ws.send(JSON.stringify({ type: 'stop_stream' }));
        console.log('✓ Sent stop_stream request');
      }, 3000);
    } else if (parsed.type === 'stream_stopped') {
      console.log('✓ Stream stopped successfully!');
      ws.close();
    } else if (parsed.type === 'video_frame') {
      console.log('✓ Received video frame (simulated kitchen feed)');
    }
  } catch (err) {
    console.log('✓ Received raw data:', data.toString().substring(0, 100) + '...');
  }
});

ws.on('close', function close() {
  console.log('✓ Connection closed');
});

ws.on('error', function error(err) {
  console.error('✗ WebSocket error:', err.message);
});

// Timeout after 10 seconds
setTimeout(() => {
  if (ws.readyState === WebSocket.OPEN) {
    console.log('✓ Test completed - closing connection');
    ws.close();
  }
}, 10000);
