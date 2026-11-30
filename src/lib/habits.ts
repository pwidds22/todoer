import { differenceInCalendarDays, format, startOfDay, subDays } from 'date-fns'

export interface HabitScheduleFields {
  id: string
  frequency_type: string | null
  frequency_days?: number[] | null
  created_at?: string | null
}

export interface HabitCompletionEntry {
  habit_id: string
  date: string | null
}

/**
 * Determine whether a habit is scheduled for the given local calendar date.
 */
export function isHabitScheduledForDate(habit: HabitScheduleFields, date: Date): boolean {
  const dayOfWeek = date.getDay() // 0=Sun..6=Sat
  const anchor = habit.created_at ? startOfDay(new Date(habit.created_at)) : startOfDay(date)
  const target = startOfDay(date)

  switch (habit.frequency_type) {
    case 'daily':
    case null:
    case undefined:
      return true
    case 'weekdays':
      return dayOfWeek >= 1 && dayOfWeek <= 5
    case 'custom': {
      const days = habit.frequency_days
      if (!days || days.length === 0) return true
      return days.includes(dayOfWeek)
    }
    case 'every_other_day': {
      const diff = Math.abs(differenceInCalendarDays(target, anchor))
      return diff % 2 === 0
    }
    case 'weekly':
      return target.getDay() === anchor.getDay()
    case 'biweekly': {
      const diff = Math.abs(differenceInCalendarDays(target, anchor))
      return target.getDay() === anchor.getDay() && Math.floor(diff / 7) % 2 === 0
    }
    case 'monthly':
      return target.getDate() === anchor.getDate()
    default:
      return true
  }
}

/**
 * Frequency-aware streak calculation.
 * Non-scheduled days are skipped rather than resetting the streak to zero.
 */
export function calculateHabitStreak(
  habit: HabitScheduleFields,
  completions: HabitCompletionEntry[]
): number {
  const dateSet = new Set(
    completions
      .filter((c) => c.habit_id === habit.id && c.date)
      .map((c) => c.date!)
  )

  let streak = 0
  const today = startOfDay(new Date())

  for (let i = 0; i <= 365; i++) {
    const day = subDays(today, i)
    const dateStr = format(day, 'yyyy-MM-dd')
    const completed = dateSet.has(dateStr)

    if (completed) {
      streak++
      continue
    }

    // Today isn't over yet; don't break streak if today hasn't been checked off
    if (i === 0) continue

    // Skip unscheduled days so weekday/custom habits keep their streak alive
    if (!isHabitScheduledForDate(habit, day)) continue

    break
  }

  return streak
}
