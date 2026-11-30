'use client'

import { useMemo } from 'react'
import { useTodayTasks, useTasks } from '@/hooks/useTasks'
import { useUserSettings } from '@/hooks/useUserSettings'
import { TaskList } from '@/components/tasks/TaskList'
import { QuickAdd } from '@/components/tasks/QuickAdd'
import { DailyRitual } from '@/components/ritual/DailyRitual'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, startOfDay, subDays } from 'date-fns'
import { Sun, Repeat, Check, Flame, ArrowRight, Clock } from 'lucide-react'
import Link from 'next/link'
import { calculateHabitStreak, isHabitScheduledForDate } from '@/lib/habits'
import { formatTimeDisplay, getLocalDateString } from '@/lib/utils'
import { hapticSuccess } from '@/lib/native/haptics'
import type { Habit, HabitCompletion } from '@/types/database'

const supabase = createClient()

function useTodayHabits(enabled: boolean) {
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
    enabled,
  })
}

function useStreakCompletions(habitIds: string[]) {
  const todayStr = getLocalDateString(new Date())
  const yearAgo = format(subDays(new Date(), 365), 'yyyy-MM-dd')
  return useQuery({
    queryKey: ['habit_completions', habitIds, yearAgo, todayStr],
    queryFn: async () => {
      if (habitIds.length === 0) return [] as HabitCompletion[]
      const { data, error } = await supabase
        .from('habit_completions')
        .select('*')
        .in('habit_id', habitIds)
        .gte('date', yearAgo)
        .lte('date', todayStr)
      if (error) throw error
      return (data || []) as HabitCompletion[]
    },
    enabled: habitIds.length > 0,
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

function TodayHabitRow({
  habit,
  isCompleted,
  streak,
  timeFormat,
}: {
  habit: Habit
  isCompleted: boolean
  streak: number
  timeFormat: '12h' | '24h'
}) {
  const toggleCompletion = useToggleHabitCompletion()
  const todayStr = getLocalDateString(new Date())
  const habitColor = habit.color || '#10b981'

  return (
    <div className="flex items-center gap-3 px-4 py-3 bg-card border border-border rounded-xl hover:border-primary/40 transition-colors">
      <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: habitColor }} />

      <div className="flex-1 min-w-0">
        <span className={`text-sm ${isCompleted ? 'text-muted-foreground line-through' : 'text-foreground'}`}>
          {habit.name}
        </span>
        {habit.reminder_time && (
          <span className="ml-2 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <Clock className="h-3 w-3" />
            {formatTimeDisplay(habit.reminder_time, timeFormat)}
          </span>
        )}
      </div>

      {streak > 0 && (
        <span className="flex items-center gap-1 text-xs text-orange-500 shrink-0">
          <Flame className="h-3 w-3" />
          {streak}
        </span>
      )}

      <button
        onClick={() =>
          toggleCompletion.mutate({
            habitId: habit.id,
            date: todayStr,
            isCompleted,
          })
        }
        disabled={toggleCompletion.isPending}
        aria-label={isCompleted ? `Uncheck ${habit.name}` : `Complete ${habit.name}`}
        className={`w-7 h-7 rounded-full flex items-center justify-center border-2 transition-all shrink-0 ${
          isCompleted ? 'border-transparent' : 'border-border hover:border-emerald-500/70'
        } ${toggleCompletion.isPending ? 'opacity-50' : ''}`}
        style={isCompleted ? { backgroundColor: habitColor } : undefined}
      >
        {isCompleted && <Check className="h-3.5 w-3.5 text-white" strokeWidth={3} />}
      </button>
    </div>
  )
}

export default function TodayPage() {
  const { settings } = useUserSettings()
  const showHabits = !settings.hidden_views.includes('habits')

  const { data: tasks = [], isLoading: loadingTasks } = useTodayTasks()
  const { data: inboxTasks = [] } = useTasks({ inbox: true, isCompleted: false })
  const { data: allHabits = [], isLoading: loadingHabits } = useTodayHabits(showHabits)

  const today = new Date()
  const todayStr = getLocalDateString(today)

  const scheduledHabits = useMemo(
    () => allHabits.filter((h) => isHabitScheduledForDate(h, startOfDay(today))),
    [allHabits, todayStr]
  )

  const habitIds = useMemo(() => scheduledHabits.map((h) => h.id), [scheduledHabits])
  const { data: streakCompletions = [] } = useStreakCompletions(habitIds)

  const completedHabitIds = useMemo(() => {
    return new Set(
      streakCompletions.filter((c) => c.date === todayStr).map((c) => c.habit_id)
    )
  }, [streakCompletions, todayStr])

  const completedCount = completedHabitIds.size
  const totalHabits = scheduledHabits.length

  const dateStr = today.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      <div className="mb-5">
        <div className="flex items-center gap-3 mb-1">
          <Sun className="h-6 w-6 text-yellow-500" />
          <h1 className="text-2xl font-bold">Today</h1>
        </div>
        <p className="text-sm text-muted-foreground ml-9">{dateStr}</p>
      </div>

      {/* Morning Top 3 & Evening Shutdown Ritual */}
      <DailyRitual todayTasks={tasks} inboxTasks={inboxTasks} />

      <div className="mb-4">
        <QuickAdd defaultDueDate={todayStr} />
      </div>

      {loadingTasks ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-12 bg-accent/30 rounded animate-pulse" />
          ))}
        </div>
      ) : (
        <TaskList
          tasks={tasks}
          groupBy="date"
          emptyMessage="All clear for today. Add a task or enjoy your free time."
        />
      )}

      {showHabits && (
        <div className="mt-8">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Repeat className="h-4 w-4 text-emerald-500" />
              <h2 className="text-base font-semibold text-foreground">Today&apos;s Habits</h2>
              {totalHabits > 0 && (
                <span className="text-xs text-muted-foreground ml-1">
                  {completedCount}/{totalHabits}
                </span>
              )}
            </div>
            <Link
              href="/app/habits"
              className="flex items-center gap-1 text-xs text-muted-foreground hover:text-emerald-500 transition-colors"
            >
              All habits
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>

          {loadingHabits ? (
            <div className="space-y-2">
              {[1, 2].map((i) => (
                <div key={i} className="h-14 bg-card border border-border rounded-xl animate-pulse" />
              ))}
            </div>
          ) : scheduledHabits.length === 0 ? (
            <div className="bg-card border border-border rounded-xl p-6 text-center">
              <Repeat className="h-7 w-7 text-muted-foreground/50 mx-auto mb-2" />
              <p className="text-sm text-muted-foreground mb-1">
                {allHabits.length === 0 ? 'No habits yet' : 'No habits scheduled today'}
              </p>
              <Link
                href="/app/habits"
                className="text-xs text-emerald-500 hover:underline transition-colors"
              >
                {allHabits.length === 0 ? 'Create your first habit' : 'View weekly schedule'}
              </Link>
            </div>
          ) : (
            <div className="space-y-2">
              {scheduledHabits.map((habit) => (
                <TodayHabitRow
                  key={habit.id}
                  habit={habit}
                  isCompleted={completedHabitIds.has(habit.id)}
                  streak={calculateHabitStreak(habit, streakCompletions)}
                  timeFormat={settings.time_format}
                />
              ))}

              {totalHabits > 0 && (
                <div className="mt-3 px-1">
                  <div className="h-1.5 bg-accent rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                      style={{ width: `${(completedCount / totalHabits) * 100}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
