/*
  SIMULATION NOTE: In production, this alarm modal would be triggered by a cron
  job via the Alert Service (port 3003). Currently simulated by clicking a task
  card for development/demo purposes. When the alert service is ready, this
  component will be triggered by incoming alert events instead of click handlers.
*/

import { useEffect } from 'react'
import { Bell } from 'lucide-react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import { cn } from '@/lib/utils'
import type { AlarmData } from '@/types/alert'

interface AlarmModalProps {
  open: boolean
  alarm: AlarmData | null
  onSnooze: () => void
  onComplete: () => void
  isSnoozing?: boolean
}

// Play a 3-beep alarm tone via the Web Audio API when the modal opens.
// Uses an OscillatorNode so no external audio file is needed.
function useAlarmSound(open: boolean) {
  useEffect(() => {
    if (!open) return;

    const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();

    const beep = (startTime: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, startTime);
      gain.gain.setValueAtTime(0.3, startTime);
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.4);
      osc.start(startTime);
      osc.stop(startTime + 0.4);
    };

    // Three beeps spaced 0.5 s apart
    beep(ctx.currentTime);
    beep(ctx.currentTime + 0.5);
    beep(ctx.currentTime + 1.0);

    return () => {
      // Close context after beeps finish
      setTimeout(() => ctx.close(), 1600);
    };
  }, [open]);
}

// Normalise scheduledTime to a clean HH:MM string in SGT (Asia/Singapore timezone)
// regardless of source format (ISO datetime from poll, locale string from WS, or plain HH:MM from click path).
function formatScheduledTime(raw: string | undefined): string {
  if (!raw) return 'now'
  const d = new Date(raw)
  if (!isNaN(d.getTime())) {
    return d.toLocaleTimeString('en-SG', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Singapore',
      hour12: true
    })
  }
  return raw // already a short time string
}

export function AlarmModal({ open, alarm, onSnooze, onComplete, isSnoozing = false }: AlarmModalProps) {
  // Hook must be called unconditionally (before any early returns)
  useAlarmSound(open);

  if (!alarm) return null

  const now = new Date()
  const currentTime = now.toLocaleTimeString('en-SG', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Singapore',
    hour12: false
  })

  // Check if snooze is disabled
  const canSnooze = alarm.canSnooze !== false

  return (
    <DialogPrimitive.Root open={open}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay
          className={cn(
            'fixed inset-0 z-50 backdrop-blur-md bg-gray-900/60',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0'
          )}
        />
        <DialogPrimitive.Content
          onInteractOutside={(e) => e.preventDefault()}
          onEscapeKeyDown={(e) => e.preventDefault()}
          className={cn(
            'fixed top-[50%] left-[50%] z-50 translate-x-[-50%] translate-y-[-50%]',
            'w-full max-w-lg rounded-2xl border bg-background p-8 shadow-2xl',
            'data-[state=open]:animate-in data-[state=closed]:animate-out',
            'data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0',
            'data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95'
          )}
        >
          <div className="flex flex-col items-center text-center gap-6">
            <Bell className="size-10 text-primary animate-bounce" />

            <DialogPrimitive.Title className="sr-only">
              Task Alarm
            </DialogPrimitive.Title>
            <DialogPrimitive.Description className="sr-only">
              It is time to complete: {alarm.taskName}
            </DialogPrimitive.Description>

            <p className="text-5xl font-bold tracking-tight">{currentTime}</p>

            <Separator />

            <div className="flex flex-col items-center gap-2">
              <span className="text-5xl">{alarm.taskIcon}</span>
              <h2 className="text-2xl font-semibold">{alarm.taskName}</h2>
              <p className="text-muted-foreground">Scheduled for {formatScheduledTime(alarm.scheduledTime)}</p>
            </div>

            <div className="flex gap-4 w-full mt-4">
              <Button
                variant="outline"
                size="lg"
                className="flex-1 text-lg"
                onClick={onSnooze}
                disabled={!canSnooze || isSnoozing}
              >
                {isSnoozing ? 'Snoozing...' : canSnooze ? 'Snooze' : 'Already snoozed'}
              </Button>
              <Button
                size="lg"
                className="flex-1 text-lg"
                onClick={onComplete}
              >
                Complete
              </Button>
            </div>
            {alarm.snoozedUntil && (
              <p className="text-sm text-muted-foreground mt-2">
                Snoozed until {new Date(alarm.snoozedUntil).toLocaleTimeString('en-SG', {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: 'Asia/Singapore',
                  hour12: true
                })}
              </p>
            )}
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
