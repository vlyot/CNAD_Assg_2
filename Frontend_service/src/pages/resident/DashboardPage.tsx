import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, CheckCircle2, Calendar, Trophy, Camera, Eye, EyeOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ResidentHeader } from '@/components/resident/ResidentHeader';
import { TaskCard } from '@/components/resident/TaskCard';
import { AlarmModal } from '@/components/resident/AlarmModal';
import { useTabletAuth } from '@/context/TabletAuthContext';
import { useWebSocketAlerts } from '@/hooks/useWebSocketAlerts';
import { getUserGamification } from '@/services/gamificationService';
import type { AlarmData } from '@/types/alert';
import type { TabletTask } from '@/types/resident';
import { iconForCategory } from '@/constants/iconMap';
import VideoStreamer from '@/components/kitchen/VideoStreamer';

// Helper function to determine task status based on time and completion
const getTaskStatus = (taskStatus: string, scheduledTime: string): TabletTask['status'] => {
  console.log(`[getTaskStatus] Input: taskStatus=${taskStatus}, scheduledTime=${scheduledTime}`);
  
  if (taskStatus === 'completed') return 'completed';
  
  const now = new Date();
  const [hours, minutes] = scheduledTime.split(':').map(Number);
  const taskTime = new Date();
  taskTime.setHours(hours, minutes, 0, 0);
  
  const diffMs = taskTime.getTime() - now.getTime();
  const diffMinutes = diffMs / (1000 * 60);
  
  console.log(`[getTaskStatus] Now: ${now.toTimeString()}, Task time: ${taskTime.toTimeString()}, diffMinutes: ${diffMinutes}`);
  
  let status: TabletTask['status'];
  if (diffMinutes < -30) status = 'overdue';
  else if (diffMinutes <= 0) status = 'due_now';
  else status = 'upcoming';
  
  console.log(`[getTaskStatus] Returning status: ${status}`);
  return status;
};

const transformScheduleToTabletTask = (row: any): TabletTask => {
  const embedded = row.task || {};

  console.log(`[transformScheduleToTabletTask] Processing row:`, row);
  console.log(`[transformScheduleToTabletTask] Embedded task:`, embedded);

  const result = {
    id: row._id,                 // row id
    taskId: row.taskItemId,      // embedded task id
    scheduleId: row.scheduleId,
    name: embedded.name || "Untitled Task",
    icon: embedded.icon || iconForCategory(embedded.category || "other"),
    scheduledTime: row.time,
    completedTime: embedded.status === "completed" ? row.time : undefined,
    status: getTaskStatus(embedded.status || "pending", row.time),
  };

  console.log(`[transformScheduleToTabletTask] Transformed task:`, result);
  return result;
};

export function ResidentDashboardPage() {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [alarmOpen, setAlarmOpen] = useState(false);
  const [alarmData, setAlarmData] = useState<AlarmData | null>(null);
  const [tasks, setTasks] = useState<TabletTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSnoozing, setIsSnoozing] = useState(false);
  const [points, setPoints] = useState(0);
  const [showVideoStreamer, setShowVideoStreamer] = useState(false);
  const [isAutoDetecting, setIsAutoDetecting] = useState(false);
  const [autoDetectionTaskId, setAutoDetectionTaskId] = useState<string | null>(null);
  const navigate = useNavigate();

  const { currentUser, isAuthenticated, isLoading, tabletConfig } = useTabletAuth();

  // WebSocket connection for real-time alerts
  const { alerts: wsAlerts, isConnected: wsConnected } = useWebSocketAlerts('resident', currentUser?.id);

  // Track alert IDs that have already triggered the modal (avoids re-firing on poll)
  const triggeredAlertsRef = useRef<Set<string>>(new Set());

  // Redirect if not authenticated
  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      navigate('/resident');
    }
  }, [isAuthenticated, isLoading, navigate]);

  // Redirect if tablet not configured
  useEffect(() => {
    if (!isLoading && !tabletConfig) {
      navigate('/resident');
    }
  }, [tabletConfig, isLoading, navigate]);

  // Fetch tasks from task service
  const fetchTasks = useCallback(async () => {
    if (!currentUser) return;

    try {
      setLoading(true);
      setError(null);

      const residentId =
        (currentUser as any)?.userId ||
        (currentUser as any)?._id ||
        (currentUser as any)?.id ||
        null;

      if (!residentId) {
        throw new Error("Resident ID not found in currentUser");
      }

      // Fetch gamification points
      try {
        const gamification = await getUserGamification(residentId);
        setPoints(gamification.points || 0);
      } catch (err) {
        console.error('Error fetching gamification:', err);
      }

      const d = new Date();
      const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

      console.log(`[Dashboard] Fetching tasks for residentId: ${residentId}, date: ${today}`);
      console.log(`[Dashboard] Request URL: http://localhost:3002/api/tasks/user/${residentId}/timetable?date=${today}`);

      const response = await fetch(
        `http://localhost:3002/api/tasks/user/${residentId}/timetable?date=${today}`
      );

      console.log(`[Dashboard] Response status: ${response.status}, ok: ${response.ok}`);

      if (!response.ok) {
        const text = await response.text().catch(() => "");
        console.error(`[Dashboard] Failed response text: ${text}`);
        throw new Error(`Failed to fetch tasks (${response.status}): ${text}`);
      }

      const schedules = await response.json();
      console.log(`[Dashboard] Raw schedules from API:`, schedules);
      console.log(`[Dashboard] Number of schedules: ${schedules.length}`);

      const tabletTasks = schedules.map(transformScheduleToTabletTask);
      console.log(`[Dashboard] Transformed tablet tasks:`, tabletTasks);
      console.log(`[Dashboard] Number of tablet tasks: ${tabletTasks.length}`);

      // Check for dishes tasks specifically
      const dishesTasks = tabletTasks.filter((task: TabletTask) => 
        task.name.toLowerCase().includes('dish')
      );
      console.log(`[Dashboard] Dishes tasks found: ${dishesTasks.length}`, dishesTasks);

      // Sort tasks by scheduled time
      tabletTasks.sort((a: TabletTask, b: TabletTask) => a.scheduledTime.localeCompare(b.scheduledTime));

      setTasks(tabletTasks);
      console.log(`[Dashboard] Final tasks set:`, tabletTasks);
      
      // Send debug info to backend for logging
      try {
        await fetch('http://localhost:3002/api/debug/frontend-logs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            type: 'dashboard_tasks',
            data: {
              totalTasks: tabletTasks.length,
              dishesTasksCount: dishesTasks.length,
              tasks: tabletTasks,
              dishesTasks: dishesTasks,
              completedTasks: tabletTasks.filter((t: TabletTask) => t.status === 'completed'),
              upcomingTasks: tabletTasks.filter((t: TabletTask) => t.status !== 'completed'),
              timestamp: new Date().toISOString()
            }
          })
        });
      } catch (debugErr) {
        console.error('Failed to send debug info:', debugErr);
      }
    } catch (err) {
      console.error('Error fetching tasks:', err);
      setError((err as Error).message);

      // Fallback to mock data if API fails
      setTasks([]);
    } finally {
      setLoading(false);
    }
  }, [currentUser]);

  useEffect(() => {
    if (isAuthenticated && currentUser) {
      fetchTasks();

      // Set up polling for real-time updates
      const interval = setInterval(fetchTasks, 60000); // Refresh every minute
      return () => clearInterval(interval);
    }
  }, [isAuthenticated, currentUser, fetchTasks]);

  // Show modal when WebSocket alert arrives
  useEffect(() => {
    if (wsAlerts.length > 0) {
      const latestAlert = wsAlerts[0];
      if (latestAlert._id && triggeredAlertsRef.current.has(latestAlert._id)) return;
      if (latestAlert._id) triggeredAlertsRef.current.add(latestAlert._id);

      setAlarmData({
        _id: latestAlert._id,
        taskName: latestAlert.taskName,
        taskIcon: latestAlert.taskIcon || iconForCategory('other'),
        scheduledTime: latestAlert.scheduledTime,
        canSnooze: latestAlert.canSnooze,
        snoozedUntil: latestAlert.snoozedUntil,
        message: latestAlert.message
      });
      setAlarmOpen(true);
    }
  }, [wsAlerts]);

  // Polling fallback: when WebSocket is disconnected, poll for pending alerts
  // every 30 seconds. Mirrors the hybrid approach used by the staff AlertsPanel.
  useEffect(() => {
    if (wsConnected || !isAuthenticated || !currentUser) return;

    const residentId =
      (currentUser as any)?.userId ||
      (currentUser as any)?._id ||
      (currentUser as any)?.id ||
      null;
    if (!residentId) return;

    const pollAlerts = async () => {
      try {
        console.log(`[Dashboard] Polling alerts for residentId: ${residentId}`);
        const res = await fetch(
          `http://localhost:3002/api/tasks/user/${residentId}/alerts?status=pending`
        );
        console.log(`[Dashboard] Alerts response status: ${res.status}, ok: ${res.ok}`);
        
        if (!res.ok) return;
        const alerts: Array<{ _id: string; isVisible?: boolean; taskName?: string; taskIcon?: string; scheduledTime?: string; canSnooze?: boolean; snoozedUntil?: string; message?: string }> = await res.json();
        
        console.log(`[Dashboard] Raw alerts from API:`, alerts);
        console.log(`[Dashboard] Number of alerts: ${alerts.length}`);

        // Find the first visible alert we haven't already shown
        const newAlert = alerts.find(
          (a) => a.isVisible !== false && !triggeredAlertsRef.current.has(a._id)
        );
        
        if (newAlert) {
          console.log(`[Dashboard] Found new alert to show:`, newAlert);
          triggeredAlertsRef.current.add(newAlert._id);
          setAlarmData({
            _id: newAlert._id,
            taskName: newAlert.taskName || 'Task',
            taskIcon: newAlert.taskIcon || iconForCategory('other'),
            scheduledTime: newAlert.scheduledTime || 'now',
            canSnooze: newAlert.canSnooze,
            snoozedUntil: newAlert.snoozedUntil,
            message: newAlert.message
          });
          setAlarmOpen(true);
        } else {
          console.log(`[Dashboard] No new alerts to show`);
        }
      } catch (err) {
        console.warn('[DashboardPage] Alert poll failed:', err);
      }
    };

    // Poll immediately, then every 30 s while disconnected
    pollAlerts();
    const interval = setInterval(pollAlerts, 30000);
    return () => clearInterval(interval);
  }, [wsConnected, isAuthenticated, currentUser]);

  // Simulates a cron-triggered alarm by clicking a task card.
  // TODO: Replace with alert service polling/WebSocket when ready.
  const handleTaskClick = useCallback((task: TabletTask) => {
    setAlarmData({
      taskName: task.name,
      taskIcon: task.icon,
      scheduledTime: task.scheduledTime,
      canSnooze: true
    });
    setAlarmOpen(true);
  }, []);

  const handleSnooze = useCallback(async () => {
    if (!alarmData) return;
    setIsSnoozing(true);

    try {
      // Fast-path: WebSocket-triggered alarm — snooze via alert endpoint
      if (alarmData._id) {
        const res = await fetch(`http://localhost:3002/api/tasks/alerts/${alarmData._id}/snooze`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) throw new Error('Failed to snooze alert');
        // Close the modal
        setAlarmOpen(false);
        setAlarmData(null);
        // Refresh the task list to show the snoozed task
        await fetchTasks();
        return;
      }

      // Slow-path: click-triggered alarm — update embedded task status directly
      const task = tasks.find(t => t.name === alarmData.taskName);
      if (!task) throw new Error('Task not found');

      const res = await fetch(`http://localhost:3002/api/tasks/schedules/${task.scheduleId}/tasks/${task.taskId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'snoozed' }),
      });
      if (!res.ok) throw new Error('Failed to snooze task');

      // Refresh the task list to show the snoozed task
      await fetchTasks();
    } catch (err) {
      console.error('Error snoozing:', err);
    } finally {
      setIsSnoozing(false);
      setAlarmOpen(false);
    }
  }, [alarmData, tasks, fetchTasks]);

  const handleComplete = useCallback(async () => {
    if (!alarmData) return;

    try {
      // Fast-path: WebSocket-triggered alarm — acknowledge via alert endpoint
      if (alarmData._id) {
        const res = await fetch(`http://localhost:3002/api/tasks/alerts/${alarmData._id}/acknowledge`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
        });
        if (!res.ok) throw new Error('Failed to acknowledge alert');
        // Close the modal
        setAlarmOpen(false);
        setAlarmData(null);
        // Refresh the task list to show the completed task
        await fetchTasks();
        return;
      }

      // Slow-path: click-triggered alarm — update embedded task status directly
      const task = tasks.find(t => t.name === alarmData.taskName);
      if (!task) throw new Error('Task not found');

      const res = await fetch(`http://localhost:3002/api/tasks/schedules/${task.scheduleId}/tasks/${task.taskId}/status`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'completed' }),
      });
      if (!res.ok) throw new Error('Failed to complete task');

      // Refresh the task list to show the completed task
      await fetchTasks();
    } catch (err) {
      console.error('Error completing task:', err);
    } finally {
      setAlarmOpen(false);
    }
  }, [alarmData, tasks, fetchTasks]);

  // Automatic dish detection for dishes tasks
  const handleAutoDishDetection = useCallback(async (task: TabletTask) => {
    if (!task || task.status === 'completed' || isAutoDetecting) return;

    console.log(`[AutoDetection] Starting dish detection for task: ${task.name}`);
    setIsAutoDetecting(true);
    setAutoDetectionTaskId(task.id);

    try {
      // Show VideoStreamer if not already visible
      if (!showVideoStreamer) {
        setShowVideoStreamer(true);
        // Wait a moment for VideoStreamer to initialize
        await new Promise(resolve => setTimeout(resolve, 2000));
      }

      // Get detection result from VideoStreamer component
      // We'll need to modify VideoStreamer to expose its current detection state
      const maxWaitTime = 10000; // 10 seconds max wait
      const checkInterval = 500; // Check every 500ms
      let elapsedTime = 0;

      while (elapsedTime < maxWaitTime) {
        // Try to get current detection result from VideoStreamer
        const detectionResult = (window as any).currentVideoDetection;
        
        if (detectionResult && detectionResult.dishStatus) {
          const { status, confidence, items } = detectionResult.dishStatus;
          
          console.log(`[AutoDetection] Detection result:`, { status, confidence, items });
          
          // Check if dishes are detected (completed status or high confidence with dish items)
          const dishesDetected = status === 'completed' || 
            (confidence > 60 && items.some((item: string) => 
              ['bowl', 'plate', 'cup', 'food'].includes(item.toLowerCase())
            ));

          if (dishesDetected) {
            console.log(`[AutoDetection] ✅ Dishes detected! Marking task as completed.`);
            // Mark task as completed without alarm
            const res = await fetch(`http://localhost:3002/api/tasks/schedules/${task.scheduleId}/tasks/${task.taskId}/status`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ status: 'completed' }),
            });
            
            if (res.ok) {
              // Refresh tasks to show completion
              await fetchTasks();
              console.log(`[AutoDetection] ✅ Task ${task.name} marked as completed automatically.`);
            } else {
              throw new Error('Failed to mark task as completed');
            }
            return;
          } else {
            console.log(`[AutoDetection] ❌ No dishes detected. Will trigger normal alarm.`);
            // No dishes detected, trigger normal alarm flow
            setAlarmData({
              _id: `auto-${task.id}`,
              taskName: task.name,
              taskIcon: task.icon,
              scheduledTime: task.scheduledTime,
              canSnooze: true,
              message: `Time to ${task.name.toLowerCase()}! Please complete your task.`
            });
            setAlarmOpen(true);
            return;
          }
        }

        await new Promise(resolve => setTimeout(resolve, checkInterval));
        elapsedTime += checkInterval;
      }

      // Timeout reached - trigger normal alarm
      console.log(`[AutoDetection] ⏰ Detection timeout. Triggering normal alarm.`);
      setAlarmData({
        _id: `auto-${task.id}`,
        taskName: task.name,
        taskIcon: task.icon,
        scheduledTime: task.scheduledTime,
        canSnooze: true,
        message: `Time to ${task.name.toLowerCase()}! Please complete your task.`
      });
      setAlarmOpen(true);

    } catch (error) {
      console.error(`[AutoDetection] Error:`, error);
      // Fallback to normal alarm on error
      setAlarmData({
        _id: `auto-${task.id}`,
        taskName: task.name,
        taskIcon: task.icon,
        scheduledTime: task.scheduledTime,
        canSnooze: true,
        message: `Time to ${task.name.toLowerCase()}! Please complete your task.`
      });
      setAlarmOpen(true);
    } finally {
      setIsAutoDetecting(false);
      setAutoDetectionTaskId(null);
    }
  }, [showVideoStreamer, isAutoDetecting, fetchTasks]);

  // Check for dishes tasks that need auto-detection
  const checkDishesTasks = useCallback(() => {
    const dishesTasks = tasks.filter(task => 
      task.status === 'due_now' && 
      task.name.toLowerCase().includes('dish')
    );

    dishesTasks.forEach(task => {
      console.log(`[AutoDetection] Found dishes task: ${task.name}, status: ${task.status}`);
      handleAutoDishDetection(task);
    });
  }, [tasks, handleAutoDishDetection]);

  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Auto-detection effect for dishes tasks
  useEffect(() => {
    // Check for dishes tasks every 30 seconds
    const interval = setInterval(() => {
      checkDishesTasks();
    }, 30000);

    return () => clearInterval(interval);
  }, [checkDishesTasks]);

  if (isLoading || loading) {
    return (
      <div className="h-screen overflow-hidden bg-background flex items-center justify-center">
        <Loader2 className="size-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!currentUser) {
    return null;
  }

  if (error) {
    return (
      <div className="h-screen overflow-hidden bg-background flex items-center justify-center">
        <div className="text-center">
          <p className="text-red-500 mb-2">Error loading tasks</p>
          <p className="text-sm text-gray-500">{error}</p>
        </div>
      </div>
    );
  }

  const completedTasks = tasks.filter((t) => t.status === 'completed');
  const upcomingTasks = tasks.filter((t) => t.status !== 'completed');

  console.log(`[Dashboard] Task breakdown - Total: ${tasks.length}, Completed: ${completedTasks.length}, Upcoming: ${upcomingTasks.length}`);
  console.log(`[Dashboard] Completed tasks:`, completedTasks);
  console.log(`[Dashboard] Upcoming tasks:`, upcomingTasks);

  return (
    <div className="h-screen overflow-hidden bg-background flex flex-col">
      <ResidentHeader currentTime={currentTime} />

      <main className="flex-1 flex flex-col overflow-hidden px-6 pb-4">
        <Separator className="mb-3" />

        <div className="flex-1 grid grid-cols-3 grid-rows-2 gap-3 overflow-hidden">
          {upcomingTasks.map((task) => (
            <TaskCard key={task.id} task={task} onClick={() => handleTaskClick(task)} />
          ))}
          {completedTasks.map((task) => (
            <TaskCard key={task.id} task={task} />
          ))}
        </div>

        {/* VideoStreamer Component - Hidden by default, positioned at bottom of tasks */}
        {showVideoStreamer && (
          <div className="mt-4 max-h-80 overflow-y-auto">
            <div className="bg-gray-50 rounded-lg p-4 border border-gray-200">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-semibold text-gray-700">Kitchen Camera Detection</h3>
                  {isAutoDetecting && (
                    <div className="flex items-center gap-2">
                      <div className="w-2 h-2 bg-blue-500 rounded-full animate-pulse"></div>
                      <span className="text-xs text-blue-600">Auto-detecting...</span>
                      {autoDetectionTaskId && (
                        <Badge variant="outline" className="text-xs">
                          Task {autoDetectionTaskId.slice(-4)}
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
                <button
                  onClick={() => setShowVideoStreamer(false)}
                  className="text-gray-500 hover:text-gray-700"
                >
                  <EyeOff className="w-4 h-4" />
                </button>
              </div>
              <VideoStreamer />
            </div>
          </div>
        )}
      </main>

      <footer className="px-6 py-2 border-t border-border">
        <div className="flex items-center justify-between w-full">
          <div className="flex items-center gap-4 text-sm">
            <Badge variant="outline" className="gap-2 text-green-500 border-green-800">
              <CheckCircle2 className="size-4" />
              {completedTasks.length} completed
            </Badge>
            <Badge variant="outline" className="gap-2 text-yellow-500 border-yellow-800">
              <Calendar className="size-4" />
              {upcomingTasks.length} upcoming
            </Badge>
            <Badge variant="outline" className="gap-2 text-blue-500 border-blue-800">
              <Trophy className="size-4" />
              {points} points
            </Badge>
          </div>
          
          {/* VideoStreamer Toggle Button - Moved to footer */}
          <button
            onClick={() => setShowVideoStreamer(!showVideoStreamer)}
            className="flex items-center gap-2 px-3 py-1 text-xs bg-gray-100 hover:bg-gray-200 rounded-md transition-colors opacity-50 hover:opacity-100"
            title="Toggle Kitchen Camera Detection"
          >
            {showVideoStreamer ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <Camera className="w-3 h-3" />
            {showVideoStreamer ? 'Hide Camera' : 'Show Camera'}
          </button>
        </div>
      </footer>

      <AlarmModal
        open={alarmOpen}
        alarm={alarmData}
        onSnooze={handleSnooze}
        onComplete={handleComplete}
        isSnoozing={isSnoozing}
      />
    </div>
  );
}
