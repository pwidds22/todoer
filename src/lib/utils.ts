import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Standardized Todoist-style priority mapping.
 *
 * Internal numeric priority keeps highest urgency at 4 so SQL `ORDER BY priority DESC`
 * sorts Urgent -> High -> Medium -> Low -> None naturally without mutating legacy rows:
 *   4 = P1 Urgent (Red)
 *   3 = P2 High   (Orange)
 *   2 = P3 Medium (Blue)
 *   1 = P4 Low    (Gray)
 *   0 = None      (Gray)
 */
export const PRIORITY_COLORS: Record<number, string> = {
  0: 'text-muted-foreground',
  1: 'text-muted-foreground',
  2: 'text-blue-500',
  3: 'text-orange-500',
  4: 'text-red-500',
}

export const PRIORITY_BG: Record<number, string> = {
  0: 'bg-muted-foreground/20',
  1: 'bg-muted-foreground/20',
  2: 'bg-blue-500/20',
  3: 'bg-orange-500/20',
  4: 'bg-red-500/20',
}

export const PRIORITY_DOT_BG: Record<number, string> = {
  0: 'bg-muted-foreground/50',
  1: 'bg-muted-foreground/60',
  2: 'bg-blue-500',
  3: 'bg-orange-500',
  4: 'bg-red-500',
}

export const PRIORITY_BORDER: Record<number, string> = {
  0: 'border-muted-foreground/40',
  1: 'border-muted-foreground/50',
  2: 'border-blue-500/70',
  3: 'border-orange-500/70',
  4: 'border-red-500/80',
}

export const PRIORITY_LABELS: Record<number, string> = {
  0: 'None',
  1: 'P4',
  2: 'P3',
  3: 'P2',
  4: 'P1',
}

export const PRIORITY_LONG_LABELS: Record<number, string> = {
  0: 'None',
  1: 'P4 Low',
  2: 'P3 Medium',
  3: 'P2 High',
  4: 'P1 Urgent',
}

export const PRIORITY_OPTIONS = [
  { value: 4, code: 'P1', label: 'P1 Urgent' },
  { value: 3, code: 'P2', label: 'P2 High' },
  { value: 2, code: 'P3', label: 'P3 Medium' },
  { value: 1, code: 'P4', label: 'P4 Low' },
  { value: 0, code: 'None', label: 'None' },
] as const

export function priorityToBadge(priority: number | null | undefined): string | null {
  switch (priority) {
    case 4:
      return 'P1'
    case 3:
      return 'P2'
    case 2:
      return 'P3'
    case 1:
      return 'P4'
    default:
      return null
  }
}

/**
 * Format a Date into a local-timezone YYYY-MM-DD string (avoids UTC rollover bugs).
 */
export function getLocalDateString(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function addDaysLocal(date: Date, days: number): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
  return getLocalDateString(copy)
}

export function isoTimestampToLocalDate(iso: string): string {
  return getLocalDateString(new Date(iso))
}

export function formatTimeDisplay(
  time: string | null | undefined,
  timeFormat: '12h' | '24h' = '12h'
): string {
  if (!time) return ''
  const [hStr, mStr] = time.split(':')
  const h = Number(hStr)
  const m = Number(mStr || 0)
  if (Number.isNaN(h) || Number.isNaN(m)) return time

  if (timeFormat === '24h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
  }

  const ampm = h >= 12 ? 'PM' : 'AM'
  const hour12 = h % 12 || 12
  return `${hour12}:${String(m).padStart(2, '0')} ${ampm}`
}

export function formatDueDate(
  date: string | null,
  time: string | null,
  timeFormat: '12h' | '24h' = '12h'
): string {
  if (!date) return ''
  const d = new Date(date + 'T00:00:00')
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const tomorrow = new Date(today)
  tomorrow.setDate(tomorrow.getDate() + 1)
  const taskDate = new Date(d.getFullYear(), d.getMonth(), d.getDate())

  let dateStr = ''
  if (taskDate.getTime() === today.getTime()) {
    dateStr = 'Today'
  } else if (taskDate.getTime() === tomorrow.getTime()) {
    dateStr = 'Tomorrow'
  } else if (taskDate < today) {
    const daysAgo = Math.floor((today.getTime() - taskDate.getTime()) / 86400000)
    dateStr = `${daysAgo}d overdue`
  } else {
    dateStr = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }

  if (time) {
    dateStr += ` ${formatTimeDisplay(time, timeFormat)}`
  }

  return dateStr
}

export function isOverdue(date: string | null, time: string | null): boolean {
  if (!date) return false
  const now = new Date()
  if (time) {
    const dt = new Date(`${date}T${time}`)
    return dt < now
  }
  const d = new Date(date + 'T23:59:59')
  return d < now
}

export function isWithinQuietHours(
  now: Date,
  quietStart?: string | null,
  quietEnd?: string | null
): boolean {
  if (!quietStart || !quietEnd) return false
  const [sh, sm] = quietStart.split(':').map(Number)
  const [eh, em] = quietEnd.split(':').map(Number)
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return false

  const currentMins = now.getHours() * 60 + now.getMinutes()
  const startMins = sh * 60 + sm
  const endMins = eh * 60 + em

  if (startMins === endMins) return false
  if (startMins < endMins) {
    return currentMins >= startMins && currentMins < endMins
  }
  // Overnight quiet window (e.g. 22:00 to 07:00)
  return currentMins >= startMins || currentMins < endMins
}

export function formatOverdueDuration(dueDate: string | null, dueTime: string | null): string {
  if (!dueDate) return 'Overdue'
  const due = dueTime ? new Date(`${dueDate}T${dueTime}`) : new Date(`${dueDate}T00:00:00`)
  const diffMs = Date.now() - due.getTime()
  if (diffMs < 60_000) return 'Due now'
  const mins = Math.floor(diffMs / 60_000)
  if (mins < 60) return `${mins}m overdue`
  const hours = Math.floor(mins / 60)
  const remMins = mins % 60
  if (hours < 24) return remMins > 0 ? `${hours}h ${remMins}m overdue` : `${hours}h overdue`
  const days = Math.floor(hours / 24)
  return `${days}d overdue`
}
