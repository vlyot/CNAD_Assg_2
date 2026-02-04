# Kitchen Monitoring System - Usage Instructions

## Current Status: ✅ WORKING

The live camera feed streaming from video service to frontend is now fully operational!

## How to Use:

### 1. Access the Kitchen Monitoring Page
Navigate to: `http://localhost:3000/staff/kitchen`

### 2. Start the Live Feed
1. Click the **"Start Camera"** button
2. You should see the status indicators change:
   - **Connected** ✅ (WebSocket connection established)
   - **Streaming** ✅ (Stream request sent)
   - **Receiving Feed** ✅ (Video frames being received)

### 3. View the Live Feed
- The video feed will show simulated kitchen states:
  - 🟨 **Gray screen** = Empty Kitchen
  - 🟦 **Blue screen** = Preparing...
  - 🟩 **Green screen** = Dish Ready!

### 4. Control the Stream
- **Pause/Resume**: Use the pause button to temporarily stop frame processing
- **Stop Camera**: End the streaming session

## What's Working:

### ✅ Video Service (Port 3005)
- WebSocket server running
- Test pattern generation (10 fps)
- Stream management for multiple clients
- Proper client connection/disconnection handling

### ✅ Frontend (Port 3000)
- WebSocket client connection
- Real-time video frame display
- Status indicators
- Stream control buttons
- AI dish detection processing

### ✅ WebSocket Communication
- `start_stream` message type
- `stop_stream` message type  
- `video_frame` message type
- `stream_started`/`stream_stopped` acknowledgments

## Technical Details:

### Video Streaming Flow:
1. Frontend connects to WebSocket server
2. User clicks "Start Camera"
3. Frontend sends `start_stream` message
4. Video service starts generating test patterns
5. Video service sends `video_frame` messages (10 fps)
6. Frontend displays frames and runs AI detection
7. Detection results sent back to server for storage

### Current Implementation:
- **Simulated Camera**: Using test patterns (FFmpeg not installed)
- **Frame Rate**: 10 fps
- **Resolution**: 640x480
- **Format**: Base64 encoded SVG images
- **AI Processing**: Client-side TensorFlow.js object detection

## For Production Deployment:

1. **Install FFmpeg** on the video service server
2. **Configure real camera** device in `startCameraStream()` function
3. **Update camera device name** from "Integrated Camera" to actual device
4. **Test with real hardware** camera feed

## Testing Verification:

The system has been tested and confirmed working:
- ✅ WebSocket connections established
- ✅ Stream control messages working
- ✅ Video frames being transmitted
- ✅ Frontend receiving and displaying feed
- ✅ Status indicators updating correctly
- ✅ Multiple client support

**The live kitchen feed is now fully operational!**
