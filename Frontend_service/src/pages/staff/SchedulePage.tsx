import { Link, useParams } from 'react-router-dom'
import { useEffect, useState, useCallback } from 'react'
import { ArrowLeft, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Badge } from '@/components/ui/badge'
import { getUser } from '@/services/accountService'
import {
  createTask,
  deleteTask,
  getSchedule,
  updateEmbeddedTaskFields,
} from '@/services/taskService'
import type { ScheduleTaskItem, ScheduleDocument } from '@/services/taskService'

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const CATEGORIES = ['hygiene', 'medication', 'meals', 'chores', 'other'] as const

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

/** Pull a human-readable message out of an unknown caught value. */
function errMsg(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message || fallback : fallback
}

/** Convert "HH:MM" (24-h) to "h:MM AM/PM" for display. */
function formatTime(time24: string): string {
  const [h, m] = time24.split(':').map(Number)
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${m.toString().padStart(2, '0')} ${period}`
}

/** True when days array equals every-day. */
function isEveryDay(days: number[]): boolean {
  return ALL_DAYS.every((d) => days.includes(d))
}

// ---------------------------------------------------------------------------
// SchedulePage
// ---------------------------------------------------------------------------
export function SchedulePage() {
  const { id: residentId } = useParams<{ id: string }>()

  const [username, setUsername]       = useState('')
  const [scheduleDoc, setScheduleDoc] = useState<ScheduleDocument | null>(null)
  const [loadError, setLoadError]     = useState<string | null>(null)
  const [loading, setLoading]         = useState(true)

  // ─── modal state ──────────────────────────────────────────────────────────
  const [modalOpen, setModalOpen]     = useState(false)
  const [editItem, setEditItem]       = useState<ScheduleTaskItem | null>(null) // null = add mode

  const [formName, setFormName]       = useState('')
  const [formDesc, setFormDesc]       = useState('')
  const [formTime, setFormTime]       = useState('')
  const [formCategory, setFormCategory] = useState<string>('other')
  const [formDays, setFormDays]       = useState<number[]>(ALL_DAYS)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting]   = useState(false)

  // ─── data loading ─────────────────────────────────────────────────────────
  const loadSchedule = useCallback(async () => {
    if (!residentId) return
    try {
      const [user, doc] = await Promise.all([
        getUser(residentId),
        getSchedule(residentId),
      ])
      setUsername(user.username)
      setScheduleDoc(doc)
      setLoadError(null)
    } catch (err) {
      setLoadError(errMsg(err, 'Failed to load schedule'))
    } finally {
      setLoading(false)
    }
  }, [residentId])

  useEffect(() => { loadSchedule() }, [loadSchedule])

  // ─── sorted items ─────────────────────────────────────────────────────────
  const items: ScheduleTaskItem[] = (scheduleDoc?.schedule ?? [])
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time))

  // ─── modal helpers ────────────────────────────────────────────────────────
  function openAdd() {
    setEditItem(null)
    setFormName('')
    setFormDesc('')
    setFormTime('')
    setFormCategory('other')
    setFormDays(ALL_DAYS)
    setSubmitError(null)
    setModalOpen(true)
  }

  function openEdit(item: ScheduleTaskItem) {
    setEditItem(item)
    setFormName(item.name)
    setFormDesc(item.description)
    setFormTime(item.time)
    setFormCategory(item.category || 'other')
    setFormDays([...item.days])
    setSubmitError(null)
    setModalOpen(true)
  }

  function toggleDay(day: number) {
    setFormDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort()
    )
  }

  // ─── submit ───────────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!formName.trim() || !formDesc.trim() || !formTime || formDays.length === 0) return
    setSubmitError(null)
    setSubmitting(true)

    try {
      if (editItem) {
        // edit: update time + days on the embedded item
        await updateEmbeddedTaskFields(scheduleDoc!._id, editItem._id, {
          time: formTime,
          days: formDays,
        })
      } else {
        // add: create task + upsert into schedule
        await createTask({
          userId: residentId!,
          name: formName.trim(),
          description: formDesc.trim(),
          scheduledTime: formTime,
          category: formCategory,
          schedule: {
            userId: residentId!,
            time: formTime,
            days: formDays,
            type: 'daily',
          },
        })
      }
      setModalOpen(false)
      await loadSchedule() // refresh
    } catch (err) {
      setSubmitError(errMsg(err, 'Something went wrong'))
    } finally {
      setSubmitting(false)
    }
  }

  // ─── delete ───────────────────────────────────────────────────────────────
  async function handleDelete(item: ScheduleTaskItem, e: React.MouseEvent) {
    e.stopPropagation() // don't open edit modal
    try {
      await deleteTask(item.taskId)
      await loadSchedule()
    } catch (err) {
      setLoadError(errMsg(err, 'Failed to delete task'))
    }
  }

  // ─── render ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">Loading…</p>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-destructive">{loadError}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      {/* ── header ──────────────────────────────────────────────────────── */}
      <header className="border-b border-border bg-background">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link to={`/staff/resident/${residentId}`}>
              <ArrowLeft className="size-5" />
            </Link>
          </Button>
          <h1 className="text-xl font-semibold text-foreground">
            {username}'s Schedule
          </h1>
        </div>
      </header>

      {/* ── alarm list ──────────────────────────────────────────────────── */}
      <main className="container mx-auto px-4 py-6 pb-24 max-w-lg">
        {items.length === 0 && (
          <p className="text-center text-muted-foreground mt-16">
            No tasks yet. Tap + to add one.
          </p>
        )}

        {items.map((item, idx) => (
          <div key={item._id}>
            {idx > 0 && <Separator className="my-0" />}

            {/* clickable row → opens edit modal */}
            <button
              type="button"
              className="w-full flex items-center justify-between py-4 px-1 text-left hover:bg-accent/40 transition-colors rounded"
              onClick={() => openEdit(item)}
            >
              <div className="flex-1 min-w-0">
                {/* large time */}
                <p className="text-2xl font-bold text-foreground tabular-nums">
                  {formatTime(item.time)}
                </p>
                {/* task name */}
                <p className="text-sm text-muted-foreground mt-0.5 truncate">
                  {item.name}
                </p>
                {/* day chips */}
                <div className="flex flex-wrap gap-1 mt-1.5">
                  {isEveryDay(item.days) ? (
                    <Badge variant="secondary">Every Day</Badge>
                  ) : (
                    item.days
                      .slice()
                      .sort((a, b) => a - b)
                      .map((d) => (
                        <Badge key={d} variant="secondary">
                          {DAY_LABELS[d - 1]}
                        </Badge>
                      ))
                  )}
                </div>
              </div>

              {/* delete button */}
              <Button
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-destructive shrink-0"
                onClick={(e) => handleDelete(item, e)}
              >
                <Trash2 className="size-4" />
              </Button>
            </button>
          </div>
        ))}
      </main>

      {/* ── FAB ─────────────────────────────────────────────────────────── */}
      <Button
        size="icon"
        className="fixed bottom-6 right-6 size-14 rounded-full shadow-lg"
        onClick={openAdd}
      >
        <Plus className="size-6" />
      </Button>

      {/* ── add / edit modal ────────────────────────────────────────────── */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editItem ? 'Edit Task' : 'Add Task'}</DialogTitle>
          </DialogHeader>

          <form className="space-y-4" onSubmit={handleSubmit}>
            {/* task name — disabled in edit mode (name is part of the Task doc) */}
            <div className="space-y-1">
              <Label htmlFor="sched-name">Task name</Label>
              <Input
                id="sched-name"
                placeholder="e.g. Take Medication"
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                disabled={!!editItem}
              />
            </div>

            {/* description — disabled in edit mode */}
            <div className="space-y-1">
              <Label htmlFor="sched-desc">Description</Label>
              <Input
                id="sched-desc"
                placeholder="Short instructions for the resident"
                value={formDesc}
                onChange={(e) => setFormDesc(e.target.value)}
                disabled={!!editItem}
              />
            </div>

            {/* time */}
            <div className="space-y-1">
              <Label htmlFor="sched-time">Time</Label>
              <Input
                id="sched-time"
                type="time"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
              />
            </div>

            {/* category — only shown in add mode */}
            {!editItem && (
              <div className="space-y-1">
                <Label>Category</Label>
                <Select value={formCategory} onValueChange={setFormCategory}>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat.charAt(0).toUpperCase() + cat.slice(1)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* days of week toggle pills */}
            <div className="space-y-1">
              <Label>Days</Label>
              <div className="flex flex-wrap gap-1.5">
                {DAY_LABELS.map((label, i) => {
                  const day = i + 1
                  const active = formDays.includes(day)
                  return (
                    <Button
                      key={day}
                      type="button"
                      variant={active ? 'default' : 'outline'}
                      size="sm"
                      className="w-10 px-0"
                      onClick={() => toggleDay(day)}
                    >
                      {label}
                    </Button>
                  )
                })}
              </div>
            </div>

            {submitError && <p className="text-sm text-destructive">{submitError}</p>}

            <DialogFooter>
              <Button
                type="submit"
                disabled={
                  !formName.trim() ||
                  !formDesc.trim() ||
                  !formTime ||
                  formDays.length === 0 ||
                  submitting
                }
              >
                {submitting ? 'Saving…' : editItem ? 'Save' : 'Add'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}
