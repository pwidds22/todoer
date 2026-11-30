'use client'

import { useState, useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Repeat,
  Plus,
  Check,
  Flame,
  X,
  Trash2,
  Archive,
  MoreHorizontal,
  ChevronLeft,
  ChevronRight,
  Clock,
  Pencil,
  Bell,
  BellOff,
} from 'lucide-react'
import {
  format,
  subDays,
  eachDayOfInterval,
  isToday,
  startOfDay,
  addDays,
  startOfWeek,
} from 'date-fns'
import { motion, AnimatePresence } from 'framer-motion'
import { calculateHabitStreak, isHabitScheduledForDate } from '@/lib/habits'
import { useUserSettings } from '@/hooks/useUserSettings'
import { formatTimeDisplay, getLocalDateString } from '@/lib/utils'
import { hapticSuccess } from '@/lib/native/haptics'
import type { Habit, HabitCompletion } from '@/types/database'

const supabase = createClient()

const HABIT_COLORS = [
  '#10b981',
  '#06b6d4',
  '#3b82f6',
  '#8b5cf6',
  '#ec4899',
  '#f59e0b',
  '#ef4444',
  '#6366f1',
]

type FrequencyType =
  | 'daily'
  | 'every_other_day'
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'weekdays'
  | 'custom'

const FREQUENCY_OPTIONS: { value: FrequencyType; label: string; description: string }[] = [
  { value: 'daily', label: 'Daily', description: 'Every day' },
  { value: 'every_other_day', label: 'Every Other Day', description: 'Every 2 days' },
  { value: 'weekly', label: 'Weekly', description: 'Once a week' },
  { value: 'biweekly', label: 'Biweekly', description: 'Every 2 weeks' },
  { value: 'monthly', label: 'Monthly', description: 'Once a month' },
  { value: 'weekdays', label: 'Weekdays', description: 'Mon through Fri' },
  { value: 'custom', label: 'Custom', description: 'Pick specific days' },
]

const DAY_LABELS = [
  { index: 0, short: 'S', name: 'Sun' },
  { index: 1, short: 'M', name: 'Mon' },
  { index: 2, short: 'T', name: 'Tue' },
  { index: 3, short: 'W', name: 'Wed' },
  { index: 4, short: 'T', name: 'Thu' },
  { index: 5, short: 'F', name: 'Fri' },
  { index: 6, short: 'S', name: 'Sat' },
]

const NAG_INTERVALS = [
  { value: 30, label: 'Every 30 seconds' },
  { value: 60, label: 'Every 1 minute' },
  { value: 120, label: 'Every 2 minutes' },
  { value: 300, label: 'Every 5 minutes' },
  { value: 600, label: 'Every 10 minutes' },
]

function getFrequencyDescription(
  frequencyType: string | null,
  frequencyDays: number[] | null
): string {
  switch (frequencyType) {
    case 'daily':
      return 'Daily'
    case 'every_other_day':
      return 'Every other day'
    case 'weekly':
      return 'Weekly'
    case 'biweekly':
      return 'Biweekly'
    case 'monthly':
      return 'Monthly'
    case 'weekdays':
      return 'Mon–Fri'
    case 'custom': {
      if (!frequencyDays || frequencyDays.length === 0) return 'Custom'
      const sorted = [...frequencyDays].sort((a, b) => a - b)
      return sorted.map((d) => DAY_LABELS[d]?.name || '').join(', ')
    }
    default:
      return frequencyType || ''
  }
}

function useHabits() {
  return useQuery({
    queryKey: ['habits'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('habits')
        .select('*')
        .eq('is_archived', false)
        .order('position', { ascending: true })
      if (error) throw error
      return (data || []) as Habit[]
    },
  })
}

function useHabitCompletions(habitIds: string[], startDate: string, endDate: string) {
  return useQuery({
    queryKey: ['habit_completions', habitIds, startDate, endDate],
    queryFn: async () => {
      if (habitIds.length === 0) return [] as HabitCompletion[]
      const { data, error } = await supabase
        .from('habit_completions')
        .select('*')
        .in('habit_id', habitIds)
        .gte('date', startDate)
        .lte('date', endDate)
      if (error) throw error
      return (data || []) as HabitCompletion[]
    },
    enabled: habitIds.length > 0,
  })
}

function useCreateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (habit: {
      name: string
      color: string
      frequency_type: string
      frequency_days?: number[] | null
      target_count: number
      reminder_time?: string | null
      nag_enabled?: boolean
      nag_interval?: number | null
    }) => {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      const { data, error } = await supabase
        .from('habits')
        .insert({ ...habit, user_id: user.id })
        .select()
        .single()
      if (error) throw error
      return data
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['habits'] }),
  })
}

function useToggleHabitCompletion() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      habitId,
      date,
      isCompleted,
    }: {
      habitId: string
      date: string
      isCompleted: boolean
    }) => {
      if (isCompleted) {
        const { error } = await supabase
          .from('habit_completions')
          .delete()
          .eq('habit_id', habitId)
          .eq('date', date)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('habit_completions')
          .insert({ habit_id: habitId, date, count: 1 })
        if (error) throw error
        hapticSuccess()
      }
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['habit_completions'] }),
  })
}

function useDeleteHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (habitId: string) => {
      await supabase.from('habit_completions').delete().eq('habit_id', habitId)
      const { error } = await supabase.from('habits').delete().eq('id', habitId)
      if (error) throw error
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['habits'] })
      qc.invalidateQueries({ queryKey: ['habit_completions'] })
    },
  })
}

function useArchiveHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async (habitId: string) => {
      const { error } = await supabase
        .from('habits')
        .update({ is_archived: true })
        .eq('id', habitId)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['habits'] }),
  })
}

function useUpdateHabit() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: async ({
      id,
      ...updates
    }: {
      id: string
      name?: string
      color?: string
      frequency_type?: string
      frequency_days?: number[] | null
      reminder_time?: string | null
      nag_enabled?: boolean
      nag_interval?: number | null
    }) => {
      const { error } = await supabase.from('habits').update(updates).eq('id', id)
      if (error) throw error
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['habits'] }),
  })
}

function HabitFormDialog({
  habit,
  defaultNagInterval,
  onClose,
}: {
  habit?: Habit
  defaultNagInterval: number
  onClose: () => void
}) {
  const isEditing = !!habit
  const [name, setName] = useState(habit?.name || '')
  const [color, setColor] = useState(habit?.color || HABIT_COLORS[0])
  const [frequency, setFrequency] = useState<FrequencyType>(
    (habit?.frequency_type as FrequencyType) || 'daily'
  )
  const [customDays, setCustomDays] = useState<number[]>(habit?.frequency_days || [])
  const [scheduledTime, setScheduledTime] = useState(habit?.reminder_time?.slice(0, 5) || '')
  const [nagEnabled, setNagEnabled] = useState(habit?.nag_enabled || false)
  const [nagInterval, setNagInterval] = useState(habit?.nag_interval || defaultNagInterval || 60)

  const createHabit = useCreateHabit()
  const updateHabit = useUpdateHabit()
  const isPending = createHabit.isPending || updateHabit.isPending

  const toggleDay = (dayIndex: number) => {
    setCustomDays((prev) =>
      prev.includes(dayIndex) ? prev.filter((d) => d !== dayIndex) : [...prev, dayIndex]
    )
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    if (frequency === 'custom' && customDays.length === 0) return

    const payload = {
      name: name.trim(),
      color,
      frequency_type: frequency,
      frequency_days:
        frequency === 'custom'
          ? customDays
          : frequency === 'weekdays'
            ? [1, 2, 3, 4, 5]
            : null,
      reminder_time: scheduledTime || null,
      nag_enabled: nagEnabled,
      nag_interval: nagEnabled ? nagInterval : 60,
    }

    if (isEditing && habit) {
      updateHabit.mutate({ id: habit.id, ...payload }, { onSuccess: onClose })
    } else {
      createHabit.mutate({ ...payload, target_count: 1 }, { onSuccess: onClose })
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ scale: 0.95, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.95, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        className="bg-card border border-border rounded-xl p-6 w-full max-w-md max-h-[90vh] overflow-y-auto shadow-2xl"
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="text-lg font-semibold text-foreground">
            {isEditing ? 'Edit Habit' : 'New Habit'}
          </h2>
          <button onClick={onClose} className="text-muted-foreground hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-sm text-muted-foreground mb-1.5">Name</label>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Meditate, Exercise, Read..."
              className="w-full bg-accent border border-border rounded-lg px-3 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
            />
          </div>

          <div>
            <label className="block text-sm text-muted-foreground mb-1.5">Color</label>
            <div className="flex gap-2">
              {HABIT_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`w-8 h-8 rounded-full transition-all ${
                    color === c ? 'ring-2 ring-offset-2 ring-offset-card scale-110' : 'hover:scale-105'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>

          <div>
            <label className="block text-sm text-muted-foreground mb-1.5">Frequency</label>
            <div className="grid grid-cols-3 gap-2">
              {FREQUENCY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => {
                    setFrequency(opt.value)
                    if (opt.value !== 'custom') setCustomDays([])
                  }}
                  className={`py-2 px-2 rounded-lg text-sm font-medium transition-all text-center ${
                    frequency === opt.value
                      ? 'bg-emerald-600 text-white'
                      : 'bg-accent text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-2">
              {FREQUENCY_OPTIONS.find((o) => o.value === frequency)?.description}
            </p>
          </div>

          <AnimatePresence>
            {frequency === 'custom' && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                className="overflow-hidden"
              >
                <label className="block text-sm text-muted-foreground mb-2">Select days</label>
                <div className="flex gap-2 justify-between">
                  {DAY_LABELS.map((day) => (
                    <button
                      key={day.index}
                      type="button"
                      onClick={() => toggleDay(day.index)}
                      title={day.name}
                      className={`w-9 h-9 rounded-full text-xs font-semibold transition-all flex items-center justify-center ${
                        customDays.includes(day.index)
                          ? 'bg-emerald-600 text-white'
                          : 'bg-accent text-muted-foreground border border-border'
                      }`}
                    >
                      {day.short}
                    </button>
                  ))}
                </div>
                {customDays.length === 0 && (
                  <p className="text-xs text-amber-500 mt-2">Pick at least one day</p>
                )}
              </motion.div>
            )}
          </AnimatePresence>

          <div>
            <label className="block text-sm text-muted-foreground mb-1.5">
              Scheduled Time (optional)
            </label>
            <div className="relative">
              <Clock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <input
                type="time"
                value={scheduledTime}
                onChange={(e) => setScheduledTime(e.target.value)}
                className="w-full bg-accent border border-border rounded-lg pl-9 pr-3 py-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-emerald-500/50"
              />
            </div>
            {scheduledTime && (
              <button
                type="button"
                onClick={() => setScheduledTime('')}
                className="text-xs text-muted-foreground hover:text-foreground mt-1"
              >
                Clear time
              </button>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {nagEnabled ? (
                  <Bell className="h-4 w-4 text-orange-500" />
                ) : (
                  <BellOff className="h-4 w-4 text-muted-foreground" />
                )}
                <label className="text-sm text-foreground">Smart Nag Reminders</label>
              </div>
              <button
                type="button"
                onClick={() => setNagEnabled(!nagEnabled)}
                className={`relative w-10 h-5 rounded-full transition-colors ${
                  nagEnabled ? 'bg-orange-500' : 'bg-border'
                }`}
              >
                <span
                  className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full transition-transform ${
                    nagEnabled ? 'translate-x-5' : ''
                  }`}
                />
              </button>
            </div>

            <AnimatePresence>
              {nagEnabled && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="overflow-hidden pl-6"
                >
                  <label className="block text-xs text-muted-foreground mb-1.5">
                    Repeat interval
                  </label>
                  <select
                    value={nagInterval}
                    onChange={(e) => setNagInterval(Number(e.target.value))}
                    className="w-full bg-accent border border-border rounded-lg px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-orange-500/50"
                  >
                    {NAG_INTERVALS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted-foreground mt-1.5">
                    Pings persistently on scheduled days after the set time until completed or snoozed.
                  </p>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 rounded-lg bg-accent text-foreground text-sm hover:bg-accent/80 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim() || isPending || (frequency === 'custom' && customDays.length === 0)}
              className="flex-1 py-2.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-500 transition-colors disabled:opacity-50"
            >
              {isPending ? 'Saving...' : isEditing ? 'Save Changes' : 'Create Habit'}
            </button>
          </div>
        </form>
      </motion.div>
    </motion.div>
  )
}

function HabitRow({
  habit,
  days,
  completionsByDate,
  streak,
  timeFormat,
  onEdit,
}: {
  habit: Habit
  days: Date[]
  completionsByDate: Map<string, boolean>
  streak: number
  timeFormat: '12h' | '24h'
  onEdit: () => void
}) {
  const toggleCompletion = useToggleHabitCompletion()
  const deleteHabit = useDeleteHabit()
  const archiveHabit = useArchiveHabit()
  const [showMenu, setShowMenu] = useState(false)

  const habitColor = habit.color || '#10b981'
  const scheduledDays = days.filter((d) => isHabitScheduledForDate(habit, d))
  const completedCount = Array.from(completionsByDate.values()).filter(Boolean).length

  return (
    <div className="group bg-card border border-border rounded-xl p-4 hover:border-primary/40 transition-colors">
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: habitColor }} />
          <button
            onClick={onEdit}
            className="text-sm font-medium text-foreground truncate text-left hover:text-emerald-500 transition-colors"
          >
            {habit.name}
          </button>
          <span className="text-[11px] text-muted-foreground shrink-0 bg-accent px-2 py-0.5 rounded-full">
            {getFrequencyDescription(habit.frequency_type, habit.frequency_days)}
          </span>
          {habit.reminder_time && (
            <span className="flex items-center gap-1 text-[11px] text-muted-foreground shrink-0">
              <Clock className="h-3 w-3" />
              {formatTimeDisplay(habit.reminder_time, timeFormat)}
            </span>
          )}
          {habit.nag_enabled && (
            <span
              className="flex items-center gap-0.5 text-[11px] text-orange-500 shrink-0"
              title="Nag reminders on"
            >
              <Bell className="h-3 w-3" />
            </span>
          )}
          {streak > 0 && (
            <span className="flex items-center gap-1 text-xs text-orange-500 shrink-0">
              <Flame className="h-3 w-3" />
              {streak}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs text-muted-foreground">
            {completedCount}/{Math.max(1, scheduledDays.length)}
          </span>
          <div className="relative">
            <button
              onClick={() => setShowMenu(!showMenu)}
              className="p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Habit actions"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 top-8 z-50 bg-popover border border-border rounded-lg py-1 shadow-xl min-w-[140px]">
                  <button
                    onClick={() => {
                      onEdit()
                      setShowMenu(false)
                    }}
                    className="flex items-center gap-2 w-full px-3 py-2 text-sm text-foreground hover:bg-accent"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                  <button
                    onClick={() => {
                      archiveHabit.mutate(habit.id)
                      setShowMenu(false)
                    }}
                    className="flex items-center gap-2 w-full px-3 py-2 text-sm text-foreground hover:bg-accent"
                  >
                    <Archive className="h-3.5 w-3.5" />
                    Archive
                  </button>
                  <button
                    onClick={() => {
                      deleteHabit.mutate(habit.id)
                      setShowMenu(false)
                    }}
                    className="flex items-center gap-2 w-full px-3 py-2 text-sm text-red-500 hover:bg-red-500/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex gap-1.5 justify-between">
        {days.map((day) => {
          const dateStr = format(day, 'yyyy-MM-dd')
          const completed = completionsByDate.get(dateStr) || false
          const today = isToday(day)
          const scheduled = isHabitScheduledForDate(habit, day)

          return (
            <button
              key={dateStr}
              onClick={() =>
                toggleCompletion.mutate({
                  habitId: habit.id,
                  date: dateStr,
                  isCompleted: completed,
                })
              }
              className={`flex flex-col items-center gap-1 ${!scheduled && !completed ? 'opacity-45' : ''}`}
            >
              <span
                className={`text-[10px] ${
                  today ? 'text-emerald-500 font-medium' : 'text-muted-foreground'
                }`}
              >
                {today ? 'Today' : format(day, 'EEE').charAt(0)}
              </span>
              <motion.div
                whileTap={{ scale: 0.85 }}
                className={`w-8 h-8 rounded-full flex items-center justify-center transition-all border ${
                  completed
                    ? 'border-transparent'
                    : today
                      ? 'border-foreground/40 hover:border-emerald-500/70'
                      : 'border-border hover:border-foreground/30'
                }`}
                style={completed ? { backgroundColor: habitColor } : undefined}
              >
                {completed && <Check className="h-4 w-4 text-white" strokeWidth={3} />}
              </motion.div>
              <span className={`text-[10px] ${today ? 'text-foreground' : 'text-muted-foreground'}`}>
                {format(day, 'd')}
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function HabitsHeatmap({ completions }: { completions: HabitCompletion[] }) {
  const days = useMemo(() => {
    const end = new Date()
    const start = subDays(end, 83)
    return eachDayOfInterval({ start, end })
  }, [])

  const countByDay = useMemo(() => {
    const map = new Map<string, number>()
    completions.forEach((c) => {
      if (c.date) {
        map.set(c.date, (map.get(c.date) || 0) + 1)
      }
    })
    return map
  }, [completions])

  const maxCount = Math.max(1, ...Array.from(countByDay.values()))

  function getColor(count: number) {
    if (count === 0) return 'bg-accent'
    const ratio = count / maxCount
    if (ratio <= 0.25) return 'bg-emerald-500/25'
    if (ratio <= 0.5) return 'bg-emerald-500/50'
    if (ratio <= 0.75) return 'bg-emerald-500/75'
    return 'bg-emerald-500'
  }

  const weeks: Date[][] = []
  let currentWeek: Date[] = []
  days.forEach((day) => {
    if (day.getDay() === 0 && currentWeek.length > 0) {
      weeks.push(currentWeek)
      currentWeek = []
    }
    currentWeek.push(day)
  })
  if (currentWeek.length > 0) weeks.push(currentWeek)

  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <h3 className="text-sm font-medium text-foreground mb-4 flex items-center gap-2">
        <Flame className="h-4 w-4 text-orange-500" />
        Activity Heatmap (12 weeks)
      </h3>
      <div className="flex gap-[3px] justify-center overflow-x-auto">
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-[3px]">
            {week.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd')
              const count = countByDay.get(dateStr) || 0
              return (
                <div
                  key={dateStr}
                  className={`w-[14px] h-[14px] rounded-sm ${getColor(count)} ${
                    isToday(day) ? 'ring-1 ring-emerald-500' : ''
                  }`}
                  title={`${format(day, 'MMM d')}: ${count} habit${count !== 1 ? 's' : ''} completed`}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-2 mt-3 text-xs text-muted-foreground">
        <span>Less</span>
        <div className="w-3 h-3 rounded-sm bg-accent" />
        <div className="w-3 h-3 rounded-sm bg-emerald-500/25" />
        <div className="w-3 h-3 rounded-sm bg-emerald-500/50" />
        <div className="w-3 h-3 rounded-sm bg-emerald-500/75" />
        <div className="w-3 h-3 rounded-sm bg-emerald-500" />
        <span>More</span>
      </div>
    </div>
  )
}

export default function HabitsPage() {
  const [showCreate, setShowCreate] = useState(false)
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null)
  const [weekOffset, setWeekOffset] = useState(0)
  const { settings } = useUserSettings()

  const weekStartsOn = settings.start_of_week === 1 ? 1 : 0

  const weekDays = useMemo(() => {
    const today = startOfDay(new Date())
    const startOfThisWeek = startOfWeek(today, { weekStartsOn })
    const offsetStart = addDays(startOfThisWeek, weekOffset * 7)
    return eachDayOfInterval({
      start: offsetStart,
      end: addDays(offsetStart, 6),
    })
  }, [weekOffset, weekStartsOn])

  const dateRange = useMemo(() => {
    const heatmapStart = format(subDays(new Date(), 83), 'yyyy-MM-dd')
    const weekEnd = format(weekDays[weekDays.length - 1], 'yyyy-MM-dd')
    const weekStart = format(weekDays[0], 'yyyy-MM-dd')
    const todayStr = getLocalDateString(new Date())
    const start = heatmapStart < weekStart ? heatmapStart : weekStart
    const end = weekEnd > todayStr ? weekEnd : todayStr
    return { start, end }
  }, [weekDays])

  const { data: habits = [], isLoading: loadingHabits } = useHabits()
  const habitIds = useMemo(() => habits.map((h) => h.id), [habits])
  const { data: completions = [] } = useHabitCompletions(
    habitIds,
    dateRange.start,
    dateRange.end
  )

  const habitCompletionMaps = useMemo(() => {
    const maps = new Map<string, Map<string, boolean>>()
    habits.forEach((h) => {
      const dayMap = new Map<string, boolean>()
      weekDays.forEach((d) => dayMap.set(format(d, 'yyyy-MM-dd'), false))
      maps.set(h.id, dayMap)
    })
    completions.forEach((c) => {
      if (c.date) {
        const dayMap = maps.get(c.habit_id)
        if (dayMap && dayMap.has(c.date)) {
          dayMap.set(c.date, true)
        }
      }
    })
    return maps
  }, [habits, completions, weekDays])

  const today = new Date()
  const todayStr = getLocalDateString(today)
  const habitsDueToday = useMemo(
    () => habits.filter((h) => isHabitScheduledForDate(h, today)),
    [habits, todayStr]
  )
  const todayCompleted = useMemo(() => {
    const dueIds = new Set(habitsDueToday.map((h) => h.id))
    return completions.filter((c) => c.date === todayStr && dueIds.has(c.habit_id)).length
  }, [completions, todayStr, habitsDueToday])

  const isCurrentWeek = weekOffset === 0

  if (loadingHabits) {
    return (
      <div className="max-w-3xl mx-auto p-4 sm:p-6">
        <div className="flex items-center gap-3 mb-6">
          <Repeat className="h-6 w-6 text-emerald-500" />
          <h1 className="text-2xl font-bold">Habits</h1>
        </div>
        <div className="space-y-3">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-4 animate-pulse h-28" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6 space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-3">
            <Repeat className="h-6 w-6 text-emerald-500" />
            <h1 className="text-2xl font-bold">Habits</h1>
          </div>
          <p className="text-sm text-muted-foreground ml-9">
            {habits.length === 0
              ? 'Build lasting habits one day at a time'
              : `${todayCompleted}/${habitsDueToday.length} scheduled today completed`}
          </p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Habit
        </button>
      </div>

      <div className="flex items-center justify-between">
        <button
          onClick={() => setWeekOffset((w) => w - 1)}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
          aria-label="Previous week"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>
        <div className="text-sm text-foreground font-medium">
          {format(weekDays[0], 'MMM d')} – {format(weekDays[6], 'MMM d, yyyy')}
          {isCurrentWeek && <span className="ml-2 text-emerald-500 text-xs">(This week)</span>}
        </div>
        <button
          onClick={() => setWeekOffset((w) => w + 1)}
          disabled={isCurrentWeek}
          className="p-1.5 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
          aria-label="Next week"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {habits.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-12 text-center">
          <Repeat className="h-12 w-12 text-muted-foreground/50 mx-auto mb-3" />
          <p className="text-foreground mb-1">No habits yet</p>
          <p className="text-sm text-muted-foreground mb-4">
            Start building consistency by creating your first habit
          </p>
          <button
            onClick={() => setShowCreate(true)}
            className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-medium transition-colors"
          >
            Create First Habit
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          {habits.map((habit) => (
            <HabitRow
              key={habit.id}
              habit={habit}
              days={weekDays}
              completionsByDate={habitCompletionMaps.get(habit.id) || new Map()}
              streak={calculateHabitStreak(habit, completions)}
              timeFormat={settings.time_format}
              onEdit={() => setEditingHabit(habit)}
            />
          ))}
        </div>
      )}

      {habits.length > 0 && <HabitsHeatmap completions={completions} />}

      <AnimatePresence>
        {showCreate && (
          <HabitFormDialog
            defaultNagInterval={settings.default_nag_interval}
            onClose={() => setShowCreate(false)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editingHabit && (
          <HabitFormDialog
            habit={editingHabit}
            defaultNagInterval={settings.default_nag_interval}
            onClose={() => setEditingHabit(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}
