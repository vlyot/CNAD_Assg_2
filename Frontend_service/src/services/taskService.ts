const taskApi = import.meta.env.VITE_TASK_API || 'http://localhost:3002'

// ---------------------------------------------------------------------------
// Schedule types
// ---------------------------------------------------------------------------
export interface ScheduleTaskItem {
  _id: string
  taskId: string
  name: string
  description: string
  category: string
  icon: string       // emoji chosen by admin (may be empty for legacy tasks)
  priority: string
  status: string
  time: string       // HH:MM
  days: number[]     // 1 = Monday … 7 = Sunday
}

export interface ScheduleDocument {
  _id: string
  userId: string
  schedule: ScheduleTaskItem[]
}

// ---------------------------------------------------------------------------
// Task creation
// ---------------------------------------------------------------------------
export interface CreateTaskInput {
  userId: string
  name: string
  description: string
  scheduledTime: string
  category?: string
  icon?: string      // emoji override; scheduler falls back to category if empty
  schedule?: {
    userId: string
    time: string
    days: number[]
    type?: string            // defaults to 'daily'
    tzOffsetMinutes?: number // browser's getTimezoneOffset() — added to local HH:MM to get UTC
  }
}

export async function createTask(input: CreateTaskInput) {
  if (input.schedule) {
    input.schedule.tzOffsetMinutes = new Date().getTimezoneOffset()
  }

  const res = await fetch(`${taskApi}/api/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })

  if (!res.ok) {
    let message = 'Failed to create task'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

export interface TaskApiItem {
  _id?: string
  id?: string
  name: string
  description: string
  status: string
  scheduledTime: string
  createdAt?: string
  updatedAt?: string
}

export async function listTasks(userId?: string): Promise<TaskApiItem[]> {
  const params = userId ? `?userId=${encodeURIComponent(userId)}` : ''
  const res = await fetch(`${taskApi}/api/tasks${params}`)

  if (!res.ok) {
    let message = 'Failed to fetch tasks'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default message
    }
    throw new Error(message)
  }

  return res.json()
}

// ---------------------------------------------------------------------------
// Schedule helpers
// ---------------------------------------------------------------------------

/** Fetch (and lazy-init) the active schedule for a resident. */
export async function getSchedule(userId: string): Promise<ScheduleDocument> {
  const res = await fetch(
    `${taskApi}/api/tasks/schedules?userId=${encodeURIComponent(userId)}&isActive=true`
  )

  if (!res.ok) {
    let message = 'Failed to fetch schedule'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default
    }
    throw new Error(message)
  }

  const docs: ScheduleDocument[] = await res.json()

  // If no schedules exist, return empty schedule
  if (docs.length === 0) {
    return { _id: '', userId, schedule: [] }
  }

  // If only one schedule, return it directly
  if (docs.length === 1) {
    return docs[0]
  }

  // Merge all schedule documents into a single view
  // Use the first document as the base and merge all embedded tasks
  const mergedSchedule: ScheduleDocument = {
    ...docs[0],
    schedule: docs.flatMap(doc => doc.schedule || [])
  }

  return mergedSchedule
}

/** Delete a task by ID (also pulls it from any schedule it belongs to). */
export async function deleteTask(taskId: string): Promise<void> {
  const res = await fetch(`${taskApi}/api/tasks/${encodeURIComponent(taskId)}`, {
    method: 'DELETE',
  })

  if (!res.ok) {
    let message = 'Failed to delete task'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default
    }
    throw new Error(message)
  }
}

/** Update the time and/or days on an embedded schedule task item. */
export async function updateEmbeddedTaskFields(
  scheduleId: string,
  taskItemId: string,
  fields: { time?: string; days?: number[]; tzOffsetMinutes?: number }
): Promise<ScheduleDocument> {
  // Whenever the time is being changed, stamp the current browser offset so the
  // scheduler can convert it to UTC correctly.
  if (fields.time !== undefined) {
    fields.tzOffsetMinutes = new Date().getTimezoneOffset()
  }

  const res = await fetch(
    `${taskApi}/api/tasks/schedules/${encodeURIComponent(scheduleId)}/tasks/${encodeURIComponent(taskItemId)}/fields`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(fields),
    }
  )

  if (!res.ok) {
    let message = 'Failed to update task fields'
    try {
      const data = await res.json()
      message = data?.error?.message || data?.message || message
    } catch {
      // keep default
    }
    throw new Error(message)
  }

  return res.json()
}
