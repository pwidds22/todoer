'use client'

import { useMemo } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useQuery } from '@tanstack/react-query'
import {
  BarChart3,
  CheckCircle2,
  Clock,
  Flame,
  Trophy,
  TrendingUp,
  Calendar,
  Target,
  Timer,
} from 'lucide-react'
import { format, subDays, startOfDay, eachDayOfInterval, isToday } from 'date-fns'
import { getLocalDateString, isoTimestampToLocalDate } from '@/lib/utils'

const supabase = createClient()

interface CompletedTaskStat {
  id: string
  title: string
  completed_at: string | null
  priority: number | null
  created_at: string | null
  due_date: string | null
}

function useCompletedTasks(days: number) {
  const since = subDays(new Date(), days).toISOString()
  return useQuery({
    queryKey: ['stats', 'completed', days],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('id, title, completed_at, priority, created_at, due_date')
        .eq('is_completed', true)
        .eq('is_deleted', false)
        .gte('completed_at', since)
        .order('completed_at', { ascending: false })

      if (error) throw error
      return (data || []) as CompletedTaskStat[]
    },
  })
}

function usePomodoroStats(days: number) {
  const since = subDays(new Date(), days).toISOString()
  return useQuery({
    queryKey: ['stats', 'pomodoro', days],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pomodoro_sessions')
        .select('id, started_at, actual, duration, type, completed')
        .eq('type', 'focus')
        .eq('completed', true)
        .gte('started_at', since)
        .order('started_at', { ascending: false })

      if (error) return []
      return data || []
    },
  })
}

function useAllTaskCounts() {
  const today = getLocalDateString(new Date())
  return useQuery({
    queryKey: ['stats', 'counts', today],
    queryFn: async () => {
      const [{ count: total }, { count: completed }, { count: active }, { count: overdue }] =
        await Promise.all([
          supabase
            .from('tasks')
            .select('*', { count: 'exact', head: true })
            .eq('is_deleted', false),
          supabase
            .from('tasks')
            .select('*', { count: 'exact', head: true })
            .eq('is_deleted', false)
            .eq('is_completed', true),
          supabase
            .from('tasks')
            .select('*', { count: 'exact', head: true })
            .eq('is_deleted', false)
            .eq('is_completed', false),
          supabase
            .from('tasks')
            .select('*', { count: 'exact', head: true })
            .eq('is_deleted', false)
            .eq('is_completed', false)
            .lt('due_date', today),
        ])

      return {
        total: total || 0,
        completed: completed || 0,
        active: active || 0,
        overdue: overdue || 0,
      }
    },
  })
}

function StatCard({
  icon,
  label,
  value,
  color,
  subtitle,
}: {
  icon: React.ReactNode
  label: string
  value: string | number
  color: string
  subtitle?: string
}) {
  return (
    <div className="bg-card border border-border rounded-xl p-4 sm:p-5">
      <div className="flex items-center gap-3 mb-3">
        <div className={`p-2 rounded-lg ${color}`}>{icon}</div>
        <span className="text-sm text-muted-foreground">{label}</span>
      </div>
      <p className="text-2xl sm:text-3xl font-bold text-foreground">{value}</p>
      {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
    </div>
  )
}

function CompletionHeatmap({ tasks }: { tasks: CompletedTaskStat[] }) {
  const days = useMemo(() => {
    const end = new Date()
    const start = subDays(end, 27)
    return eachDayOfInterval({ start, end })
  }, [])

  const countByDay = useMemo(() => {
    const map = new Map<string, number>()
    tasks.forEach((t) => {
      if (t.completed_at) {
        const day = isoTimestampToLocalDate(t.completed_at)
        map.set(day, (map.get(day) || 0) + 1)
      }
    })
    return map
  }, [tasks])

  const maxCount = Math.max(1, ...Array.from(countByDay.values()))

  function getColor(count: number) {
    if (count === 0) return 'bg-accent'
    const ratio = count / maxCount
    if (ratio <= 0.25) return 'bg-violet-500/25'
    if (ratio <= 0.5) return 'bg-violet-500/50'
    if (ratio <= 0.75) return 'bg-violet-500/75'
    return 'bg-violet-500'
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
        Completion Activity (4 weeks)
      </h3>
      <div className="flex gap-1.5 justify-center">
        {weeks.map((week, wi) => (
          <div key={wi} className="flex flex-col gap-1.5">
            {week.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd')
              const count = countByDay.get(dateStr) || 0
              return (
                <div
                  key={dateStr}
                  className={`w-5 h-5 rounded-sm ${getColor(count)} ${
                    isToday(day) ? 'ring-1 ring-primary' : ''
                  }`}
                  title={`${format(day, 'MMM d')}: ${count} tasks`}
                />
              )
            })}
          </div>
        ))}
      </div>
      <div className="flex items-center justify-center gap-2 mt-3 text-xs text-muted-foreground">
        <span>Less</span>
        <div className="w-3 h-3 rounded-sm bg-accent" />
        <div className="w-3 h-3 rounded-sm bg-violet-500/25" />
        <div className="w-3 h-3 rounded-sm bg-violet-500/50" />
        <div className="w-3 h-3 rounded-sm bg-violet-500/75" />
        <div className="w-3 h-3 rounded-sm bg-violet-500" />
        <span>More</span>
      </div>
    </div>
  )
}

function DailyBarChart({ tasks }: { tasks: CompletedTaskStat[] }) {
  const days = useMemo(() => {
    const end = new Date()
    const start = subDays(end, 6)
    return eachDayOfInterval({ start, end })
  }, [])

  const countByDay = useMemo(() => {
    const map = new Map<string, number>()
    tasks.forEach((t) => {
      if (t.completed_at) {
        const day = isoTimestampToLocalDate(t.completed_at)
        map.set(day, (map.get(day) || 0) + 1)
      }
    })
    return map
  }, [tasks])

  const maxCount = Math.max(
    1,
    ...days.map((d) => countByDay.get(format(d, 'yyyy-MM-dd')) || 0)
  )

  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <h3 className="text-sm font-medium text-foreground mb-4 flex items-center gap-2">
        <TrendingUp className="h-4 w-4 text-blue-500" />
        Daily Completions (7 days)
      </h3>
      <div className="flex items-end gap-2 h-36">
        {days.map((day) => {
          const dateStr = format(day, 'yyyy-MM-dd')
          const count = countByDay.get(dateStr) || 0
          const heightPct = maxCount > 0 ? (count / maxCount) * 100 : 0
          return (
            <div key={dateStr} className="flex-1 h-full flex flex-col items-center justify-end gap-1">
              <span className="text-xs text-muted-foreground">{count}</span>
              <div className="w-full flex-1 flex items-end">
                <div
                  className={`w-full rounded-t-md transition-all ${
                    isToday(day) ? 'bg-primary' : 'bg-primary/50'
                  }`}
                  style={{ height: `${Math.max(heightPct, 6)}%` }}
                />
              </div>
              <span className="text-[10px] text-muted-foreground">
                {isToday(day) ? 'Today' : format(day, 'EEE')}
              </span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function StreakCounter({ tasks }: { tasks: CompletedTaskStat[] }) {
  const streak = useMemo(() => {
    const completedDays = new Set<string>()
    for (const t of tasks) {
      if (t.completed_at) {
        completedDays.add(isoTimestampToLocalDate(t.completed_at))
      }
    }

    let count = 0
    const today = startOfDay(new Date())

    for (let i = 0; i <= 365; i++) {
      const dateStr = format(subDays(today, i), 'yyyy-MM-dd')
      const completed = completedDays.has(dateStr)
      if (i === 0 && !completed) continue
      if (completed) {
        count++
      } else {
        break
      }
    }
    return count
  }, [tasks])

  return (
    <StatCard
      icon={<Flame className="h-5 w-5 text-orange-500" />}
      label="Current Streak"
      value={`${streak} day${streak !== 1 ? 's' : ''}`}
      color="bg-orange-500/10"
      subtitle={
        streak >= 7 ? 'On a roll' : streak > 0 ? 'Keep momentum going' : 'Complete a task to start'
      }
    />
  )
}

function PriorityBreakdown({ tasks }: { tasks: CompletedTaskStat[] }) {
  const breakdown = useMemo(() => {
    const counts = { p1: 0, p2: 0, p3: 0, p4: 0, none: 0 }
    tasks.forEach((t) => {
      switch (t.priority) {
        case 4:
          counts.p1++
          break
        case 3:
          counts.p2++
          break
        case 2:
          counts.p3++
          break
        case 1:
          counts.p4++
          break
        default:
          counts.none++
          break
      }
    })
    return counts
  }, [tasks])

  const total = tasks.length || 1
  const items = [
    { label: 'P1 Urgent', count: breakdown.p1, color: 'bg-red-500' },
    { label: 'P2 High', count: breakdown.p2, color: 'bg-orange-500' },
    { label: 'P3 Med', count: breakdown.p3, color: 'bg-blue-500' },
    { label: 'P4 Low', count: breakdown.p4, color: 'bg-muted-foreground/70' },
    { label: 'None', count: breakdown.none, color: 'bg-muted-foreground/40' },
  ]

  return (
    <div className="bg-card border border-border rounded-xl p-5">
      <h3 className="text-sm font-medium text-foreground mb-4 flex items-center gap-2">
        <Target className="h-4 w-4 text-primary" />
        Completed by Priority (30d)
      </h3>
      <div className="space-y-3">
        {items.map((item) => (
          <div key={item.label} className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground w-16">{item.label}</span>
            <div className="flex-1 bg-accent rounded-full h-2.5 overflow-hidden">
              <div
                className={`h-full rounded-full ${item.color} transition-all`}
                style={{ width: `${(item.count / total) * 100}%` }}
              />
            </div>
            <span className="text-xs text-muted-foreground w-6 text-right">{item.count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default function StatsPage() {
  const { data: yearTasks = [], isLoading: loadingYear } = useCompletedTasks(365)
  const { data: counts, isLoading: loadingCounts } = useAllTaskCounts()
  const { data: focusSessions = [] } = usePomodoroStats(7)

  const recent30DaysTasks = useMemo(() => {
    const cutoff = subDays(new Date(), 30).getTime()
    return yearTasks.filter(
      (t) => t.completed_at && new Date(t.completed_at).getTime() >= cutoff
    )
  }, [yearTasks])

  const todayStr = getLocalDateString(new Date())

  const todayCompleted = useMemo(
    () =>
      yearTasks.filter(
        (t) => t.completed_at && isoTimestampToLocalDate(t.completed_at) === todayStr
      ).length,
    [yearTasks, todayStr]
  )

  const focusMinutes7d = useMemo(() => {
    const totalSec = focusSessions.reduce(
      (sum, s) => sum + (s.actual || s.duration || 0),
      0
    )
    return Math.round(totalSec / 60)
  }, [focusSessions])

  if (loadingYear || loadingCounts) {
    return (
      <div className="max-w-4xl mx-auto p-4 sm:p-6">
        <div className="flex items-center gap-3 mb-6">
          <BarChart3 className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold">Stats</h1>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-card border border-border rounded-xl p-5 animate-pulse h-28" />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-6">
      <div>
        <div className="flex items-center gap-3">
          <BarChart3 className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold">Stats</h1>
        </div>
        <p className="text-sm text-muted-foreground ml-9">Your productivity at a glance</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4">
        <StatCard
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-500" />}
          label="Today"
          value={todayCompleted}
          color="bg-emerald-500/10"
        />
        <StatCard
          icon={<Trophy className="h-5 w-5 text-amber-500" />}
          label="All-Time"
          value={counts?.completed || 0}
          color="bg-amber-500/10"
        />
        <StatCard
          icon={<Clock className="h-5 w-5 text-blue-500" />}
          label="Active"
          value={counts?.active || 0}
          color="bg-blue-500/10"
          subtitle={counts?.overdue ? `${counts.overdue} overdue` : undefined}
        />
        <StatCard
          icon={<Timer className="h-5 w-5 text-violet-500" />}
          label="Focus (7d)"
          value={`${focusMinutes7d}m`}
          color="bg-violet-500/10"
          subtitle={`${focusSessions.length} session${focusSessions.length === 1 ? '' : 's'}`}
        />
        <StreakCounter tasks={yearTasks} />
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <DailyBarChart tasks={recent30DaysTasks} />
        <PriorityBreakdown tasks={recent30DaysTasks} />
      </div>

      <CompletionHeatmap tasks={recent30DaysTasks} />

      <div className="bg-card border border-border rounded-xl p-5">
        <h3 className="text-sm font-medium text-foreground mb-4 flex items-center gap-2">
          <Calendar className="h-4 w-4 text-emerald-500" />
          Recently Completed
        </h3>
        {recent30DaysTasks.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-4">
            No completed tasks in the last 30 days.
          </p>
        ) : (
          <div className="space-y-2 max-h-64 overflow-y-auto">
            {recent30DaysTasks.slice(0, 15).map((task) => (
              <div
                key={task.id}
                className="flex items-center justify-between py-2 px-3 rounded-lg bg-accent/40"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 className="h-4 w-4 text-emerald-500 shrink-0" />
                  <span className="text-sm text-muted-foreground line-through truncate">
                    {task.title}
                  </span>
                </div>
                <span className="text-xs text-muted-foreground shrink-0 ml-2">
                  {task.completed_at ? format(new Date(task.completed_at), 'MMM d, h:mm a') : ''}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
