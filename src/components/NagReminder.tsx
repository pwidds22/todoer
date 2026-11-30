'use client'

import { useEffect, useRef, useCallback, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useCompleteTask, useSnoozeTask, useDismissTaskNag } from '@/hooks/useTasks'
import { useTimerStore } from '@/stores/timer-store'
import { useQueryClient } from '@tanstack/react-query'
import { useRouter } from 'next/navigation'
import {
  getLocalDateString,
  isWithinQuietHours,
  formatOverdueDuration,
} from '@/lib/utils'
import { isHabitScheduledForDate } from '@/lib/habits'
import { syncLocalNagNotifications } from '@/lib/native/notifications'
import { hapticWarning, hapticSuccess, hapticLight } from '@/lib/native/haptics'
import { isNative } from '@/lib/native/platform'
import type { Task, Habit } from '@/types/database'
import { BellRing, Check, Clock, Timer, X, Volume2, VolumeX } from 'lucide-react'

interface ActiveNagItem {
  kind: 'task' | 'habit'
  id: string
  title: string
  overdueLabel: string
  nagCount: number
  tier: 1 | 2 | 3
  intervalSeconds: number
}

// Single shared AudioContext to avoid browser limit exhaustion
let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null
  try {
    if (!sharedAudioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return null
      sharedAudioCtx = new Ctx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

function playEscalatingNagSound(tier: 1 | 2 | 3) {
  const ctx = getAudioContext()
  if (!ctx) return

  try {
    const now = ctx.currentTime
    const patterns: Record<1 | 2 | 3, { freqs: number[]; gap: number; vol: number; type: OscillatorType }> = {
      1: { freqs: [660, 880], gap: 0.16, vol: 0.18, type: 'sine' },
      2: { freqs: [880, 1046.5, 880], gap: 0.14, vol: 0.25, type: 'triangle' },
      3: { freqs: [987.77, 1174.66, 987.77, 1318.5], gap: 0.12, vol: 0.32, type: 'triangle' },
    }
    const { freqs, gap, vol, type } = patterns[tier]

    freqs.forEach((freq, i) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freq, now + i * gap)
      gain.gain.setValueAtTime(vol, now + i * gap)
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * gap + 0.35)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + i * gap)
      osc.stop(now + i * gap + 0.36)
    })
  } catch {
    // Audio playback blocked before user gesture
  }
}

function showBrowserNotification(item: ActiveNagItem) {
  if (isNative()) return
  if (typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission !== 'granted') return

  const prefix =
    item.tier === 3
      ? 'Action needed'
      : item.tier === 2
        ? `Still waiting (#${item.nagCount + 1})`
        : 'Reminder'

  const notification = new Notification(`${prefix}: ${item.title}`, {
    body: `${item.overdueLabel} — Open Todoer to complete or snooze.`,
    icon: '/icons/icon-192x192.svg',
    tag: `nag-${item.kind}-${item.id}`,
    requireInteraction: true,
  })

  notification.onclick = () => {
    window.focus()
    notification.close()
  }
}

function computeTier(nagCount: number, escalationEnabled: boolean): 1 | 2 | 3 {
  if (!escalationEnabled || nagCount < 2) return 1
  if (nagCount < 5) return 2
  return 3
}

export function NagReminder() {
  const { user } = useAuth()
  const { settings } = useUserSettings()
  const queryClient = useQueryClient()
  const router = useRouter()
  const completeTask = useCompleteTask()
  const snoozeTask = useSnoozeTask()
  const dismissTaskNag = useDismissTaskNag()
  const startTaskFocus = useTimerStore((s) => s.startTaskFocus)

  const supabase = createClient()
  const [activeNags, setActiveNags] = useState<ActiveNagItem[]>([])
  const [mutedInSession, setMutedInSession] = useState(false)
  const lastFiredRef = useRef<Map<string, number>>(new Map())
  const settingsRef = useRef(settings)
  settingsRef.current = settings

  // Listen for background notification actions (iOS lock screen or Service Worker)
  useEffect(() => {
    const refresh = () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['habits'] })
      queryClient.invalidateQueries({ queryKey: ['habit_completions'] })
    }

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'todoer:nag-action-completed') refresh()
    }

    window.addEventListener('todoer:nag-action-completed', refresh)
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage)
    }

    return () => {
      window.removeEventListener('todoer:nag-action-completed', refresh)
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage)
      }
    }
  }, [queryClient])

  const pollAndEvaluate = useCallback(async () => {
    if (!user) return
    const now = new Date()
    const todayStr = getLocalDateString(now)
    const curSettings = settingsRef.current

    const [{ data: taskData }, { data: habitData }, { data: habitCompData }] = await Promise.all([
      supabase
        .from('tasks')
        .select('*')
        .eq('user_id', user.id)
        .eq('nag_enabled', true)
        .eq('is_completed', false)
        .eq('is_deleted', false),
      supabase
        .from('habits')
        .select('*')
        .eq('user_id', user.id)
        .eq('nag_enabled', true)
        .eq('is_archived', false),
      supabase.from('habit_completions').select('habit_id').eq('date', todayStr),
    ])

    const tasks = (taskData || []) as Task[]
    const habits = (habitData || []) as Habit[]
    const completedHabitIds = new Set((habitCompData || []).map((c) => c.habit_id))

    // Keep iPhone local notification burst queue synced cleanly
    syncLocalNagNotifications(tasks, habits, completedHabitIds, curSettings)

    // Respect quiet hours for live pings
    const inQuietHours =
      curSettings.quiet_hours_enabled &&
      isWithinQuietHours(now, curSettings.quiet_hours_start, curSettings.quiet_hours_end)

    const dueItems: ActiveNagItem[] = []

    // Evaluate tasks
    for (const task of tasks) {
      if (task.snooze_until && new Date(task.snooze_until) > now) continue

      let isDue = false
      if (task.due_date) {
        if (task.due_date < todayStr) {
          isDue = true
        } else if (task.due_date === todayStr) {
          if (task.due_time) {
            isDue = new Date(`${task.due_date}T${task.due_time}`) <= now
          } else {
            isDue = true
          }
        }
      } else {
        isDue = true
      }

      if (!isDue) continue

      const nagCount = task.nag_count || 0
      const intervalSeconds = Math.max(
        30,
        task.nag_interval || curSettings.default_nag_interval || 60
      )
      const tier = computeTier(nagCount, curSettings.nag_escalation_enabled)

      dueItems.push({
        kind: 'task',
        id: task.id,
        title: task.title,
        overdueLabel: formatOverdueDuration(task.due_date, task.due_time),
        nagCount,
        tier,
        intervalSeconds,
      })

      const key = `task:${task.id}`
      const lastLocal = lastFiredRef.current.get(key) || 0
      const lastRemote = task.last_nag_at ? new Date(task.last_nag_at).getTime() : 0
      const lastPing = Math.max(lastLocal, lastRemote)

      if (!inQuietHours && now.getTime() - lastPing >= intervalSeconds * 1000) {
        lastFiredRef.current.set(key, now.getTime())
        if (!mutedInSession) {
          playEscalatingNagSound(tier)
          hapticWarning()
        }
        showBrowserNotification(dueItems[dueItems.length - 1])
        await supabase
          .from('tasks')
          .update({ last_nag_at: now.toISOString(), nag_count: nagCount + 1 })
          .eq('id', task.id)
      }
    }

    // Evaluate habits
    for (const habit of habits) {
      if (!habit.reminder_time) continue
      if (completedHabitIds.has(habit.id)) continue
      if (!isHabitScheduledForDate(habit, now)) continue
      if (habit.snooze_until && new Date(habit.snooze_until) > now) continue

      const dueDt = new Date(`${todayStr}T${habit.reminder_time}`)
      if (dueDt > now) continue

      const nagCount = habit.nag_count || 0
      const intervalSeconds = Math.max(
        30,
        habit.nag_interval || curSettings.default_nag_interval || 60
      )
      const tier = computeTier(nagCount, curSettings.nag_escalation_enabled)

      dueItems.push({
        kind: 'habit',
        id: habit.id,
        title: habit.name,
        overdueLabel: formatOverdueDuration(todayStr, habit.reminder_time),
        nagCount,
        tier,
        intervalSeconds,
      })

      const key = `habit:${habit.id}`
      const lastLocal = lastFiredRef.current.get(key) || 0
      const lastRemote = habit.last_nag_at ? new Date(habit.last_nag_at).getTime() : 0
      const lastPing = Math.max(lastLocal, lastRemote)

      if (!inQuietHours && now.getTime() - lastPing >= intervalSeconds * 1000) {
        lastFiredRef.current.set(key, now.getTime())
        if (!mutedInSession) {
          playEscalatingNagSound(tier)
          hapticWarning()
        }
        showBrowserNotification(dueItems[dueItems.length - 1])
        await supabase
          .from('habits')
          .update({ last_nag_at: now.toISOString(), nag_count: nagCount + 1 })
          .eq('id', habit.id)
      }
    }

    // Sort highest urgency tier first
    dueItems.sort((a, b) => b.tier - a.tier || b.nagCount - a.nagCount)
    setActiveNags(inQuietHours ? [] : dueItems)
  }, [user, supabase, mutedInSession])

  useEffect(() => {
    if (!user) return
    pollAndEvaluate()

    // Check every 15s so 30s and 60s nag intervals fire crisply
    const interval = setInterval(pollAndEvaluate, 15_000)
    const onForeground = () => pollAndEvaluate()
    window.addEventListener('todoer:app-foreground', onForeground)
    window.addEventListener('focus', onForeground)

    return () => {
      clearInterval(interval)
      window.removeEventListener('todoer:app-foreground', onForeground)
      window.removeEventListener('focus', onForeground)
    }
  }, [user, pollAndEvaluate])

  async function handleComplete(item: ActiveNagItem) {
    setActiveNags((prev) => prev.filter((n) => !(n.kind === item.kind && n.id === item.id)))
    if (item.kind === 'task') {
      completeTask.mutate({ id: item.id, isCompleted: true }, { onSettled: () => pollAndEvaluate() })
    } else {
      const todayStr = getLocalDateString(new Date())
      await supabase
        .from('habit_completions')
        .insert({ habit_id: item.id, date: todayStr, count: 1 })
      await supabase
        .from('habits')
        .update({ snooze_until: null, nag_count: 0 })
        .eq('id', item.id)
      hapticSuccess()
      queryClient.invalidateQueries({ queryKey: ['habit_completions'] })
      pollAndEvaluate()
    }
  }

  async function handleSnooze(item: ActiveNagItem, minutes: number) {
    setActiveNags((prev) => prev.filter((n) => !(n.kind === item.kind && n.id === item.id)))
    if (item.kind === 'task') {
      snoozeTask.mutate({ id: item.id, minutes }, { onSettled: () => pollAndEvaluate() })
    } else {
      const snoozeUntil = new Date(Date.now() + minutes * 60_000).toISOString()
      await supabase
        .from('habits')
        .update({ snooze_until: snoozeUntil, nag_count: 0 })
        .eq('id', item.id)
      hapticLight()
      queryClient.invalidateQueries({ queryKey: ['habits'] })
      pollAndEvaluate()
    }
  }

  async function handleDismiss(item: ActiveNagItem) {
    setActiveNags((prev) => prev.filter((n) => !(n.kind === item.kind && n.id === item.id)))
    if (item.kind === 'task') {
      dismissTaskNag.mutate(item.id, { onSettled: () => pollAndEvaluate() })
    } else {
      const snoozeUntil = new Date(Date.now() + 12 * 3600_000).toISOString()
      await supabase
        .from('habits')
        .update({ snooze_until: snoozeUntil, nag_count: 0 })
        .eq('id', item.id)
      queryClient.invalidateQueries({ queryKey: ['habits'] })
      pollAndEvaluate()
    }
  }

  function handleFocus(item: ActiveNagItem) {
    if (item.kind === 'task') {
      startTaskFocus(item.id, item.title)
      // Snooze the nag for the focus duration so it doesn't interrupt deep work
      const focusMins = useTimerStore.getState().settings.focusMinutes
      handleSnooze(item, focusMins)
      router.push('/app/focus')
    }
  }

  if (activeNags.length === 0) return null

  const primary = activeNags[0]
  const extraCount = activeNags.length - 1
  const bannerClasses =
    primary.tier === 3
      ? 'bg-red-500/15 border-red-500/40 text-foreground'
      : primary.tier === 2
        ? 'bg-orange-500/15 border-orange-500/40 text-foreground'
        : 'bg-amber-500/10 border-amber-500/30 text-foreground'

  const iconClasses =
    primary.tier === 3
      ? 'text-red-500'
      : primary.tier === 2
        ? 'text-orange-500'
        : 'text-amber-500'

  return (
    <div className={`border-b px-3 sm:px-4 py-2.5 ${bannerClasses}`}>
      <div className="max-w-4xl mx-auto flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <BellRing className={`h-4 w-4 shrink-0 animate-pulse ${iconClasses}`} />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium truncate">{primary.title}</span>
              <span className={`text-[11px] font-medium px-1.5 py-0.5 rounded-full bg-background/60 ${iconClasses}`}>
                {primary.tier === 3
                  ? `Urgent #${primary.nagCount + 1}`
                  : primary.tier === 2
                    ? `Nag #${primary.nagCount + 1}`
                    : primary.kind === 'habit'
                      ? 'Habit'
                      : 'Due'}
              </span>
              <span className="text-xs text-muted-foreground">{primary.overdueLabel}</span>
              {extraCount > 0 && (
                <span className="text-xs text-muted-foreground">+{extraCount} more</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          <button
            onClick={() => handleComplete(primary)}
            className="flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
          >
            <Check className="h-3.5 w-3.5" /> Done
          </button>
          <button
            onClick={() => handleSnooze(primary, 15)}
            className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-background/80 border border-border hover:bg-accent transition-colors"
          >
            <Clock className="h-3 w-3" /> 15m
          </button>
          <button
            onClick={() => handleSnooze(primary, 60)}
            className="px-2 py-1 text-xs font-medium rounded-md bg-background/80 border border-border hover:bg-accent transition-colors"
          >
            1h
          </button>
          {primary.kind === 'task' && (
            <button
              onClick={() => handleFocus(primary)}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-primary/15 text-primary hover:bg-primary/25 transition-colors"
              title="Start Pomodoro on this task"
            >
              <Timer className="h-3 w-3" /> Focus
            </button>
          )}
          <button
            onClick={() => setMutedInSession((m) => !m)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-background/60 transition-colors"
            title={mutedInSession ? 'Unmute nag chimes' : 'Mute chimes in this session'}
            aria-label={mutedInSession ? 'Unmute nag chimes' : 'Mute chimes in this session'}
          >
            {mutedInSession ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
          </button>
          <button
            onClick={() => handleDismiss(primary)}
            className="p-1.5 rounded-md text-muted-foreground hover:text-red-500 hover:bg-background/60 transition-colors"
            title="Dismiss nagging for this item"
            aria-label="Dismiss nagging"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
