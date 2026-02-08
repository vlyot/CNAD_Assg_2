import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { MongoClient } from 'mongodb';

dotenv.config();

console.log('[VideoService] 🚀 Starting Dish Detection API Server...');
console.log('[VideoService] 📋 Environment variables:', {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  MONGODB_URI: process.env.MONGODB_URI ? '***configured***' : 'not configured'
});

const app = express();

// Middleware
app.use(cors());
console.log('[VideoService] 🌐 CORS middleware enabled');
app.use(express.json());
console.log('[VideoService] 📝 JSON body parser enabled');

// MongoDB connection
let db;
let dishesCollection;
let detectionHistoryCollection;

async function connectToMongoDB() {
  try {
    console.log('[VideoService] 🗄️ Connecting to MongoDB...');
    const client = new MongoClient(process.env.MONGODB_URI || 'mongodb://localhost:27017/kitchen_monitoring');
    await client.connect();
    db = client.db();
    dishesCollection = db.collection('dishes');
    detectionHistoryCollection = db.collection('detection_history');
    console.log('[VideoService] ✅ Connected to MongoDB successfully');
    console.log('[VideoService] 📊 Collections available:', {
      dishes: dishesCollection.collectionName,
      detectionHistory: detectionHistoryCollection.collectionName
    });
  } catch (error) {
    console.error('[VideoService] ❌ MongoDB connection error:', error);
  }
}

// Save detection result to database
async function saveDetectionResult(dishStatus, predictions) {
  try {
    console.log('[VideoService] 💾 Saving detection result:', {
      dishStatus,
      predictionsCount: predictions.length,
      timestamp: new Date().toISOString()
    });

    const detectionRecord = {
      timestamp: new Date(),
      status: dishStatus.status,
      confidence: dishStatus.confidence,
      items: dishStatus.items,
      predictions: predictions,
      cameraId: 'kitchen_main'
    };
    
    console.log('[VideoService] 📄 Creating detection record:', detectionRecord);
    
    await detectionHistoryCollection.insertOne(detectionRecord);
    console.log('[VideoService] ✅ Detection record inserted into history');
    
    // Update latest status in dishes collection
    const updateResult = await dishesCollection.updateOne(
      { cameraId: 'kitchen_main' },
      { 
        $set: {
          latestStatus: dishStatus,
          lastUpdated: new Date()
        }
      },
      { upsert: true }
    );
    
    console.log('[VideoService] 📊 Dishes collection update result:', {
      matchedCount: updateResult.matchedCount,
      modifiedCount: updateResult.modifiedCount,
      upsertedId: updateResult.upsertedId
    });
    
    console.log('[VideoService] ✅ Detection result saved successfully:', dishStatus.status);
  } catch (error) {
    console.error('[VideoService] ❌ Error saving detection result:', error);
    throw error;
  }
}

// REST API endpoints
app.post('/api/detection-result', async (req, res) => {
  const startTime = Date.now();
  console.log('[VideoService] 📥 POST /api/detection-result request received');
  console.log('[VideoService] 📋 Request headers:', req.headers);
  console.log('[VideoService] 📦 Request body:', req.body);
  
  try {
    const { dishStatus, predictions } = req.body;
    
    if (!dishStatus || !predictions) {
      console.log('[VideoService] ⚠️ Invalid request data:', { dishStatus, predictions });
      return res.status(400).json({ 
        error: 'Invalid request data',
        details: 'dishStatus and predictions are required'
      });
    }
    
    console.log('[VideoService] 🔄 Processing detection result...');
    await saveDetectionResult(dishStatus, predictions);
    
    const responseTime = Date.now() - startTime;
    console.log('[VideoService] ✅ Detection result processed successfully:', {
      responseTime: `${responseTime}ms`,
      status: dishStatus.status
    });
    
    res.json({ 
      success: true, 
      message: 'Detection result saved',
      processingTime: `${responseTime}ms`
    });
  } catch (error) {
    const responseTime = Date.now() - startTime;
    console.error('[VideoService] ❌ Error saving detection result:', error);
    console.log('[VideoService] ⏱️ Failed after:', `${responseTime}ms`);
    res.status(500).json({ 
      error: 'Failed to save detection result',
      processingTime: `${responseTime}ms`
    });
  }
});

app.get('/api/dishes', async (req, res) => {
  console.log('[VideoService] 📤 GET /api/dishes request received');
  const startTime = Date.now();
  
  try {
    const dishes = await dishesCollection.find({}).toArray();
    const responseTime = Date.now() - startTime;
    console.log('[VideoService] ✅ Dishes retrieved successfully:', {
      count: dishes.length,
      responseTime: `${responseTime}ms`
    });
    res.json(dishes);
  } catch (error) {
    const responseTime = Date.now() - startTime;
    console.error('[VideoService] ❌ Error fetching dishes:', error);
    res.status(500).json({ 
      error: 'Failed to fetch dishes',
      responseTime: `${responseTime}ms`
    });
  }
});

app.get('/api/detection-history', async (req, res) => {
  console.log('[VideoService] 📤 GET /api/detection-history request received');
  console.log('[VideoService] 📋 Query parameters:', req.query);
  const startTime = Date.now();
  
  try {
    const limit = parseInt(req.query.limit) || 100;
    console.log('[VideoService] 📊 Fetching history with limit:', limit);
    
    const history = await detectionHistoryCollection
      .find({})
      .sort({ timestamp: -1 })
      .limit(limit)
      .toArray();
    
    const responseTime = Date.now() - startTime;
    console.log('[VideoService] ✅ Detection history retrieved successfully:', {
      count: history.length,
      limit,
      responseTime: `${responseTime}ms`
    });
    res.json(history);
  } catch (error) {
    const responseTime = Date.now() - startTime;
    console.error('[VideoService] ❌ Error fetching detection history:', error);
    res.status(500).json({ 
      error: 'Failed to fetch detection history',
      responseTime: `${responseTime}ms`
    });
  }
});

app.get('/api/status', (req, res) => {
  console.log('[VideoService] 📤 GET /api/status request received');
  
  const statusInfo = {
    status: 'running',
    service: 'dish-detection-api',
    description: 'Kitchen dish detection service using browser camera',
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    memory: process.memoryUsage(),
    mongodb: {
      connected: !!db,
      collections: {
        dishes: !!dishesCollection,
        detectionHistory: !!detectionHistoryCollection
      }
    }
  };
  
  console.log('[VideoService] 📊 Status check:', statusInfo);
  res.json(statusInfo);
});

// Initialize services
async function initialize() {
  await connectToMongoDB();
}

// Start server
const PORT = process.env.PORT || 3005;
app.listen(PORT, async () => {
  console.log(`Dish detection API server running on port ${PORT}`);
  await initialize();
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('Shutting down gracefully...');
  process.exit(0);
});
