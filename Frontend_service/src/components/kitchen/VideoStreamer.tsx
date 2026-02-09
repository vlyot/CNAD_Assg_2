import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { 
  Camera, 
  CameraOff, 
  AlertCircle, 
  CheckCircle, 
  Clock,
  Play,
  Pause
} from 'lucide-react';
import * as tf from '@tensorflow/tfjs';
import * as cocoSsd from '@tensorflow-models/coco-ssd';
import axios from 'axios';

interface DetectionResult {
  type: 'detection_result';
  timestamp: string;
  dishStatus: {
    status: 'empty' | 'preparing' | 'in_progress' | 'completed';
    confidence: number;
    items: string[];
  };
  predictions: Array<{
    class: string;
    score: number;
    bbox: number[];
  }>;
}

interface DetectionHistory {
  timestamp: string;
  status: string;
  confidence: number;
  items: string[];
}

const VideoStreamer: React.FC = () => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationFrameRef = useRef<number | null>(null);

  const [isStreaming, setIsStreaming] = useState(false);
  const [detectionResult, setDetectionResult] = useState<DetectionResult | null>(null);
  const [detectionHistory, setDetectionHistory] = useState<DetectionHistory[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isPaused, setIsPaused] = useState(false);
  const [model, setModel] = useState<cocoSsd.ObjectDetection | null>(null);
  const [isModelLoading, setIsModelLoading] = useState(true);
  const [hasCamera, setHasCamera] = useState(true);

  const API_URL = import.meta.env.VITE_VIDEO_API_URL || 'http://localhost:3005';
  
  // Cache busting to force reload
  const CACHE_BUST = Date.now();

  console.log('[VideoStreamer] Component initialized, API_URL:', API_URL, 'Cache bust:', CACHE_BUST);

  // Expose VideoStreamer functions globally for testing
  (window as any).videoStreamerAPI = {
    startCamera: null as any,
    showVideoStreamer: null as any
  };

  // Load AI model
  useEffect(() => {
    console.log('[VideoStreamer] Starting AI model loading...');
    const loadModel = async () => {
      try {
        console.log('[VideoStreamer] Initializing TensorFlow...');
        await tf.ready();
        console.log('[VideoStreamer] TensorFlow ready, loading COCO-SSD model...');
        const loadedModel = await cocoSsd.load();
        setModel(loadedModel);
        setIsModelLoading(false);
        console.log('[VideoStreamer] ✅ AI Model loaded successfully');
      } catch (error) {
        console.error('[VideoStreamer] ❌ Error loading AI model:', error);
        setIsModelLoading(false);
        setError('Failed to load AI model');
      }
    };

    loadModel();
  }, []);

  // Check camera availability
  useEffect(() => {
    console.log('[VideoStreamer] Checking camera availability...');
    const checkCamera = async () => {
      try {
        console.log('[VideoStreamer] Requesting media devices...');
        const devices = await navigator.mediaDevices.enumerateDevices();
        console.log('[VideoStreamer] Found devices:', devices);
        const videoDevices = devices.filter(device => device.kind === 'videoinput');
        console.log('[VideoStreamer] Video devices found:', videoDevices.length, videoDevices);
        setHasCamera(videoDevices.length > 0);
        if (videoDevices.length === 0) {
          console.warn('[VideoStreamer] ⚠️ No video devices found');
          setError('No camera devices available');
        } else {
          console.log('[VideoStreamer] ✅ Camera available');
        }
      } catch (error) {
        console.error('[VideoStreamer] ❌ Error checking camera:', error);
        setHasCamera(false);
        setError('Camera access not available');
      }
    };

    checkCamera();
  }, []);

  // Start camera stream
  const startCamera = async () => {
    try {
      console.log('[VideoStreamer] 🎥 Starting camera...');
      if (!videoRef.current) {
        console.error('[VideoStreamer] Video ref not available');
        return;
      }

      console.log('[VideoStreamer] Requesting camera access with constraints:', {
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'environment'
        },
        audio: false
      });

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'environment'
        },
        audio: false
      });

      console.log('[VideoStreamer] ✅ Camera stream obtained:', stream);
      videoRef.current.srcObject = stream;
      streamRef.current = stream;
      setIsStreaming(true);
      setError(null);

      console.log('[VideoStreamer] ✅ Camera started successfully');
    } catch (error) {
      console.error('[VideoStreamer] ❌ Error accessing camera:', error);
      setError('Failed to access camera. Please ensure camera permissions are granted.');
      setIsStreaming(false);
    }
  };

  // Stop camera stream
  const stopCamera = () => {
    try {
      console.log('[VideoStreamer] 🛑 Stopping camera...');
      if (streamRef.current) {
        console.log('[VideoStreamer] Stopping media tracks...');
        streamRef.current.getTracks().forEach(track => {
          console.log('[VideoStreamer] Stopping track:', track.kind, track.label);
          track.stop();
        });
        streamRef.current = null;
      }

      if (videoRef.current) {
        console.log('[VideoStreamer] Clearing video srcObject...');
        videoRef.current.srcObject = null;
      }

      setIsStreaming(false);
      setIsPaused(false);
      
      if (animationFrameRef.current) {
        console.log('[VideoStreamer] Canceling animation frame...');
        cancelAnimationFrame(animationFrameRef.current);
        animationFrameRef.current = null;
      }

      console.log('[VideoStreamer] ✅ Camera stopped');
    } catch (error) {
      console.error('[VideoStreamer] ❌ Error stopping camera:', error);
    }
  };

  // Analyze dish status based on predictions
  const analyzeDishStatus = useCallback((predictions: cocoSsd.DetectedObject[]) => {
    console.log('[VideoStreamer] 🍽️ Analyzing dish status from predictions:', predictions);
    
    const dishClasses = ['bowl', 'plate', 'cup', 'fork', 'knife', 'spoon', 'food'];
    const relevantPredictions = predictions.filter(p => 
      dishClasses.some(cls => p.class.toLowerCase().includes(cls))
    );
    
    console.log('[VideoStreamer] Relevant predictions:', relevantPredictions);
    
    // Simple logic for dish completion detection
    const hasFood = relevantPredictions.some(p => p.class.toLowerCase().includes('food'));
    const hasUtensils = relevantPredictions.some(p => 
      ['fork', 'knife', 'spoon'].some(utensil => p.class.toLowerCase().includes(utensil))
    );
    const hasDishware = relevantPredictions.some(p => 
      ['bowl', 'plate', 'cup'].some(dish => p.class.toLowerCase().includes(dish))
    );
    
    console.log('[VideoStreamer] Detection analysis:', { hasFood, hasUtensils, hasDishware });
    
    let status: 'empty' | 'preparing' | 'in_progress' | 'completed' = 'empty';
    if (hasFood && hasUtensils && hasDishware) {
      status = 'completed';
    } else if (hasFood && hasDishware) {
      status = 'in_progress';
    } else if (hasDishware) {
      status = 'preparing';
    }
    
    const result = {
      status,
      confidence: calculateConfidence(relevantPredictions),
      items: relevantPredictions.map(p => p.class)
    };
    
    console.log('[VideoStreamer] 📊 Dish status analysis result:', result);
    return result;
  }, []);

  // Calculate confidence score
  const calculateConfidence = useCallback((predictions: cocoSsd.DetectedObject[]) => {
    if (predictions.length === 0) return 0;
    const avgScore = predictions.reduce((sum, p) => sum + p.score, 0) / predictions.length;
    return Math.round(avgScore * 100);
  }, []);

  // Process video frame for dish detection
  const processVideoFrame = useCallback(async () => {
    if (!model || isModelLoading || !videoRef.current || !canvasRef.current || isPaused) {
      console.log('[VideoStreamer] ⏭️ Skipping frame processing:', {
        hasModel: !!model,
        isModelLoading,
        hasVideo: !!videoRef.current,
        hasCanvas: !!canvasRef.current,
        isPaused
      });
      return;
    }

    try {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      
      if (!ctx) {
        console.error('[VideoStreamer] ❌ Could not get canvas context');
        return;
      }

      // Set canvas dimensions to match video
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;

      // Draw current video frame to canvas
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      console.log('[VideoStreamer] 🖼️ Processing frame for AI detection...');

      // Run object detection
      const predictions = await model.detect(canvas);
      console.log('[VideoStreamer] 🤖 AI detection results:', predictions);
      
      const dishStatus = analyzeDishStatus(predictions);
      
      const result: DetectionResult = {
        type: 'detection_result',
        timestamp: new Date().toISOString(),
        dishStatus,
        predictions: predictions.map((p: cocoSsd.DetectedObject) => ({
          class: p.class,
          score: p.score,
          bbox: p.bbox
        }))
      };
      
      console.log('[VideoStreamer] 📤 Detection result:', result);
      setDetectionResult(result);
      setDetectionHistory(prev => [{
        timestamp: new Date().toISOString(),
        ...dishStatus
      }, ...prev.slice(0, 9)]);

      // Expose current detection to window for auto-detection
      (window as any).currentVideoDetection = result;

      // Send result to server for storage
      try {
        console.log('[VideoStreamer] 📡 Sending detection result to server:', API_URL);
        await axios.post(`${API_URL}/api/detection-result`, {
          dishStatus,
          predictions: result.predictions
        });
        console.log('[VideoStreamer] ✅ Detection result saved to server');
      } catch (error) {
        console.error('[VideoStreamer] ❌ Error saving detection result:', error);
      }
      
    } catch (error) {
      console.error('[VideoStreamer] ❌ Error processing frame:', error);
    }
  }, [model, isModelLoading, isPaused, analyzeDishStatus, API_URL]);

  // Start frame capture loop
  const startDetection = useCallback(() => {
    console.log('[VideoStreamer] 🎬 Starting detection loop...');
    const detect = async () => {
      await processVideoFrame();
      
      if (!isPaused && isStreaming) {
        animationFrameRef.current = requestAnimationFrame(detect);
      }
    };
    
    detect();
  }, [processVideoFrame, isPaused, isStreaming]);

  // Start detection when camera is ready
  useEffect(() => {
    if (isStreaming && model && !isModelLoading) {
      console.log('[VideoStreamer] 🚀 Camera and model ready, starting detection...');
      // Wait a moment for camera to initialize
      const timeoutId = setTimeout(() => {
        startDetection();
      }, 1000);
      
      return () => clearTimeout(timeoutId);
    }

    // Update global API with current functions
    (window as any).videoStreamerAPI = {
      startCamera: startCamera
    };
  }, [isStreaming, model, isModelLoading, startDetection]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      console.log('[VideoStreamer] 🧹 Cleaning up component...');
      stopCamera();
    };
  }, []);

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'completed': return 'bg-green-500';
      case 'in_progress': return 'bg-yellow-500';
      case 'preparing': return 'bg-blue-500';
      case 'empty': return 'bg-gray-500';
      default: return 'bg-gray-500';
    }
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'completed': return <CheckCircle className="w-4 h-4" />;
      case 'in_progress': return <Clock className="w-4 h-4" />;
      case 'preparing': return <Camera className="w-4 h-4" />;
      case 'empty': return <CameraOff className="w-4 h-4" />;
      default: return <AlertCircle className="w-4 h-4" />;
    }
  };

  console.log('[VideoStreamer] 🎨 Rendering component, state:', {
    isStreaming,
    isModelLoading,
    hasCamera,
    error,
    isPaused,
    detectionResult: detectionResult?.dishStatus.status
  });

  return (
    <div className="space-y-6">
      {/* Camera Status */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Camera className="w-5 h-5" />
            Kitchen Camera Detection System
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-4">
            <Badge variant={hasCamera ? "default" : "destructive"}>
              {hasCamera ? "Camera Available" : "No Camera"}
            </Badge>
            <Badge variant={isModelLoading ? "secondary" : "default"}>
              {isModelLoading ? "Loading AI Model" : "AI Model Ready"}
            </Badge>
            <Badge variant={isStreaming ? "default" : "secondary"}>
              {isStreaming ? "Camera Active" : "Camera Inactive"}
            </Badge>
          </div>

          {error && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="flex gap-2">
            {!isStreaming ? (
              <Button 
                onClick={startCamera}
                disabled={!hasCamera || isModelLoading}
                className="flex items-center gap-2"
              >
                <Camera className="w-4 h-4" />
                Start Camera
              </Button>
            ) : (
              <Button 
                onClick={stopCamera}
                variant="destructive"
                className="flex items-center gap-2"
              >
                <CameraOff className="w-4 h-4" />
                Stop Camera
              </Button>
            )}
            
            {isStreaming && (
              <Button
                onClick={() => setIsPaused(!isPaused)}
                variant="outline"
                className="flex items-center gap-2"
              >
                {isPaused ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                {isPaused ? "Resume Detection" : "Pause Detection"}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Camera Feed */}
      <Card>
        <CardHeader>
          <CardTitle>Live Camera Feed</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="relative">
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full rounded-lg bg-black"
              style={{ maxHeight: '480px' }}
            />
            <canvas
              ref={canvasRef}
              className="hidden"
            />
            {isPaused && isStreaming && (
              <div className="absolute inset-0 bg-black bg-opacity-50 flex items-center justify-center rounded-lg">
                <div className="text-white text-lg font-semibold">Detection Paused</div>
              </div>
            )}
            {!isStreaming && hasCamera && (
              <div className="absolute inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center rounded-lg">
                <div className="text-white text-center">
                  <CameraOff className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">Camera is off</p>
                </div>
              </div>
            )}
            {!hasCamera && (
              <div className="absolute inset-0 bg-gray-900 bg-opacity-75 flex items-center justify-center rounded-lg">
                <div className="text-white text-center">
                  <AlertCircle className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p className="text-sm">No camera available</p>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Detection Results */}
      {detectionResult && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {getStatusIcon(detectionResult.dishStatus.status)}
              Dish Detection Status
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center gap-4">
              <Badge className={`${getStatusColor(detectionResult.dishStatus.status)} text-white`}>
                {detectionResult.dishStatus.status.replace('_', ' ').toUpperCase()}
              </Badge>
              <span className="text-sm text-gray-600">
                Confidence: {detectionResult.dishStatus.confidence}%
              </span>
            </div>
            
            {detectionResult.dishStatus.items.length > 0 && (
              <div>
                <h4 className="font-semibold mb-2">Detected Items:</h4>
                <div className="flex flex-wrap gap-2">
                  {detectionResult.dishStatus.items.map((item, index) => (
                    <Badge key={index} variant="outline">
                      {item}
                    </Badge>
                  ))}
                </div>
              </div>
            )}
            
            <div className="text-xs text-gray-500">
              Last updated: {new Date(detectionResult.timestamp).toLocaleString()}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Detection History */}
      {detectionHistory.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Recent Detection History</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {detectionHistory.map((detection, index) => (
                <div key={index} className="flex items-center justify-between p-2 border rounded">
                  <div className="flex items-center gap-2">
                    {getStatusIcon(detection.status)}
                    <span className="text-sm">{detection.status.replace('_', ' ')}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{detection.confidence}%</Badge>
                    <span className="text-xs text-gray-500">
                      {new Date(detection.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
};

export default VideoStreamer;
