import express from 'express';
import { WebSocketServer } from 'ws';
import http from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';
import sharp from 'sharp';
import { spawn } from 'child_process';
import { EventEmitter } from 'events';
//test
dotenv.config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocketServer({ 
  server,
  path: '/'
});

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// MongoDB connection
let db;
let dishesCollection;
let detectionHistoryCollection;

async function connectToMongoDB() {
  try {
    const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://mongodb:27017/kitchen_monitoring');
    await client.connect();
    db = client.db();
    dishesCollection = db.collection('dishes');
    detectionHistoryCollection = db.collection('detection_history');
    console.log('Connected to MongoDB');
  } catch (error) {
    console.error('MongoDB connection error:', error);
  }
}

// Start camera streaming using Node.js
function startCameraStream() {
  try {
    console.log('Starting camera stream...');
    
    // For now, use a simulated camera feed since FFmpeg is not available
    // In production, you would use node-webrtc or install FFmpeg
    startTestPattern();
    
  } catch (error) {
    console.error('Error starting camera stream:', error);
    startTestPattern();
  }
}

// Fallback test pattern generator
function startTestPattern() {
  console.log('Starting test pattern stream...');
  
  let frameCount = 0;
  const interval = setInterval(() => {
    if (streamClients.size === 0) {
      console.log('No more clients, stopping test pattern');
      clearInterval(interval);
      return;
    }

    frameCount++;
    
    // Generate different test patterns based on frame count
    let pattern = '';
    if (frameCount % 3 === 0) {
      // Simulate "empty kitchen" pattern
      pattern = generateTestPattern('#4A5568', 'EMPTY KITCHEN');
    } else if (frameCount % 3 === 1) {
      // Simulate "preparing" pattern
      pattern = generateTestPattern('#3182CE', 'PREPARING...');
    } else {
      // Simulate "completed" pattern
      pattern = generateTestPattern('#38A169', 'DISH READY!');
    }

    const testData = {
      type: 'video_frame',
      data: pattern,
      timestamp: Date.now()
    };

    console.log(`Sending frame ${frameCount} to ${streamClients.size} clients`);
    streamClients.forEach(client => {
      if (client.readyState === 1) {
        client.send(JSON.stringify(testData));
      }
    });
  }, 100); // 10 fps
}

// Generate a simple test pattern as base64 JPEG
function generateTestPattern(color, text) {
  // This is a very simple 1x1 pixel colored JPEG with text overlay
  // In production, you'd use a proper image generation library
  const svg = `
    <svg width="640" height="480" xmlns="http://www.w3.org/2000/svg">
      <rect width="640" height="480" fill="${color}"/>
      <text x="320" y="240" font-family="Arial" font-size="24" fill="white" text-anchor="middle">
        ${text}
      </text>
      <text x="320" y="270" font-family="Arial" font-size="16" fill="white" text-anchor="middle">
        Frame: ${Date.now()}
      </text>
    </svg>
  `;
  
  // Convert SVG to data URL (simplified approach)
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

// WebSocket connections
const clients = new Set();
const streamClients = new Set();
let ffmpegProcess = null;
const streamEmitter = new EventEmitter();

wss.on('connection', (ws, req) => {
  console.log('New WebSocket client connected from:', req.socket.remoteAddress);
  console.log('WebSocket upgrade headers:', req.headers);
  clients.add(ws);

  ws.on('message', async (message) => {
    try {
      console.log('Received message from client:', message.toString());
      const data = JSON.parse(message);
      
      if (data.type === 'detection_result') {
        await saveDetectionResult(data.dishStatus, data.predictions);
        // Broadcast to all other clients
        clients.forEach(client => {
          if (client !== ws && client.readyState === 1) {
            client.send(JSON.stringify(data));
          }
        });
      } else if (data.type === 'get_detection_history') {
        await sendDetectionHistory(ws);
      } else if (data.type === 'start_stream') {
        console.log('Client requested to start video stream');
        console.log('Current stream clients:', streamClients.size);
        streamClients.add(ws);
        if (streamClients.size === 1) {
          console.log('Starting camera stream for first client');
          startCameraStream();
        }
        ws.send(JSON.stringify({ type: 'stream_started' }));
      } else if (data.type === 'stop_stream') {
        console.log('Client requested to stop video stream');
        streamClients.delete(ws);
        if (streamClients.size === 0 && ffmpegProcess) {
          console.log('Stopping camera stream - no more clients');
          ffmpegProcess.kill();
          ffmpegProcess = null;
        }
        ws.send(JSON.stringify({ type: 'stream_stopped' }));
      } else {
        console.log('Unknown message type:', data.type);
      }
    } catch (error) {
      console.error('Error processing message:', error);
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid message format' }));
    }
  });

  ws.on('close', () => {
    console.log('Client disconnected');
    clients.delete(ws);
    streamClients.delete(ws);
    
    // Stop streaming if no more clients
    if (streamClients.size === 0 && ffmpegProcess) {
      ffmpegProcess.kill();
      ffmpegProcess = null;
    }
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
    clients.delete(ws);
    streamClients.delete(ws);
  });
});

// Save detection result to database
async function saveDetectionResult(dishStatus, predictions) {
  try {
    const detectionRecord = {
      timestamp: new Date(),
      status: dishStatus.status,
      confidence: dishStatus.confidence,
      items: dishStatus.items,
      predictions: predictions,
      cameraId: 'kitchen_main'
    };
    
    await detectionHistoryCollection.insertOne(detectionRecord);
    
    // Update latest status in dishes collection
    await dishesCollection.updateOne(
      { cameraId: 'kitchen_main' },
      { 
        $set: {
          latestStatus: dishStatus,
          lastUpdated: new Date()
        }
      },
      { upsert: true }
    );
    
  } catch (error) {
    console.error('Error saving detection result:', error);
  }
}

// Send detection history to client
async function sendDetectionHistory(ws) {
  try {
    const history = await detectionHistoryCollection
      .find({})
      .sort({ timestamp: -1 })
      .limit(50)
      .toArray();
    
    ws.send(JSON.stringify({
      type: 'detection_history',
      data: history
    }));
    
  } catch (error) {
    console.error('Error fetching detection history:', error);
    ws.send(JSON.stringify({
      type: 'error',
      message: 'Failed to fetch history'
    }));
  }
}

// REST API endpoints
app.get('/api/status', (req, res) => {
  res.json({
    status: 'running',
    clients: clients.size,
    streamClients: streamClients.size,
    streaming: ffmpegProcess !== null,
    aiProcessing: 'client-side'
  });
});

app.post('/api/start-stream', (req, res) => {
  if (!ffmpegProcess) {
    startCameraStream();
    res.json({ message: 'Stream started' });
  } else {
    res.json({ message: 'Stream already running' });
  }
});

app.post('/api/stop-stream', (req, res) => {
  if (ffmpegProcess) {
    ffmpegProcess.kill();
    ffmpegProcess = null;
    res.json({ message: 'Stream stopped' });
  } else {
    res.json({ message: 'No stream running' });
  }
});

app.get('/api/dishes', async (req, res) => {
  try {
    const dishes = await dishesCollection.find({}).toArray();
    res.json(dishes);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch dishes' });
  }
});

app.get('/api/detection-history', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit) || 100;
    const history = await detectionHistoryCollection
      .find({})
      .sort({ timestamp: -1 })
      .limit(limit)
      .toArray();
    res.json(history);
  } catch (error) {
    res.status(500).json({ error: 'Failed to fetch detection history' });
  }
});

// Initialize services
async function initialize() {
  await connectToMongoDB();
}

// Start server
const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Video streaming server running on port ${PORT}`);
  initialize();
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down gracefully...');
  server.close(() => {
    process.exit(0);
  });
});
