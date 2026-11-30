'use client'

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import {
  schedulePomodoroNotification,
  cancelPomodoroNotification,
} from '@/lib/native/notifications'
import { hapticLight, hapticSuccess } from '@/lib/native/haptics'

export type TimerMode = 'pomodoro' | 'stopwatch'
export type SessionType = 'focus' | 'shortBreak' | 'longBreak'
export type TimerStatus = 'idle' | 'running' | 'paused' | 'overtime'

export interface FocusSettings {
  focusMinutes: number
  shortBreakMinutes: number
  longBreakMinutes: number
  longBreakInterval: number
  autoStartBreaks: boolean
  autoStartFocus: boolean
  overtimeEnabled: boolean
}

export const DEFAULT_FOCUS_SETTINGS: FocusSettings = {
  focusMinutes: 25,
  shortBreakMinutes: 5,
  longBreakMinutes: 15,
  longBreakInterval: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  overtimeEnabled: true,
}

export interface CompletedSessionRecord {
  taskId: string | null
  taskTitle: string | null
  startedAt: string
  endedAt: string
  durationSeconds: number
  actualSeconds: number
  type: 'focus' | 'short_break' | 'long_break'
}

interface TimerState {
  mode: TimerMode
  sessionType: SessionType
  status: TimerStatus
  startedAtMs: number | null
  segmentStartMs: number | null
  accumulatedMs: number
  plannedSeconds: number
  taskId: string | null
  taskTitle: string | null
  completedFocusToday: number
  completedFocusDate: string
  settings: FocusSettings
  pendingRecord: CompletedSessionRecord | null

  setMode: (mode: TimerMode) => void
  setSessionType: (type: SessionType) => void
  selectTask: (taskId: string | null, taskTitle: string | null) => void
  startTaskFocus: (taskId: string, taskTitle: string) => void
  start: () => void
  pause: () => void
  reset: () => void
  enterOvertime: () => void
  finishSession: () => CompletedSessionRecord | null
  clearPendingRecord: () => void
  updateSettings: (patch: Partial<FocusSettings>) => void
  resetSettings: () => void
  syncTodayCounter: (todayStr: string) => void
}

function getPlannedSeconds(type: SessionType, settings: FocusSettings): number {
  switch (type) {
    case 'focus':
      return settings.focusMinutes * 60
    case 'shortBreak':
      return settings.shortBreakMinutes * 60
    case 'longBreak':
      return settings.longBreakMinutes * 60
  }
}

function toDbSessionType(type: SessionType): 'focus' | 'short_break' | 'long_break' {
  if (type === 'shortBreak') return 'short_break'
  if (type === 'longBreak') return 'long_break'
  return 'focus'
}

export function getSessionLabel(type: SessionType, mode: TimerMode): string {
  if (mode === 'stopwatch') return 'Flow Stopwatch'
  switch (type) {
    case 'focus':
      return 'Focus'
    case 'shortBreak':
      return 'Short Break'
    case 'longBreak':
      return 'Long Break'
  }
}

export function getElapsedMs(state: Pick<TimerState, 'status' | 'accumulatedMs' | 'segmentStartMs'>, nowMs: number = Date.now()): number {
  if ((state.status === 'running' || state.status === 'overtime') && state.segmentStartMs) {
    return state.accumulatedMs + Math.max(0, nowMs - state.segmentStartMs)
  }
  return state.accumulatedMs
}

function localTodayStr(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export const useTimerStore = create<TimerState>()(
  persist(
    (set, get) => ({
      mode: 'pomodoro',
      sessionType: 'focus',
      status: 'idle',
      startedAtMs: null,
      segmentStartMs: null,
      accumulatedMs: 0,
      plannedSeconds: DEFAULT_FOCUS_SETTINGS.focusMinutes * 60,
      taskId: null,
      taskTitle: null,
      completedFocusToday: 0,
      completedFocusDate: localTodayStr(),
      settings: DEFAULT_FOCUS_SETTINGS,
      pendingRecord: null,

      syncTodayCounter: (todayStr) => {
        if (get().completedFocusDate !== todayStr) {
          set({ completedFocusToday: 0, completedFocusDate: todayStr })
        }
      },

      setMode: (mode) => {
        const s = get()
        if (s.status === 'running' || s.status === 'overtime') return
        cancelPomodoroNotification()
        set({
          mode,
          sessionType: 'focus',
          status: 'idle',
          startedAtMs: null,
          segmentStartMs: null,
          accumulatedMs: 0,
          plannedSeconds: getPlannedSeconds('focus', s.settings),
        })
      },

      setSessionType: (type) => {
        const s = get()
        if (s.status === 'running' || s.status === 'overtime') return
        cancelPomodoroNotification()
        set({
          mode: 'pomodoro',
          sessionType: type,
          status: 'idle',
          startedAtMs: null,
          segmentStartMs: null,
          accumulatedMs: 0,
          plannedSeconds: getPlannedSeconds(type, s.settings),
        })
      },

      selectTask: (taskId, taskTitle) => {
        set({ taskId, taskTitle })
      },

      startTaskFocus: (taskId, taskTitle) => {
        const s = get()
        const now = Date.now()
        const plannedSeconds = getPlannedSeconds('focus', s.settings)
        hapticLight()

        if (s.mode === 'pomodoro') {
          schedulePomodoroNotification(now + plannedSeconds * 1000, 'Focus', taskTitle)
        }

        set({
          sessionType: 'focus',
          status: 'running',
          taskId,
          taskTitle,
          startedAtMs: now,
          segmentStartMs: now,
          accumulatedMs: 0,
          plannedSeconds,
        })
      },

      start: () => {
        const s = get()
        if (s.status === 'running' || s.status === 'overtime') return
        const now = Date.now()
        const plannedSeconds =
          s.status === 'idle' ? getPlannedSeconds(s.sessionType, s.settings) : s.plannedSeconds
        const remainingMs = Math.max(1000, plannedSeconds * 1000 - s.accumulatedMs)

        hapticLight()

        if (s.mode === 'pomodoro') {
          schedulePomodoroNotification(
            now + remainingMs,
            getSessionLabel(s.sessionType, s.mode),
            s.taskTitle
          )
        }

        set({
          status: 'running',
          startedAtMs: s.startedAtMs ?? now,
          segmentStartMs: now,
          plannedSeconds,
        })
      },

      pause: () => {
        const s = get()
        if (s.status !== 'running' && s.status !== 'overtime') return
        const now = Date.now()
        const elapsed = getElapsedMs(s, now)
        cancelPomodoroNotification()
        hapticLight()
        set({
          status: 'paused',
          accumulatedMs: elapsed,
          segmentStartMs: null,
        })
      },

      reset: () => {
        const s = get()
        cancelPomodoroNotification()
        set({
          status: 'idle',
          startedAtMs: null,
          segmentStartMs: null,
          accumulatedMs: 0,
          plannedSeconds: getPlannedSeconds(s.sessionType, s.settings),
        })
      },

      enterOvertime: () => {
        const s = get()
        if (s.status !== 'running') return
        hapticSuccess()
        set({ status: 'overtime' })
      },

      finishSession: () => {
        const s = get()
        if (s.status === 'idle') return null
        const now = Date.now()
        const elapsedMs = getElapsedMs(s, now)
        const actualSeconds = Math.max(1, Math.round(elapsedMs / 1000))
        const todayStr = localTodayStr()

        cancelPomodoroNotification()
        hapticSuccess()

        const isFocus = s.mode === 'stopwatch' || s.sessionType === 'focus'
        const currentTodayCount =
          s.completedFocusDate === todayStr ? s.completedFocusToday : 0
        const newCount = isFocus ? currentTodayCount + 1 : currentTodayCount

        const record: CompletedSessionRecord = {
          taskId: isFocus ? s.taskId : null,
          taskTitle: isFocus ? s.taskTitle : null,
          startedAt: new Date(s.startedAtMs ?? now - elapsedMs).toISOString(),
          endedAt: new Date(now).toISOString(),
          durationSeconds: s.mode === 'stopwatch' ? actualSeconds : s.plannedSeconds,
          actualSeconds,
          type: s.mode === 'stopwatch' ? 'focus' : toDbSessionType(s.sessionType),
        }

        // Choose next session type
        let nextType: SessionType = 'focus'
        if (isFocus && s.mode === 'pomodoro') {
          nextType =
            newCount % s.settings.longBreakInterval === 0 ? 'longBreak' : 'shortBreak'
        } else if (!isFocus) {
          nextType = 'focus'
        }

        const nextPlanned = getPlannedSeconds(nextType, s.settings)
        const shouldAutoStart =
          s.mode === 'pomodoro' &&
          ((isFocus && s.settings.autoStartBreaks) || (!isFocus && s.settings.autoStartFocus))

        if (shouldAutoStart) {
          schedulePomodoroNotification(
            now + nextPlanned * 1000,
            getSessionLabel(nextType, 'pomodoro'),
            nextType === 'focus' ? s.taskTitle : null
          )
        }

        set({
          sessionType: s.mode === 'stopwatch' ? 'focus' : nextType,
          status: shouldAutoStart ? 'running' : 'idle',
          startedAtMs: shouldAutoStart ? now : null,
          segmentStartMs: shouldAutoStart ? now : null,
          accumulatedMs: 0,
          plannedSeconds: nextPlanned,
          completedFocusToday: newCount,
          completedFocusDate: todayStr,
          pendingRecord: record,
        })

        return record
      },

      clearPendingRecord: () => set({ pendingRecord: null }),

      updateSettings: (patch) => {
        const s = get()
        const updated = { ...s.settings, ...patch }
        set({
          settings: updated,
          plannedSeconds:
            s.status === 'idle' ? getPlannedSeconds(s.sessionType, updated) : s.plannedSeconds,
        })
      },

      resetSettings: () => {
        const s = get()
        set({
          settings: DEFAULT_FOCUS_SETTINGS,
          plannedSeconds:
            s.status === 'idle'
              ? getPlannedSeconds(s.sessionType, DEFAULT_FOCUS_SETTINGS)
              : s.plannedSeconds,
        })
      },
    }),
    {
      name: 'todoer-timer-v2',
      partialize: (state) => ({
        mode: state.mode,
        sessionType: state.sessionType,
        status: state.status,
        startedAtMs: state.startedAtMs,
        segmentStartMs: state.segmentStartMs,
        accumulatedMs: state.accumulatedMs,
        plannedSeconds: state.plannedSeconds,
        taskId: state.taskId,
        taskTitle: state.taskTitle,
        completedFocusToday: state.completedFocusToday,
        completedFocusDate: state.completedFocusDate,
        settings: state.settings,
      }),
    }
  )
)
