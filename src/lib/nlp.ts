import * as chrono from 'chrono-node'
import { getLocalDateString } from './utils'

export interface ParsedTask {
  title: string
  dueDate: string | null // YYYY-MM-DD
  dueTime: string | null // HH:MM
  priority: number // 0=none, 1=P4 low, 2=P3 medium, 3=P2 high, 4=P1 urgent
  projectName: string | null
  labelNames: string[]
  recurrence: string | null
  recurrenceType: 'fixed' | 'after_completion' | null
}

/**
 * Parse natural language task input using Todoist-style conventions:
 *   p1 -> 4 (Urgent), p2 -> 3 (High), p3 -> 2 (Medium), p4 -> 1 (Low)
 *   !!! / !!!! -> 4, !! -> 3, ! -> 2
 *   #project, @label
 *   "every day", "every! 3 days" (after completion), "every weekday", "every monday"
 */
export function parseTaskInput(input: string): ParsedTask {
  let text = input.trim()
  let priority = 0
  const labelNames: string[] = []
  let projectName: string | null = null

  // Extract Todoist-style priority: p1 (Urgent=4), p2 (High=3), p3 (Medium=2), p4 (Low=1)
  const priorityMatch = text.match(/\bp([1-4])\b/i)
  if (priorityMatch) {
    const todoistP = parseInt(priorityMatch[1], 10)
    priority = 5 - todoistP // p1->4, p2->3, p3->2, p4->1
    text = text.replace(priorityMatch[0], '').trim()
  } else {
    const bangMatch = text.match(/(?:^|\s)(!{1,4})(?=\s|$)/)
    if (bangMatch) {
      const count = bangMatch[1].length
      priority = count >= 3 ? 4 : count === 2 ? 3 : 2
      text = text.replace(bangMatch[0], ' ').trim()
    }
  }

  // Extract labels: @labelname
  const labelRegex = /@(\w[\w-]*)/g
  let labelMatch
  while ((labelMatch = labelRegex.exec(text)) !== null) {
    labelNames.push(labelMatch[1])
  }
  text = text.replace(/@\w[\w-]*/g, '').trim()

  // Extract project: #projectname
  const projectMatch = text.match(/#(\w[\w-]*)/)
  if (projectMatch) {
    projectName = projectMatch[1]
    text = text.replace(/#\w[\w-]*/, '').trim()
  }

  // Extract recurrence patterns before date parsing ("every!" = after_completion)
  let recurrence: string | null = null
  let recurrenceType: 'fixed' | 'after_completion' | null = null
  const recurrencePatterns = [
    { regex: /\bevery(!?)\s+weekdays?\b/i, rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
    { regex: /\bweekdays\b/i, rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR', noBang: true },
    { regex: /\bevery(!?)\s+day\b/i, rule: 'FREQ=DAILY' },
    { regex: /\bdaily\b/i, rule: 'FREQ=DAILY', noBang: true },
    { regex: /\bevery(!?)\s+week\b/i, rule: 'FREQ=WEEKLY' },
    { regex: /\bweekly\b/i, rule: 'FREQ=WEEKLY', noBang: true },
    { regex: /\bevery(!?)\s+month\b/i, rule: 'FREQ=MONTHLY' },
    { regex: /\bmonthly\b/i, rule: 'FREQ=MONTHLY', noBang: true },
    { regex: /\bevery(!?)\s+year\b/i, rule: 'FREQ=YEARLY' },
    { regex: /\byearly\b/i, rule: 'FREQ=YEARLY', noBang: true },
    { regex: /\bevery(!?)\s+(monday|mon)\b/i, rule: 'FREQ=WEEKLY;BYDAY=MO' },
    { regex: /\bevery(!?)\s+(tuesday|tue)\b/i, rule: 'FREQ=WEEKLY;BYDAY=TU' },
    { regex: /\bevery(!?)\s+(wednesday|wed)\b/i, rule: 'FREQ=WEEKLY;BYDAY=WE' },
    { regex: /\bevery(!?)\s+(thursday|thu)\b/i, rule: 'FREQ=WEEKLY;BYDAY=TH' },
    { regex: /\bevery(!?)\s+(friday|fri)\b/i, rule: 'FREQ=WEEKLY;BYDAY=FR' },
    { regex: /\bevery(!?)\s+(saturday|sat)\b/i, rule: 'FREQ=WEEKLY;BYDAY=SA' },
    { regex: /\bevery(!?)\s+(sunday|sun)\b/i, rule: 'FREQ=WEEKLY;BYDAY=SU' },
    { regex: /\bevery(!?)\s+(\d+)\s+days?\b/i, rule: 'FREQ=DAILY;INTERVAL=$2' },
    { regex: /\bevery(!?)\s+(\d+)\s+weeks?\b/i, rule: 'FREQ=WEEKLY;INTERVAL=$2' },
    { regex: /\bevery(!?)\s+(\d+)\s+months?\b/i, rule: 'FREQ=MONTHLY;INTERVAL=$2' },
  ]

  for (const pattern of recurrencePatterns) {
    const match = text.match(pattern.regex)
    if (match) {
      const isAfterCompletion = !pattern.noBang && match[1] === '!'
      recurrence = pattern.rule.replace('$2', match[2] || '')
      recurrenceType = isAfterCompletion ? 'after_completion' : 'fixed'
      text = text.replace(match[0], '').trim()
      break
    }
  }

  // Extract "on the Nth" day-of-month for monthly recurrence
  if (recurrence && recurrence.startsWith('FREQ=MONTHLY')) {
    const onTheNthRegex = /\bon\s+the\s+(\d{1,2})(?:st|nd|rd|th)?\b/i
    const onTheNthMatch = text.match(onTheNthRegex)
    if (onTheNthMatch) {
      const monthDay = parseInt(onTheNthMatch[1], 10)
      if (monthDay >= 1 && monthDay <= 31) {
        recurrence += `;BYMONTHDAY=${monthDay}`
        text = text.replace(onTheNthMatch[0], '').trim()
      }
    }
  }

  // Parse dates with chrono
  let dueDate: string | null = null
  let dueTime: string | null = null

  const parsed = chrono.parse(text, new Date(), { forwardDate: true })
  if (parsed.length > 0) {
    const result = parsed[0]
    const date = result.start.date()
    dueDate = getLocalDateString(date)

    if (result.start.isCertain('hour')) {
      dueTime =
        String(date.getHours()).padStart(2, '0') +
        ':' +
        String(date.getMinutes()).padStart(2, '0')
    }

    text = text.slice(0, result.index) + text.slice(result.index + result.text.length)
    text = text.replace(/\s+/g, ' ').trim()
  }

  // Compute due date for monthly BYMONTHDAY if no explicit date was provided
  if (recurrence && !dueDate) {
    const byMonthDayMatch = recurrence.match(/BYMONTHDAY=(\d{1,2})/)
    if (byMonthDayMatch) {
      const targetDay = parseInt(byMonthDayMatch[1], 10)
      const now = new Date()
      let year = now.getFullYear()
      let month = now.getMonth()
      const daysInCurrentMonth = new Date(year, month + 1, 0).getDate()
      const clampedDayCurrent = Math.min(targetDay, daysInCurrentMonth)

      if (clampedDayCurrent > now.getDate()) {
        dueDate = getLocalDateString(new Date(year, month, clampedDayCurrent))
      } else {
        month += 1
        if (month > 11) {
          month = 0
          year += 1
        }
        const daysInNextMonth = new Date(year, month + 1, 0).getDate()
        const clampedDayNext = Math.min(targetDay, daysInNextMonth)
        dueDate = getLocalDateString(new Date(year, month, clampedDayNext))
      }
    }
  }

  const title = text.replace(/\s+/g, ' ').trim()

  return {
    title: title || input.trim(),
    dueDate,
    dueTime,
    priority,
    projectName,
    labelNames,
    recurrence,
    recurrenceType,
  }
}
