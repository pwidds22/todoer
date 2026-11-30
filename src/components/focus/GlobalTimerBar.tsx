'use client'

import { useEffect, useState, useRef } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import {
  useTimerStore,
  getElapsedMs,
  getSessionLabel,
} from '@/stores/timer-store'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from '@/hooks/useAuth'
import { getLocalDateString } from '@/lib/utils'
import { isNative } from '@/lib/native/platform'
import { toast } from 'sonner'
import { Play, Pause, Check, Timer, Flame } from 'lucide-react'

let focusAudioCtx: AudioContext | null = null

function playCompletionChime() {
  if (typeof window === 'undefined') return
  try {
    if (!focusAudioCtx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!Ctx) return
      focusAudioCtx = new Ctx()
    }
    if (focusAudioCtx.state === 'suspended') {
      focusAudioCtx.resume().catch(() => {})
    }
    const now = focusAudioCtx.currentTime
    const notes = [523.25, 659.25, 783.99] // C5, E5, G5
    notes.forEach((freq, i) => {
      const osc = focusAudioCtx!.createOscillator()
      const gain = focusAudioCtx!.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + i * 0.14)
      gain.gain.setValueAtTime(0.22, now + i * 0.14)
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.14 + 0.42)
      osc.connect(gain)
      gain.connect(focusAudioCtx!.destination)
      osc.start(now + i * 0.14)
      osc.stop(now + i * 0.14 + 0.44)
    })
  } catch {
    // Audio unavailable
  }
}

function showWebTimerDoneNotification(title: string, body: string) {
  if (isNative() || typeof window === 'undefined' || !('Notification' in window)) return
  if (Notification.permission === 'granted' && document.hidden) {
    new Notification(title, {
      body,
      icon: '/icons/icon-192x192.svg',
      tag: 'todoer-pomodoro-complete',
    })
  }
}

export function formatTimerClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds))
  const hrs = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function GlobalTimerBar() {
  const pathname = usePathname()
  const router = useRouter()
  const queryClient = useQueryClient()
  const { user } = useAuth()
  const supabase = createClient()

  const mode = useTimerStore((s) => s.mode)
  const sessionType = useTimerStore((s) => s.sessionType)
  const status = useTimerStore((s) => s.status)
  const accumulatedMs = useTimerStore((s) => s.accumulatedMs)
  const segmentStartMs = useTimerStore((s) => s.segmentStartMs)
  const plannedSeconds = useTimerStore((s) => s.plannedSeconds)
  const taskTitle = useTimerStore((s) => s.taskTitle)
  const settings = useTimerStore((s) => s.settings)
  const pendingRecord = useTimerStore((s) => s.pendingRecord)

  const start = useTimerStore((s) => s.start)
  const pause = useTimerStore((s) => s.pause)
  const enterOvertime = useTimerStore((s) => s.enterOvertime)
  const finishSession = useTimerStore((s) => s.finishSession)
  const clearPendingRecord = useTimerStore((s) => s.clearPendingRecord)
  const syncTodayCounter = useTimerStore((s) => s.syncTodayCounter)

  const [nowMs, setNowMs] = useState(() => Date.now())
  const savingRecordRef = useRef(false)

  // Keep daily session count aligned with local calendar day
  useEffect(() => {
    syncTodayCounter(getLocalDateString(new Date()))
  }, [syncTodayCounter])

  // Persist completed sessions to Supabase pomodoro_sessions
  useEffect(() => {
    if (!pendingRecord || !user || savingRecordRef.current) return
    savingRecordRef.current = true

    const record = pendingRecord
    ;(async () => {
      try {
        const { error } = await supabase.from('pomodoro_sessions').insert({
          user_id: user.id,
          task_id: record.taskId,
          started_at: record.startedAt,
          ended_at: record.endedAt,
          duration: record.durationSeconds,
          actual: record.actualSeconds,
          type: record.type,
          completed: true,
        })
        if (error) {
          console.warn('[Pomodoro] Failed to sync session:', error.message)
        } else {
          queryClient.invalidateQueries({ queryKey: ['stats', 'pomodoro'] })
          queryClient.invalidateQueries({ queryKey: ['pomodoro_sessions'] })
        }
      } finally {
        savingRecordRef.current = false
        clearPendingRecord()
      }
    })()
  }, [pendingRecord, user, supabase, queryClient, clearPendingRecord])

  // Timestamp-driven tick + transition check (survives page switches and phone lock)
  useEffect(() => {
    if (status !== 'running' && status !== 'overtime') return

    const tick = () => {
      const currentNow = Date.now()
      setNowMs(currentNow)

      const state = useTimerStore.getState()
      if (state.status === 'running' && state.mode === 'pomodoro') {
        const elapsed = getElapsedMs(state, currentNow)
        if (elapsed >= state.plannedSeconds * 1000) {
          playCompletionChime()
          if (state.sessionType === 'focus' && state.settings.overtimeEnabled) {
            enterOvertime()
            showWebTimerDoneNotification(
              'Focus goal reached',
              state.taskTitle
                ? `In Flowtime on "${state.taskTitle}" — keep going or finish to log.`
                : 'In Flowtime — keep going or tap Finish to log.'
            )
            toast.success('Focus goal reached — Flowtime active', {
              description: 'Keep working in flow, or tap Finish to log your full session.',
            })
          } else {
            const label = getSessionLabel(state.sessionType, state.mode)
            finishSession()
            showWebTimerDoneNotification(
              `${label} complete`,
              state.sessionType === 'focus' ? 'Time for a break.' : 'Ready to focus again.'
            )
            toast.success(`${label} complete`)
          }
        }
      }
    }

    tick()
    const id = setInterval(tick, 1000)
    const onWake = () => tick()
    window.addEventListener('focus', onWake)
    document.addEventListener('visibilitychange', onWake)

    return () => {
      clearInterval(id)
      window.removeEventListener('focus', onWake)
      document.removeEventListener('visibilitychange', onWake)
    }
  }, [status, enterOvertime, finishSession])

  const elapsedSec = Math.floor(
    getElapsedMs({ status, accumulatedMs, segmentStartMs }, nowMs) / 1000
  )

  let displayClock: string
  let isOvertimeDisplay = false
  if (mode === 'stopwatch') {
    displayClock = formatTimerClock(elapsedSec)
  } else if (status === 'overtime' || (status !== 'idle' && elapsedSec >= plannedSeconds)) {
    isOvertimeDisplay = true
    displayClock = `+${formatTimerClock(Math.max(0, elapsedSec - plannedSeconds))}`
  } else {
    displayClock = formatTimerClock(Math.max(0, plannedSeconds - elapsedSec))
  }

  // Update browser tab title globally across every page
  useEffect(() => {
    if (status === 'running' || status === 'overtime') {
      const label = isOvertimeDisplay ? 'Flow' : getSessionLabel(sessionType, mode)
      document.title = `${displayClock} · ${label} | Todoer`
    } else if (status === 'paused') {
      document.title = `Paused (${displayClock}) | Todoer`
    } else {
      document.title = 'Todoer'
    }
  }, [displayClock, status, sessionType, mode, isOvertimeDisplay])

  // Only show floating mini-bar when timer is active and user is on another view
  if (status === 'idle' || pathname === '/app/focus') return null

  return (
    <div className="fixed bottom-16 md:bottom-4 right-3 md:right-5 left-3 md:left-auto z-40">
      <div
        className={`flex items-center gap-3 px-3.5 py-2.5 rounded-xl border shadow-2xl backdrop-blur-md transition-colors ${
          isOvertimeDisplay
            ? 'bg-emerald-950/90 border-emerald-500/40 text-emerald-50'
            : 'bg-card/95 border-border text-foreground'
        }`}
      >
        <button
          onClick={() => router.push('/app/focus')}
          className="flex items-center gap-2.5 min-w-0 flex-1 text-left"
        >
          {isOvertimeDisplay ? (
            <Flame className="h-4 w-4 text-emerald-400 shrink-0 animate-pulse" />
          ) : (
            <Timer
              className={`h-4 w-4 shrink-0 ${
                status === 'running' ? 'text-primary animate-pulse' : 'text-muted-foreground'
              }`}
            />
          )}
          <span className="font-mono font-bold text-sm tabular-nums">{displayClock}</span>
          <span className="text-xs opacity-80 truncate max-w-[160px]">
            {taskTitle || getSessionLabel(sessionType, mode)}
          </span>
        </button>

        <div className="flex items-center gap-1 shrink-0">
          {status === 'running' || status === 'overtime' ? (
            <button
              onClick={pause}
              className="p-1.5 rounded-lg hover:bg-accent/60 transition-colors"
              title="Pause timer"
              aria-label="Pause timer"
            >
              <Pause className="h-4 w-4" />
            </button>
          ) : (
            <button
              onClick={start}
              className="p-1.5 rounded-lg hover:bg-accent/60 transition-colors"
              title="Resume timer"
              aria-label="Resume timer"
            >
              <Play className="h-4 w-4" />
            </button>
          )}
          {(mode === 'stopwatch' || isOvertimeDisplay || elapsedSec >= 60) && (
            <button
              onClick={() => {
                finishSession()
                toast.success('Focus session logged')
              }}
              className="flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white text-xs font-medium hover:bg-emerald-500 transition-colors"
              title="Finish and log session"
            >
              <Check className="h-3.5 w-3.5" /> Log
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
