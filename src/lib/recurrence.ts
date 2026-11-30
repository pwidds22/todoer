import { getLocalDateString } from './utils'

const DAY_NAMES: Record<string, string> = {
  SU: 'Sunday',
  MO: 'Monday',
  TU: 'Tuesday',
  WE: 'Wednesday',
  TH: 'Thursday',
  FR: 'Friday',
  SA: 'Saturday',
}

const DAY_MAP: Record<string, number> = {
  SU: 0,
  MO: 1,
  TU: 2,
  WE: 3,
  TH: 4,
  FR: 5,
  SA: 6,
}

interface RRuleParts {
  freq: string
  interval: number
  byDay: string | null
  byMonthDay: number | null
}

export function ordinalSuffix(n: number): string {
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) {
    return `${n}th`
  }
  switch (n % 10) {
    case 1:
      return `${n}st`
    case 2:
      return `${n}nd`
    case 3:
      return `${n}rd`
    default:
      return `${n}th`
  }
}

export function parseRRule(rule: string): RRuleParts {
  const parts: Record<string, string> = {}
  for (const segment of rule.split(';')) {
    const [key, value] = segment.split('=')
    if (key && value) {
      parts[key.trim().toUpperCase()] = value.trim().toUpperCase()
    }
  }

  return {
    freq: parts.FREQ || 'DAILY',
    interval: parts.INTERVAL ? Math.max(1, parseInt(parts.INTERVAL, 10) || 1) : 1,
    byDay: parts.BYDAY || null,
    byMonthDay: parts.BYMONTHDAY ? parseInt(parts.BYMONTHDAY, 10) : null,
  }
}

export function getNextOccurrence(recurrenceRule: string, currentDueDate: string): string {
  const { freq, interval, byDay, byMonthDay } = parseRRule(recurrenceRule)
  const [year, month, day] = currentDueDate.split('-').map(Number)
  const date = new Date(year, month - 1, day)

  switch (freq) {
    case 'DAILY': {
      date.setDate(date.getDate() + interval)
      break
    }

    case 'WEEKLY': {
      if (byDay) {
        const targetDays = byDay
          .split(',')
          .map((d) => DAY_MAP[d.trim()])
          .filter((d): d is number => d !== undefined)
          .sort((a, b) => a - b)

        if (targetDays.length > 0) {
          const currentDay = date.getDay()
          // Look for another target day later in the same calendar week (Sun=0..Sat=6)
          const nextInSameWeek = targetDays.find((d) => d > currentDay)
          if (nextInSameWeek !== undefined) {
            date.setDate(date.getDate() + (nextInSameWeek - currentDay))
          } else {
            // Jump to the first target day after advancing `interval` weeks
            const firstTarget = targetDays[0]
            const daysToSunday = 7 - currentDay
            const daysForward = daysToSunday + (interval - 1) * 7 + firstTarget
            date.setDate(date.getDate() + daysForward)
          }
          break
        }
      }
      date.setDate(date.getDate() + 7 * interval)
      break
    }

    case 'MONTHLY': {
      const targetDayOfMonth = byMonthDay ?? date.getDate()
      date.setMonth(date.getMonth() + interval, 1)
      const daysInTargetMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
      date.setDate(Math.min(targetDayOfMonth, daysInTargetMonth))
      break
    }

    case 'YEARLY': {
      const origDay = date.getDate()
      const origMonth = date.getMonth()
      date.setFullYear(date.getFullYear() + interval)
      date.setMonth(origMonth, 1)
      const daysInMonth = new Date(date.getFullYear(), origMonth + 1, 0).getDate()
      date.setDate(Math.min(origDay, daysInMonth))
      break
    }

    default: {
      date.setDate(date.getDate() + interval)
      break
    }
  }

  return getLocalDateString(date)
}

/**
 * Calculate the next due date for a recurring task.
 * Supports both 'after_completion' (and legacy 'floating') and 'fixed' schedules.
 */
export function calculateNextDueDate(
  recurrenceRule: string,
  currentDueDate: string | null,
  recurrenceType: string | null
): string {
  const type = recurrenceType || 'fixed'
  const today = getLocalDateString(new Date())

  if (type === 'after_completion' || type === 'floating' || !currentDueDate) {
    return getNextOccurrence(recurrenceRule, today)
  }

  let nextDate = getNextOccurrence(recurrenceRule, currentDueDate)
  let guard = 0
  while (nextDate <= today && guard < 1000) {
    nextDate = getNextOccurrence(recurrenceRule, nextDate)
    guard++
  }

  return nextDate
}

export function shiftDateByDelta(
  sourceDate: string | null,
  oldAnchor: string | null,
  newAnchor: string
): string | null {
  if (!sourceDate || !oldAnchor) return sourceDate
  const [sy, sm, sd] = sourceDate.split('-').map(Number)
  const [oy, om, od] = oldAnchor.split('-').map(Number)
  const [ny, nm, nd] = newAnchor.split('-').map(Number)
  const sourceMs = Date.UTC(sy, sm - 1, sd)
  const oldMs = Date.UTC(oy, om - 1, od)
  const newMs = Date.UTC(ny, nm - 1, nd)
  const offsetDays = Math.round((sourceMs - oldMs) / 86_400_000)
  const shifted = new Date(newMs + offsetDays * 86_400_000)
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`
}

export function buildRRule(parts: {
  freq: string
  interval?: number
  byDay?: string | null
  byMonthDay?: number | null
}): string {
  let rule = `FREQ=${parts.freq}`
  if (parts.interval && parts.interval > 1) {
    rule += `;INTERVAL=${parts.interval}`
  }
  if (parts.byDay) {
    rule += `;BYDAY=${parts.byDay}`
  }
  if (parts.byMonthDay != null) {
    rule += `;BYMONTHDAY=${parts.byMonthDay}`
  }
  return rule
}

export function describeRRule(rule: string | null | undefined): string {
  if (!rule) return ''
  const { freq, interval, byDay, byMonthDay } = parseRRule(rule)

  let dayDesc: string | null = null
  if (byDay) {
    const dayKeys = byDay.split(',').map((d) => d.trim())
    const weekdays = ['MO', 'TU', 'WE', 'TH', 'FR']
    if (dayKeys.length === 5 && weekdays.every((d) => dayKeys.includes(d))) {
      dayDesc = 'weekday'
    } else if (dayKeys.length === 1) {
      dayDesc = DAY_NAMES[dayKeys[0]] || dayKeys[0]
    } else {
      dayDesc = dayKeys.map((d) => DAY_NAMES[d] || d).join(', ')
    }
  }

  switch (freq) {
    case 'DAILY':
      return interval === 1 ? 'Every day' : `Every ${interval} days`

    case 'WEEKLY':
      if (dayDesc === 'weekday') {
        return interval === 1 ? 'Every weekday' : `Every ${interval} weeks on weekdays`
      }
      if (interval === 1) {
        return dayDesc ? `Every ${dayDesc}` : 'Every week'
      }
      return dayDesc ? `Every ${interval} weeks on ${dayDesc}` : `Every ${interval} weeks`

    case 'MONTHLY': {
      const monthBase = interval === 1 ? 'Every month' : `Every ${interval} months`
      return byMonthDay != null
        ? `${monthBase} on the ${ordinalSuffix(byMonthDay)}`
        : monthBase
    }

    case 'YEARLY':
      return interval === 1 ? 'Every year' : `Every ${interval} years`

    default:
      return rule
  }
}
