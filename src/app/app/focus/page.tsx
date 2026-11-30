'use client'

import { useState, useEffect, useRef, useMemo } from 'react'
import { useTasks, useCompleteTask } from '@/hooks/useTasks'
import {
  useTimerStore,
  getElapsedMs,
  type SessionType,
  type FocusSettings,
} from '@/stores/timer-store'
import { formatTimerClock } from '@/components/focus/GlobalTimerBar'
import { PRIORITY_COLORS, priorityToBadge, getLocalDateString } from '@/lib/utils'
import { createClient } from '@/lib/supabase/client'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  Timer,
  Play,
  Pause,
  RotateCcw,
  Coffee,
  Target,
  ChevronDown,
  Check,
  X,
  Settings,
  Flame,
  Infinity as InfinityIcon,
  CheckCircle2,
} from 'lucide-react'
import { motion, AnimatePresence } from 'framer-motion'

const CIRCLE_RADIUS = 118
const CIRCLE_CIRCUMFERENCE = 2 * Math.PI * CIRCLE_RADIUS

const supabase = createClient()

function useTodayFocusSessions() {
  const todayStr = getLocalDateString(new Date())
  const startOfTodayIso = new Date(`${todayStr}T00:00:00`).toISOString()

  return useQuery({
    queryKey: ['pomodoro_sessions', 'today', todayStr],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('pomodoro_sessions')
        .select('id, actual, duration, type, task_id, started_at')
        .eq('type', 'focus')
        .eq('completed', true)
        .gte('started_at', startOfTodayIso)
      if (error) return []
      return data || []
    },
  })
}

export default function FocusPage() {
  const { data: tasks, isLoading } = useTasks({ isCompleted: false })
  const completeTask = useCompleteTask()
  const { data: todayRemoteSessions = [] } = useTodayFocusSessions()

  const mode = useTimerStore((s) => s.mode)
  const sessionType = useTimerStore((s) => s.sessionType)
  const status = useTimerStore((s) => s.status)
  const accumulatedMs = useTimerStore((s) => s.accumulatedMs)
  const segmentStartMs = useTimerStore((s) => s.segmentStartMs)
  const plannedSeconds = useTimerStore((s) => s.plannedSeconds)
  const selectedTaskId = useTimerStore((s) => s.taskId)
  const completedFocusToday = useTimerStore((s) => s.completedFocusToday)
  const settings = useTimerStore((s) => s.settings)

  const setMode = useTimerStore((s) => s.setMode)
  const setSessionType = useTimerStore((s) => s.setSessionType)
  const selectTask = useTimerStore((s) => s.selectTask)
  const start = useTimerStore((s) => s.start)
  const pause = useTimerStore((s) => s.pause)
  const reset = useTimerStore((s) => s.reset)
  const finishSession = useTimerStore((s) => s.finishSession)
  const updateSettings = useTimerStore((s) => s.updateSettings)
  const resetSettings = useTimerStore((s) => s.resetSettings)

  const [nowMs, setNowMs] = useState(() => Date.now())
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [taskDropdownOpen, setTaskDropdownOpen] = useState(false)

  const dropdownRef = useRef<HTMLDivElement>(null)
  const settingsPanelRef = useRef<HTMLDivElement>(null)

  // Local display tick while active
  useEffect(() => {
    if (status !== 'running' && status !== 'overtime') return
    setNowMs(Date.now())
    const id = setInterval(() => setNowMs(Date.now()), 500)
    return () => clearInterval(id)
  }, [status])

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setTaskDropdownOpen(false)
      }
      if (settingsPanelRef.current && !settingsPanelRef.current.contains(e.target as Node)) {
        setSettingsOpen(false)
      }
    }
    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const sessionConfigs = useMemo(
    () => ({
      focus: {
        label: 'Focus',
        minutes: settings.focusMinutes,
        color: '#6366f1',
        icon: <Target className="h-4 w-4" />,
      },
      shortBreak: {
        label: 'Short Break',
        minutes: settings.shortBreakMinutes,
        color: '#10b981',
        icon: <Coffee className="h-4 w-4" />,
      },
      longBreak: {
        label: 'Long Break',
        minutes: settings.longBreakMinutes,
        color: '#3b82f6',
        icon: <Coffee className="h-4 w-4" />,
      },
    }),
    [settings.focusMinutes, settings.shortBreakMinutes, settings.longBreakMinutes]
  )

  const elapsedMs = getElapsedMs({ status, accumulatedMs, segmentStartMs }, nowMs)
  const elapsedSeconds = Math.floor(elapsedMs / 1000)
  const isOvertime =
    mode === 'pomodoro' &&
    (status === 'overtime' || (status !== 'idle' && elapsedSeconds >= plannedSeconds))
  const isActive = status === 'running' || status === 'overtime'

  let displayTime: string
  let subtitle: string
  let progress: number

  if (mode === 'stopwatch') {
    displayTime = formatTimerClock(elapsedSeconds)
    subtitle = status === 'idle' ? 'Open-ended Flowtime' : 'Flow Stopwatch'
    progress = ((elapsedSeconds % 3600) / 3600)
  } else if (isOvertime) {
    const overtimeSec = Math.max(0, elapsedSeconds - plannedSeconds)
    displayTime = `+${formatTimerClock(overtimeSec)}`
    subtitle = `Flowtime Overtime (${Math.floor(elapsedSeconds / 60)}m total)`
    progress = 1
  } else {
    const remainingSec = Math.max(0, plannedSeconds - elapsedSeconds)
    displayTime = formatTimerClock(remainingSec)
    subtitle = sessionConfigs[sessionType].label
    progress = plannedSeconds > 0 ? Math.min(1, elapsedSeconds / plannedSeconds) : 0
  }

  const dashOffset = CIRCLE_CIRCUMFERENCE * (1 - progress)
  const activeColor = isOvertime
    ? '#10b981'
    : mode === 'stopwatch'
      ? '#8b5cf6'
      : sessionConfigs[sessionType].color

  const selectedTask = tasks?.find((t) => t.id === selectedTaskId) || null
  const todaySessionsCount = Math.max(completedFocusToday, todayRemoteSessions.length)
  const todayFocusMinutes = Math.round(
    todayRemoteSessions.reduce((acc, s) => acc + (s.actual || s.duration || 0), 0) / 60
  )

  function handleSettingChange<K extends keyof FocusSettings>(key: K, value: FocusSettings[K]) {
    updateSettings({ [key]: value } as Partial<FocusSettings>)
  }

  function handleFinishAndLog() {
    const record = finishSession()
    if (record) {
      const mins = Math.max(1, Math.round(record.actualSeconds / 60))
      toast.success(`Logged ${mins}m focus session`, {
        description: record.taskTitle || undefined,
      })
    }
  }

  return (
    <div className="max-w-3xl mx-auto p-4 sm:p-6">
      {/* Header */}
      <div className="mb-6 relative">
        <div className="flex items-center gap-3 mb-1">
          <Timer className="h-6 w-6 text-primary" />
          <h1 className="text-2xl font-bold">Focus</h1>
          <button
            onClick={() => setSettingsOpen((prev) => !prev)}
            className="ml-auto p-2 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
            title="Timer settings"
            aria-label="Timer settings"
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>
        <p className="text-sm text-muted-foreground ml-9">
          Runs across views and while your iPhone is locked
        </p>

        {/* Settings Panel */}
        <AnimatePresence>
          {settingsOpen && (
            <motion.div
              ref={settingsPanelRef}
              initial={{ opacity: 0, y: -8, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -8, scale: 0.96 }}
              transition={{ duration: 0.18 }}
              className="absolute right-0 top-full mt-2 z-50 w-80 bg-popover border border-border rounded-xl shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-4 py-3 border-b border-border">
                <h3 className="text-sm font-semibold">Timer Settings</h3>
                <button
                  onClick={() => setSettingsOpen(false)}
                  className="p-1 rounded-lg hover:bg-accent text-muted-foreground hover:text-foreground"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="p-4 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase">
                      Focus Duration
                    </label>
                    <span className="text-sm font-mono text-primary">{settings.focusMinutes}m</span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={90}
                    step={5}
                    value={settings.focusMinutes}
                    onChange={(e) => handleSettingChange('focusMinutes', Number(e.target.value))}
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase">
                      Short Break
                    </label>
                    <span className="text-sm font-mono text-emerald-500">
                      {settings.shortBreakMinutes}m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={30}
                    value={settings.shortBreakMinutes}
                    onChange={(e) =>
                      handleSettingChange('shortBreakMinutes', Number(e.target.value))
                    }
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase">
                      Long Break
                    </label>
                    <span className="text-sm font-mono text-blue-500">
                      {settings.longBreakMinutes}m
                    </span>
                  </div>
                  <input
                    type="range"
                    min={5}
                    max={45}
                    step={5}
                    value={settings.longBreakMinutes}
                    onChange={(e) =>
                      handleSettingChange('longBreakMinutes', Number(e.target.value))
                    }
                    className="w-full accent-blue-500 cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="text-xs font-medium text-muted-foreground uppercase">
                      Long Break Every
                    </label>
                    <span className="text-sm font-mono text-foreground">
                      {settings.longBreakInterval} sessions
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    value={settings.longBreakInterval}
                    onChange={(e) =>
                      handleSettingChange('longBreakInterval', Number(e.target.value))
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                </div>

                <div className="border-t border-border pt-3 space-y-3">
                  <ToggleRow
                    label="Flowtime Overtime"
                    hint="Keep counting past 0:00 if you are in flow"
                    checked={settings.overtimeEnabled}
                    onChange={(v) => handleSettingChange('overtimeEnabled', v)}
                  />
                  <ToggleRow
                    label="Auto-start breaks"
                    checked={settings.autoStartBreaks}
                    onChange={(v) => handleSettingChange('autoStartBreaks', v)}
                  />
                  <ToggleRow
                    label="Auto-start focus"
                    checked={settings.autoStartFocus}
                    onChange={(v) => handleSettingChange('autoStartFocus', v)}
                  />
                </div>
              </div>

              <div className="px-4 py-3 border-t border-border">
                <button
                  onClick={resetSettings}
                  className="w-full text-sm text-muted-foreground hover:text-foreground hover:bg-accent py-2 rounded-lg transition-colors"
                >
                  Reset to defaults
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Mode Switcher: Pomodoro vs Flow Stopwatch */}
      <div className="flex justify-center mb-4">
        <div className="inline-flex bg-accent/70 border border-border rounded-xl p-1 gap-1">
          <button
            onClick={() => setMode('pomodoro')}
            disabled={isActive}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              mode === 'pomodoro'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            } ${isActive && mode !== 'pomodoro' ? 'opacity-40 cursor-not-allowed' : ''}`}
          >
            <Timer className="h-3.5 w-3.5" /> Pomodoro
          </button>
          <button
            onClick={() => setMode('stopwatch')}
            disabled={isActive}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-medium transition-colors ${
              mode === 'stopwatch'
                ? 'bg-card text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            } ${isActive && mode !== 'stopwatch' ? 'opacity-40 cursor-not-allowed' : ''}`}
          >
            <InfinityIcon className="h-3.5 w-3.5" /> Flow Stopwatch
          </button>
        </div>
      </div>

      {/* Session Type Tabs (Pomodoro mode) */}
      {mode === 'pomodoro' && (
        <div className="flex justify-center mb-6">
          <div className="inline-flex bg-card border border-border rounded-xl p-1 gap-1">
            {(Object.keys(sessionConfigs) as SessionType[]).map((type) => (
              <button
                key={type}
                onClick={() => !isActive && setSessionType(type)}
                className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs sm:text-sm font-medium transition-all ${
                  sessionType === type
                    ? 'bg-accent text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                } ${isActive && sessionType !== type ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}`}
              >
                {sessionConfigs[type].icon}
                {sessionConfigs[type].label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Timer Ring */}
      <div className="flex flex-col items-center mb-6">
        <div className="relative">
          <svg width="268" height="268" className="transform -rotate-90">
            <circle
              cx="134"
              cy="134"
              r={CIRCLE_RADIUS}
              fill="none"
              stroke="currentColor"
              className="text-accent"
              strokeWidth="8"
            />
            <circle
              cx="134"
              cy="134"
              r={CIRCLE_RADIUS}
              fill="none"
              stroke={activeColor}
              strokeWidth="8"
              strokeLinecap="round"
              strokeDasharray={CIRCLE_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.35s ease' }}
            />
          </svg>

          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
            {isOvertime && (
              <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-500 mb-1">
                <Flame className="h-3.5 w-3.5" /> In Flow
              </span>
            )}
            <span className="text-5xl font-mono font-bold tracking-wider tabular-nums text-foreground">
              {displayTime}
            </span>
            <span className="text-xs sm:text-sm text-muted-foreground mt-1.5">{subtitle}</span>
          </div>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-4 mb-6">
        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={reset}
          disabled={status === 'idle'}
          className="p-3 rounded-full bg-card border border-border hover:bg-accent text-muted-foreground hover:text-foreground disabled:opacity-40 transition-colors"
          title="Reset"
          aria-label="Reset timer"
        >
          <RotateCcw className="h-5 w-5" />
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={() => (isActive ? pause() : start())}
          className="p-5 rounded-full text-white shadow-lg transition-all"
          style={{ backgroundColor: activeColor }}
          title={isActive ? 'Pause' : 'Start'}
          aria-label={isActive ? 'Pause timer' : 'Start timer'}
        >
          {isActive ? (
            <Pause className="h-7 w-7" fill="currentColor" />
          ) : (
            <Play className="h-7 w-7 ml-0.5" fill="currentColor" />
          )}
        </motion.button>

        <motion.button
          whileTap={{ scale: 0.92 }}
          onClick={handleFinishAndLog}
          disabled={status === 'idle'}
          className={`flex items-center gap-1.5 px-4 py-3 rounded-full text-sm font-medium transition-colors ${
            isOvertime || (mode === 'stopwatch' && elapsedSeconds >= 60)
              ? 'bg-emerald-600 text-white hover:bg-emerald-500 shadow-md'
              : 'bg-card border border-border text-muted-foreground hover:text-foreground hover:bg-accent disabled:opacity-40'
          }`}
          title="Finish and log session"
        >
          <Check className="h-4 w-4" />
          <span>{isOvertime ? 'Finish & Log' : 'Finish'}</span>
        </motion.button>
      </div>

      {/* Today Counter */}
      <div className="flex justify-center mb-6">
        <div className="flex items-center gap-3 px-4 py-2 bg-card border border-border rounded-xl text-sm">
          <span className="text-foreground">
            <span className="font-semibold">{todaySessionsCount}</span>{' '}
            {todaySessionsCount === 1 ? 'session' : 'sessions'} today
          </span>
          {todayFocusMinutes > 0 && (
            <>
              <span className="text-border">·</span>
              <span className="text-muted-foreground">{todayFocusMinutes} min logged</span>
            </>
          )}
        </div>
      </div>

      {/* Task Selector */}
      <div className="max-w-md mx-auto">
        <div className="relative" ref={dropdownRef}>
          <button
            onClick={() => setTaskDropdownOpen((prev) => !prev)}
            className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-card hover:bg-accent/50 border border-border rounded-xl text-left transition-colors"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Target className="h-4 w-4 text-muted-foreground shrink-0" />
              {selectedTask ? (
                <span className="text-sm text-foreground truncate">{selectedTask.title}</span>
              ) : (
                <span className="text-sm text-muted-foreground">
                  Select a task to focus on...
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedTask && (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation()
                    selectTask(null, null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation()
                      selectTask(null, null)
                    }
                  }}
                  className="p-0.5 hover:bg-accent rounded text-muted-foreground hover:text-foreground transition-colors"
                >
                  <X className="h-3.5 w-3.5" />
                </span>
              )}
              <ChevronDown
                className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${
                  taskDropdownOpen ? 'rotate-180' : ''
                }`}
              />
            </div>
          </button>

          <AnimatePresence>
            {taskDropdownOpen && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                className="absolute z-50 top-full left-0 right-0 mt-2 bg-popover border border-border rounded-xl shadow-xl overflow-hidden"
              >
                <div className="max-h-64 overflow-y-auto py-1">
                  {isLoading ? (
                    <div className="px-4 py-3 text-sm text-muted-foreground">Loading tasks...</div>
                  ) : !tasks || tasks.length === 0 ? (
                    <div className="px-4 py-3 text-sm text-muted-foreground">No active tasks</div>
                  ) : (
                    tasks.map((task) => {
                      const badge = priorityToBadge(task.priority)
                      return (
                        <button
                          key={task.id}
                          onClick={() => {
                            selectTask(task.id, task.title)
                            setTaskDropdownOpen(false)
                          }}
                          className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-accent transition-colors ${
                            task.id === selectedTaskId ? 'bg-accent/60' : ''
                          }`}
                        >
                          <span className={`shrink-0 ${PRIORITY_COLORS[task.priority ?? 0]}`}>
                            {task.id === selectedTaskId ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <div className="h-4 w-4 rounded-full border-2 border-current" />
                            )}
                          </span>
                          <span className="text-sm text-foreground truncate flex-1">
                            {task.title}
                          </span>
                          {badge && (
                            <span className={`text-xs font-medium ${PRIORITY_COLORS[task.priority ?? 0]}`}>
                              {badge}
                            </span>
                          )}
                          {task.duration_minutes && (
                            <span className="text-xs text-muted-foreground shrink-0">
                              {task.duration_minutes}m
                            </span>
                          )}
                        </button>
                      )
                    })
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {selectedTask && !taskDropdownOpen && (
          <div className="mt-3 flex items-center justify-between gap-3 px-4 py-2.5 bg-card border border-border rounded-xl">
            <div className="min-w-0">
              <p className="text-[11px] text-muted-foreground">Active task</p>
              <p className="text-sm font-medium text-foreground truncate">{selectedTask.title}</p>
            </div>
            <button
              onClick={() => {
                completeTask.mutate({ id: selectedTask.id, isCompleted: true })
                selectTask(null, null)
              }}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600/15 text-emerald-500 hover:bg-emerald-600/25 text-xs font-medium shrink-0 transition-colors"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark Done
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string
  hint?: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div>
        <p className="text-sm text-foreground">{label}</p>
        {hint && <p className="text-[11px] text-muted-foreground">{hint}</p>}
      </div>
      <button
        type="button"
        onClick={() => onChange(!checked)}
        className={`relative w-10 h-[22px] rounded-full transition-colors shrink-0 ${
          checked ? 'bg-primary' : 'bg-border'
        }`}
      >
        <span
          className={`absolute top-[3px] left-[3px] w-4 h-4 rounded-full bg-white shadow-sm transition-transform ${
            checked ? 'translate-x-[18px]' : ''
          }`}
        />
      </button>
    </div>
  )
}
