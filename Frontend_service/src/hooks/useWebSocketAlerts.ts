// Frontend_service/src/hooks/useWebSocketAlerts.ts
import { useEffect, useState, useRef, useCallback } from 'react';

interface Alert {
  _id: string;
  userId?: string;
  username?: string;
  taskName: string;
  taskIcon?: string;
  title?: string;
  message: string;
  staffMessage?: string;
  scheduledTime: string;
  createdAt?: string;
  canSnooze?: boolean;
  snoozedUntil?: string;
}

interface WebSocketMessage {
  type: 'CONNECTED' | 'ALERT_CREATED' | 'ALERT_VISIBLE' | 'ALERT_UPDATED';
  message?: string;
  alert?: Alert;
  alertId?: string;
  status?: string;
}

interface UseWebSocketAlertsReturn {
  alerts: Alert[];
  isConnected: boolean;
  error: string | null;
  clearAlerts: () => void;
}

/**
 * React hook for WebSocket connection to Task Service
 * Manages real-time alert notifications for staff and residents
 *
 * @param type - 'staff' for staff dashboard, 'resident' for resident tablet
 * @param userId - Required for resident connections, identifies which resident
 * @returns Object with alerts array, connection status, and error state
 */
export function useWebSocketAlerts(
  type: 'staff' | 'resident',
  userId?: string
): UseWebSocketAlertsReturn {
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [isConnected, setIsConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimeoutRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const isMountedRef = useRef(true);

  // Clear all alerts
  const clearAlerts = useCallback(() => {
    setAlerts([]);
  }, []);

  // Build WebSocket URL
  const buildWebSocketUrl = useCallback(() => {
    const baseUrl = import.meta.env.VITE_TASK_API || 'http://localhost:3002';
    const wsUrl = baseUrl.replace(/^http/, 'ws');

    const params = new URLSearchParams({ type });
    if (type === 'resident' && userId) {
      params.append('userId', userId);
    }

    return `${wsUrl}/ws?${params.toString()}`;
  }, [type, userId]);

  // Connect to WebSocket
  const connect = useCallback(() => {
    // Guard: do not open a second connection if one is already live or in progress
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    try {
      const url = buildWebSocketUrl();
      console.log('[useWebSocketAlerts] Connecting to:', url);

      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        console.log('[useWebSocketAlerts] Connected');
        setIsConnected(true);
        setError(null);
        reconnectAttemptsRef.current = 0;
      };

      ws.onmessage = (event) => {
        try {
          const data: WebSocketMessage = JSON.parse(event.data);
          console.log('[useWebSocketAlerts] Received:', data.type);

          switch (data.type) {
            case 'CONNECTED':
              console.log('[useWebSocketAlerts]', data.message);
              break;

            case 'ALERT_CREATED':
              // Staff dashboard: New overdue alert
              if (data.alert) {
                setAlerts((prev) => {
                  // Avoid duplicates
                  if (prev.some((a) => a._id === data.alert!._id)) {
                    return prev;
                  }
                  return [data.alert!, ...prev];
                });
              }
              break;

            case 'ALERT_VISIBLE':
              // Resident tablet: Alert should appear (due or snooze expired)
              if (data.alert) {
                setAlerts((prev) => {
                  // Avoid duplicates
                  if (prev.some((a) => a._id === data.alert!._id)) {
                    return prev;
                  }
                  return [data.alert!, ...prev];
                });
              }
              break;

            case 'ALERT_UPDATED':
              // Alert acknowledged or dismissed - remove from list
              if (data.alertId) {
                setAlerts((prev) => prev.filter((a) => a._id !== data.alertId));
              }
              break;

            default:
              console.warn('[useWebSocketAlerts] Unknown message type:', data.type);
          }
        } catch (err) {
          console.error('[useWebSocketAlerts] Failed to parse message:', err);
          setError('Failed to parse WebSocket message');
        }
      };

      ws.onclose = () => {
        console.log('[useWebSocketAlerts] Disconnected');
        setIsConnected(false);
        wsRef.current = null;

        // Only attempt reconnect if component is still mounted
        if (!isMountedRef.current) {
          return;
        }

        // Attempt to reconnect with exponential backoff
        const maxAttempts = 5;
        if (reconnectAttemptsRef.current < maxAttempts) {
          const delay = Math.min(1000 * Math.pow(2, reconnectAttemptsRef.current), 30000);
          console.log(`[useWebSocketAlerts] Reconnecting in ${delay}ms (attempt ${reconnectAttemptsRef.current + 1}/${maxAttempts})`);

          reconnectTimeoutRef.current = window.setTimeout(() => {
            if (isMountedRef.current) {
              reconnectAttemptsRef.current += 1;
              connect();
            }
          }, delay);
        } else {
          setError('Connection lost. Please refresh the page.');
        }
      };

      ws.onerror = (event) => {
        console.error('[useWebSocketAlerts] Error:', event);
        setError('WebSocket connection error');
      };
    } catch (err) {
      console.error('[useWebSocketAlerts] Failed to create WebSocket:', err);
      setError('Failed to establish WebSocket connection');
    }
  }, [buildWebSocketUrl]);

  // Initialize connection on mount
  useEffect(() => {
    // Validate params - silently wait if userId not yet available (auth loading)
    if (type === 'resident' && !userId) {
      // Don't log warning - this is expected during initial render before auth completes
      return;
    }

    connect();

    // Set mounted flag
    isMountedRef.current = true;

    // Cleanup on unmount
    return () => {
      isMountedRef.current = false;
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (wsRef.current) {
        // Remove onclose handler to prevent reconnect attempts during unmount
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [type, userId, connect]);

  return {
    alerts,
    isConnected,
    error,
    clearAlerts
  };
}
