// task_service/index.js
const express = require('express');
const http = require('http');
const WebSocket = require('ws');
const mongoose = require('mongoose');
const cors = require('cors');
require('dotenv').config();

const taskRoutes = require('./routes/task.routes');
const { connectDB } = require('./config/db');
const schedulerService = require('./services/scheduler.service');
const notificationService = require('./services/notification.service');

const app = express();
const PORT = process.env.TASK_SERVICE_PORT || 3002;

// CORS configuration to support credentials
const corsOptions = {
  origin: process.env.FRONTEND_URL || 'http://localhost:3000',
  credentials: true,
  optionsSuccessStatus: 200
};

// Middleware
app.use(cors(corsOptions));
app.use(express.json());

// Database connection check middleware
app.use((req, res, next) => {
  if (mongoose.connection.readyState !== 1) {
    console.error('[MongoDB] Not connected. ReadyState:', mongoose.connection.readyState);
    return res.status(503).json({
      message: 'Database connection unavailable',
      readyState: mongoose.connection.readyState
    });
  }
  next();
});

// Routes
app.use('/api/tasks', taskRoutes);

// Health check endpoint
app.get('/health', (req, res) => {
  res.status(200).json({ status: 'Task Service is running' });
});

// Create HTTP server (wrap Express)
const server = http.createServer(app);

// WebSocket Server Setup
const wss = new WebSocket.Server({
  server,
  path: '/ws'
});

// Store connected clients by type
const clients = {
  staff: new Set(),              // All staff connections
  residents: new Map()           // Map<userId, WebSocket>
};

// WebSocket connection handler
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const clientType = url.searchParams.get('type');
  const userId = url.searchParams.get('userId');

  console.log(`[WebSocket] New connection: type=${clientType}, userId=${userId}`);

  // Register client
  if (clientType === 'staff') {
    clients.staff.add(ws);
    console.log(`[WebSocket] Staff client connected. Total staff: ${clients.staff.size}`);
  } else if (clientType === 'resident' && userId) {
    clients.residents.set(userId, ws);
    console.log(`[WebSocket] Resident ${userId} connected. Total residents: ${clients.residents.size}`);
  } else {
    console.warn('[WebSocket] Invalid connection parameters');
    ws.close();
    return;
  }

  // Handle disconnection
  ws.on('close', () => {
    if (clientType === 'staff') {
      clients.staff.delete(ws);
      console.log(`[WebSocket] Staff client disconnected. Total staff: ${clients.staff.size}`);
    } else if (clientType === 'resident' && userId) {
      clients.residents.delete(userId);
      console.log(`[WebSocket] Resident ${userId} disconnected. Total residents: ${clients.residents.size}`);
    }
  });

  // Handle errors
  ws.on('error', (error) => {
    console.error('[WebSocket] Error:', error.message);
  });

  // Send welcome message
  ws.send(JSON.stringify({
    type: 'CONNECTED',
    message: `Connected as ${clientType}${userId ? ` (${userId})` : ''}`
  }));
});

// Expose broadcast functions for notification service
app.locals.broadcastToStaff = (data) => {
  let successCount = 0;
  clients.staff.forEach(client => {
    if (client.readyState === WebSocket.OPEN) {
      try {
        client.send(JSON.stringify(data));
        successCount++;
      } catch (error) {
        console.error('[WebSocket] Error sending to staff:', error.message);
      }
    }
  });
  console.log(`[WebSocket] Broadcast to ${successCount}/${clients.staff.size} staff clients`);
};

app.locals.sendToResident = (userId, data) => {
  const client = clients.residents.get(userId);
  if (client && client.readyState === WebSocket.OPEN) {
    try {
      client.send(JSON.stringify(data));
      console.log(`[WebSocket] Sent to resident ${userId}`);
    } catch (error) {
      console.error(`[WebSocket] Error sending to resident ${userId}:`, error.message);
    }
  } else {
    console.warn(`[WebSocket] Resident ${userId} not connected`);
  }
};

// Initialize notification service
notificationService.init(app);

// Connect to MongoDB and start server
connectDB().then(() => {
  server.listen(PORT, () => {
    console.log(`Task Service running on port ${PORT}`);
    console.log(`WebSocket server running on ws://localhost:${PORT}/ws`);

    // Start the scheduler after a short delay to ensure DB is ready
    setTimeout(() => {
      schedulerService.start();
      console.log('Task scheduler started');
    }, 2000);
  });
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\nShutting down gracefully...');
  schedulerService.stop();
  process.exit(0);
});

process.on('SIGTERM', () => {
  console.log('\nShutting down gracefully...');
  schedulerService.stop();
  process.exit(0);
});
