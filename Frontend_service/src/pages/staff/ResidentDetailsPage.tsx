import { Link, useParams } from 'react-router-dom'
import { useEffect, useState, useCallback } from 'react'
import { ArrowLeft, Flame, Plus, Trophy, Trash2, TrendingUp } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import { createTask, deleteTask, getSchedule, updateEmbeddedTaskFields } from '@/services/taskService'
import type { ScheduleTaskItem, ScheduleDocument } from '@/services/taskService'
import { getUserGamification } from '@/services/gamificationService'
import * as accountService from '@/services/accountService'
import type { Resident } from '@/types/staff'
import { ICON_OPTIONS, iconForCategory } from '@/constants/iconMap'

// ---------------------------------------------------------------------------
// constants
// ---------------------------------------------------------------------------
const ALL_DAYS = [1, 2, 3, 4, 5, 6, 7]
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const CATEGORIES = ['hygiene', 'medication', 'meals', 'chores', 'other'] as const

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------
function errMsg(err: unknown, fallback: string): string {
  return err instanceof Error ? err.message || fallback : fallback
}

function formatTime(time24: string): string {
  const [h, m] = time24.split(':').map(Number)
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${m.toString().padStart(2, '0')} ${period}`
}

function isEveryDay(days: number[]): boolean {
  return ALL_DAYS.every((d) => days.includes(d))
}

interface StatCardProps {
  label: string
  value: string | number
  icon: React.ReactNode
  suffix?: string
}

function StatCard({ label, value, icon, suffix }: StatCardProps) {
  return (
    <div className="text-center">
      <p className="text-sm text-muted-foreground mb-1">{label}</p>
      <div className="flex items-center justify-center gap-2">
        {icon}
        <span className="text-2xl font-bold text-foreground">{value}</span>
        {suffix && <span className="text-sm text-muted-foreground">{suffix}</span>}
      </div>
    </div>
  )
}

export function ResidentDetailsPage() {
  const { id } = useParams<{ id: string }>()
  const [resident, setResident] = useState<Resident | null>(null)
  const [residentError, setResidentError] = useState<string | null>(null)
  const [gamificationError, setGamificationError] = useState<string | null>(null)

  // schedule state
  const [scheduleDoc, setScheduleDoc] = useState<ScheduleDocument | null>(null)
  const [scheduleError, setScheduleError] = useState<string | null>(null)

  // modal state
  const [modalOpen, setModalOpen] = useState(false)
  const [editItem, setEditItem] = useState<ScheduleTaskItem | null>(null)
  const [formName, setFormName] = useState('')
  const [formDesc, setFormDesc] = useState('')
  const [formTime, setFormTime] = useState('')
  const [formCategory, setFormCategory] = useState<string>('other')
  const [formIcon, setFormIcon] = useState<string>('')
  const [formDays, setFormDays] = useState<number[]>(ALL_DAYS)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // ─── data loading ───────────────────────────────────────────────────────
  const loadSchedule = useCallback(async () => {
    if (!id) return
    try {
      const doc = await getSchedule(id)
      setScheduleDoc(doc)
      setScheduleError(null)
    } catch (err) {
      setScheduleError(errMsg(err, 'Failed to load schedule'))
    }
  }, [id])

  useEffect(() => {
    let isMounted = true
    async function loadResident() {
      if (!id) return
      try {
        const [user, units, gamification] = await Promise.all([
          accountService.getUser(id),
          accountService.listUnits({ isActive: true }),
          getUserGamification(id)
        ])
        if (!isMounted) return
        const unitMap = new Map(units.map((unit) => [unit.id, unit.unitNumber]))

        const mapped: Resident = {
          id: user.id,
          name: user.username,
          unit: user.unitId ? `Unit ${unitMap.get(user.unitId) || user.unitId}` : 'Unassigned',
          status: 'good',
          tasksCompleted: 0,
          tasksTotal: 0,
          currentStreak: gamification.currentStreak || 0,
          longestStreak: gamification.longestStreak || 0,
          totalPoints: gamification.points || 0,
          badges: []
        }
        setResident(mapped)
        setResidentError(null)
        setGamificationError(null)
      } catch (err: any) {
        if (!isMounted) return
        setResidentError(err?.message || 'Resident not found')
        setGamificationError(err?.message || 'Failed to load gamification')
      }
    }

    loadResident()
    loadSchedule()
    return () => {
      isMounted = false
    }
  }, [id, loadSchedule])

  // ─── sorted schedule items ──────────────────────────────────────────────
  const scheduleItems: ScheduleTaskItem[] = (scheduleDoc?.schedule ?? [])
    .slice()
    .sort((a, b) => a.time.localeCompare(b.time))

  // ─── modal helpers ──────────────────────────────────────────────────────
  function openAdd() {
    setEditItem(null)
    setFormName('')
    setFormDesc('')
    setFormTime('')
    setFormCategory('other')
    setFormIcon('')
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

  // ─── submit ─────────────────────────────────────────────────────────────
  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!formName.trim() || !formDesc.trim() || !formTime || formDays.length === 0) return
    setSubmitError(null)
    setSubmitting(true)
    try {
      if (editItem) {
        await updateEmbeddedTaskFields(scheduleDoc!._id, editItem._id, {
          time: formTime,
          days: formDays,
        })
      } else {
        await createTask({
          userId: id!,
          name: formName.trim(),
          description: formDesc.trim(),
          scheduledTime: formTime,
          category: formCategory,
          icon: formIcon,
          schedule: {
            userId: id!,
            time: formTime,
            days: formDays,
            type: 'daily',
          },
        })
      }
      setModalOpen(false)
      await loadSchedule()
    } catch (err) {
      setSubmitError(errMsg(err, 'Something went wrong'))
    } finally {
      setSubmitting(false)
    }
  }

  // ─── delete ─────────────────────────────────────────────────────────────
  async function handleDelete(item: ScheduleTaskItem, e: React.MouseEvent) {
    e.stopPropagation()
    try {
      await deleteTask(item.taskId)
      await loadSchedule()
    } catch (err) {
      setScheduleError(errMsg(err, 'Failed to delete task'))
    }
  }

  if (!resident || residentError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <p className="text-muted-foreground">{residentError || 'Resident not found'}</p>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-background">
        <div className="container mx-auto px-4 py-4 flex items-center gap-4">
          <Button variant="ghost" size="icon" asChild>
            <Link to="/staff">
              <ArrowLeft className="size-5" />
            </Link>
          </Button>
          <h1 className="text-xl font-semibold text-foreground">Resident Details</h1>
        </div>
      </header>

      <main className="container mx-auto px-4 py-6 space-y-6">
        <Card>
          <CardContent className="pt-6">
            <div className="flex items-start gap-6">
              <Avatar className="size-20">
                <AvatarImage src={resident.avatarUrl} alt={resident.name} />
                <AvatarFallback className="text-2xl">
                  {resident.name
                    .split(' ')
                    .map((n) => n[0])
                    .join('')}
                </AvatarFallback>
              </Avatar>

              <div className="flex-1">
                <h2 className="text-2xl font-bold text-foreground">{resident.name}</h2>
                <p className="text-muted-foreground">{resident.unit}</p>

                <div className="grid grid-cols-3 gap-8 mt-6">
                  <StatCard
                    label="Current Streak"
                    value={resident.currentStreak}
                    icon={<Flame className="size-5 text-orange-500" />}
                    suffix="days"
                  />
                  <StatCard
                    label="Total Points"
                    value={resident.totalPoints}
                    icon={<Trophy className="size-5 text-yellow-500" />}
                  />
                  <StatCard
                    label="Longest Streak"
                    value={resident.longestStreak}
                    icon={<TrendingUp className="size-5 text-blue-500" />}
                    suffix="days"
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>
                User's Schedule{' '}
                <small className="text-xs font-normal text-muted-foreground">
                  — tap a task to edit it
                </small>
              </CardTitle>
              <Button size="icon" variant="secondary" onClick={openAdd}>
                <Plus className="size-4" />
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-6">
            {gamificationError && (
              <p className="text-sm text-destructive">{gamificationError}</p>
            )}
            {scheduleError && (
              <p className="text-sm text-destructive">{scheduleError}</p>
            )}

            {/* schedule items from the schedule document */}
            {scheduleItems.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-2">
                No tasks yet. Tap + to add one.
              </p>
            ) : (
              <div>
                {scheduleItems.map((item, idx) => (
                  <div key={item._id}>
                    {idx > 0 && <Separator className="my-0" />}
                    <button
                      type="button"
                      className="w-full flex items-center justify-between py-4 px-1 text-left hover:bg-accent/40 transition-colors rounded"
                      onClick={() => openEdit(item)}
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex items-baseline gap-2">
                          <p className="text-xl font-bold text-foreground tabular-nums">
                            {formatTime(item.time)}
                          </p>
                          <span className="text-lg">{item.icon || iconForCategory(item.category)}</span>
                        </div>
                        <p className="text-sm text-muted-foreground mt-0.5 truncate">
                          {item.name}
                        </p>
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
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      {/* ── add / edit modal ──────────────────────────────────────────── */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editItem ? 'Edit Task' : 'Add Task'}</DialogTitle>
          </DialogHeader>

          <form className="space-y-4" onSubmit={handleSubmit}>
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

            <div className="space-y-1">
              <Label htmlFor="sched-time">Time</Label>
              <Input
                id="sched-time"
                type="time"
                value={formTime}
                onChange={(e) => setFormTime(e.target.value)}
              />
            </div>

            {!editItem && (
              <>
                <div className="space-y-1">
                  <Label>Category</Label>
                  <Select
                    value={formCategory}
                    onValueChange={(cat) => {
                      setFormCategory(cat)
                      setFormIcon(iconForCategory(cat))
                    }}
                  >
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

                <div className="space-y-1">
                  <Label>Icon</Label>
                  <div className="flex gap-2">
                    {ICON_OPTIONS.map((opt) => {
                      const active = formIcon === opt.icon
                      return (
                        <Button
                          key={opt.category}
                          type="button"
                          variant={active ? 'default' : 'outline'}
                          size="sm"
                          className="w-10 px-0 text-xl"
                          onClick={() => setFormIcon(opt.icon)}
                          aria-label={opt.label}
                        >
                          {opt.icon}
                        </Button>
                      )
                    })}
                  </div>
                </div>
              </>
            )}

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
