import { useState, useEffect, useMemo } from 'react'
import { formatDistanceToNow } from 'date-fns'
import { useWebSocketAlerts } from '@/hooks/useWebSocketAlerts'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Button } from '@/components/ui/button'

interface Alert {
  _id: string
  userId: string
  username?: string
  taskName?: string
  title: string
  message: string
  staffMessage?: string
  scheduledTime: string
  createdAt: string
  type: 'reminder' | 'overdue' | 'missed' | 'snoozed'
  status: 'pending' | 'sent' | 'acknowledged' | 'dismissed'
  taskIcon?: string
}

export function StaffAlertsPanel() {
  const [polledAlerts, setPolledAlerts] = useState<Alert[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const { alerts: wsAlerts, isConnected } = useWebSocketAlerts('staff')

  const alerts = useMemo(() => {
    if (isConnected && wsAlerts.length > 0) {
      return wsAlerts as Alert[]
    }
    return polledAlerts
  }, [isConnected, wsAlerts, polledAlerts])

  const fetchStaffAlerts = async () => {
    try {
      setLoading(true)
      const taskApiUrl = import.meta.env.VITE_TASK_API || 'http://localhost:3002'
      const response = await fetch(`${taskApiUrl}/api/tasks/alerts/staff`)

      if (!response.ok) {
        throw new Error('Failed to fetch staff alerts')
      }

      const data = await response.json()
      setPolledAlerts(data)
      setError(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load alerts')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchStaffAlerts()

    const interval = setInterval(
      fetchStaffAlerts,
      isConnected ? 120000 : 30000
    )

    return () => clearInterval(interval)
  }, [isConnected])

  const handleAcknowledge = async (alertId: string) => {
    try {
      const taskApiUrl = import.meta.env.VITE_TASK_API || 'http://localhost:3002'
      const response = await fetch(
        `${taskApiUrl}/api/tasks/alerts/${alertId}/acknowledge`,
        { method: 'PATCH' }
      )

      if (!response.ok) {
        throw new Error('Failed to acknowledge alert')
      }

      setPolledAlerts((prev) => prev.filter((alert) => alert._id !== alertId))
    } catch (err) {
      console.error('Failed to acknowledge alert:', err)
    }
  }

  const handleDismiss = async (alertId: string) => {
    try {
      const taskApiUrl = import.meta.env.VITE_TASK_API || 'http://localhost:3002'
      const response = await fetch(
        `${taskApiUrl}/api/tasks/alerts/${alertId}/dismiss`,
        { method: 'PATCH' }
      )

      if (!response.ok) {
        throw new Error('Failed to dismiss alert')
      }

      setPolledAlerts((prev) => prev.filter((alert) => alert._id !== alertId))
    } catch (err) {
      console.error('Failed to dismiss alert:', err)
    }
  }

  const overdueCount = alerts.filter(
    (alert) => alert.type === 'overdue'
  ).length

  return (
    <Card className="w-full">
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-lg">Alerts</CardTitle>
            <CardDescription>Overdue task notifications</CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {isConnected ? (
              <Badge variant="outline" className="bg-green-50 text-green-700 border-green-200">
                ● Live
              </Badge>
            ) : (
              <Badge variant="outline" className="bg-yellow-50 text-yellow-700 border-yellow-200">
                ● Polling
              </Badge>
            )}
            {overdueCount > 0 && (
              <Badge variant="destructive">{overdueCount}</Badge>
            )}
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {error && (
          <div className="text-sm text-destructive mb-2">{error}</div>
        )}

        {loading && polledAlerts.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">
            Loading alerts...
          </div>
        ) : alerts.length === 0 ? (
          <div className="text-sm text-muted-foreground text-center py-8">
            No overdue alerts
          </div>
        ) : (
          <ScrollArea className="h-[400px] pr-4">
            <div className="space-y-3">
              {alerts.map((alert, index) => (
                <div key={alert._id}>
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 flex-1">
                        <span className="text-2xl mt-0.5">
                          {alert.taskIcon || '📋'}
                        </span>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium leading-none mb-1">
                            {alert.taskName || alert.title}
                          </p>
                          <p className="text-xs text-muted-foreground line-clamp-2">
                            {alert.staffMessage || alert.message}
                          </p>
                          <div className="flex items-center gap-2 mt-1.5">
                            <Badge
                              variant={alert.type === 'overdue' ? 'destructive' : 'secondary'}
                              className="text-xs"
                            >
                              {alert.type}
                            </Badge>
                            <span className="text-xs text-muted-foreground">
                              {formatDistanceToNow(new Date(alert.createdAt), {
                                addSuffix: true,
                              })}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleAcknowledge(alert._id)}
                        className="h-7 text-xs"
                      >
                        Acknowledge
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDismiss(alert._id)}
                        className="h-7 text-xs"
                      >
                        Dismiss
                      </Button>
                    </div>
                  </div>

                  {index < alerts.length - 1 && <Separator className="mt-3" />}
                </div>
              ))}
            </div>
          </ScrollArea>
        )}

        {alerts.length > 0 && (
          <div className="mt-4 pt-4 border-t">
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchStaffAlerts}
              disabled={loading}
              className="w-full text-xs"
            >
              Refresh Now
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
