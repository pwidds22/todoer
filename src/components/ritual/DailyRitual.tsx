'use client'

import { useState, useMemo } from 'react'
import { useRouter } from 'next/navigation'
import { useDailyPlan } from '@/hooks/useDailyPlan'
import { useCompleteTask, useUpdateTask, type TaskWithProject } from '@/hooks/useTasks'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useTimerStore } from '@/stores/timer-store'
import { useUIStore } from '@/stores/ui-store'
import { addDaysLocal, cn, PRIORITY_COLORS, priorityToBadge } from '@/lib/utils'
import { hapticLight, hapticSuccess } from '@/lib/native/haptics'
import { toast } from 'sonner'
import {
  Sunrise,
  Moon,
  Sparkles,
  Check,
  Timer,
  ArrowRight,
  CalendarArrowUp,
  ChevronDown,
  ChevronUp,
  Star,
} from 'lucide-react'
import { TaskCheckbox } from '@/components/tasks/TaskCheckbox'

interface DailyRitualProps {
  todayTasks: TaskWithProject[]
  inboxTasks: TaskWithProject[]
}

export function DailyRitual({ todayTasks, inboxTasks }: DailyRitualProps) {
  const { settings } = useUserSettings()
  const { plan, savePlan } = useDailyPlan()
  const completeTask = useCompleteTask()
  const updateTask = useUpdateTask()
  const startTaskFocus = useTimerStore((s) => s.startTaskFocus)
  const selectTask = useUIStore((s) => s.selectTask)
  const router = useRouter()

  const [mode, setMode] = useState<'none' | 'morning' | 'evening'>('none')
  const [selectedTopIds, setSelectedTopIds] = useState<string[]>([])
  const [reflection, setReflection] = useState('')
  const [topExpanded, setTopExpanded] = useState(true)

  const currentHour = new Date().getHours()
  const isEveningWindow = currentHour >= (settings.evening_ritual_hour || 17)

  // Candidate tasks for Morning Top 3 selection (Today + Overdue + Inbox)
  const candidates = useMemo(() => {
    const map = new Map<string, TaskWithProject>()
    for (const t of todayTasks) map.set(t.id, t)
    for (const t of inboxTasks) {
      if (!map.has(t.id)) map.set(t.id, t)
    }
    return Array.from(map.values()).sort((a, b) => (b.priority || 0) - (a.priority || 0))
  }, [todayTasks, inboxTasks])

  // Active Top 3 tasks pinned for today
  const pinnedTopTasks = useMemo(() => {
    if (!plan.top_task_ids.length) return []
    const byId = new Map(candidates.map((t) => [t.id, t]))
    return plan.top_task_ids
      .map((id) => byId.get(id))
      .filter((t): t is TaskWithProject => Boolean(t))
  }, [plan.top_task_ids, candidates])

  if (!settings.daily_ritual_enabled) return null

  function openMorningPlanner() {
    setSelectedTopIds(plan.top_task_ids.slice(0, 3))
    setMode('morning')
  }

  function openEveningShutdown() {
    setReflection(plan.reflection_note || '')
    setMode('evening')
  }

  function togglePick(taskId: string) {
    hapticLight()
    setSelectedTopIds((prev) => {
      if (prev.includes(taskId)) return prev.filter((id) => id !== taskId)
      if (prev.length >= 3) {
        toast('Limit to 3 focus priorities', {
          description: 'Picking 3 key outcomes lowers decision fatigue.',
        })
        return prev
      }
      return [...prev, taskId]
    })
  }

  async function commitMorningPlan() {
    const todayStr = addDaysLocal(new Date(), 0)
    // Ensure chosen Inbox tasks get scheduled for Today
    const toSchedule = selectedTopIds
      .map((id) => candidates.find((t) => t.id === id))
      .filter((t): t is TaskWithProject => Boolean(t && !t.due_date))

    await Promise.all(
      toSchedule.map((t) => updateTask.mutateAsync({ id: t.id, due_date: todayStr }))
    )

    await savePlan.mutateAsync({
      top_task_ids: selectedTopIds,
      morning_completed_at: new Date().toISOString(),
    })

    hapticSuccess()
    setMode('none')
    toast.success('Daily Top 3 locked in')
  }

  async function rolloverAllToTomorrow() {
    const tomorrowStr = addDaysLocal(new Date(), 1)
    if (todayTasks.length === 0) return

    await Promise.all(
      todayTasks.map((t) =>
        updateTask.mutateAsync({
          id: t.id,
          due_date: tomorrowStr,
          snooze_until: null,
        })
      )
    )
    hapticSuccess()
    toast.success(`Moved ${todayTasks.length} task${todayTasks.length === 1 ? '' : 's'} to tomorrow`)
  }

  async function completeEveningShutdown() {
    await savePlan.mutateAsync({
      evening_completed_at: new Date().toISOString(),
      reflection_note: reflection.trim() || null,
    })
    hapticSuccess()
    setMode('none')
    toast.success('Day wrapped up — brain can switch off')
  }

  return (
    <div className="mb-5 space-y-3">
      {/* Compact Ritual Prompt Strip */}
      {mode === 'none' && (
        <div className="flex flex-wrap items-center gap-2">
          {!plan.morning_completed_at && candidates.length > 0 && (
            <button
              onClick={openMorningPlanner}
              className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-primary/10 border border-primary/25 text-primary hover:bg-primary/15 text-xs sm:text-sm font-medium transition-colors"
            >
              <Sunrise className="h-4 w-4 shrink-0" />
              <span>Plan My Day (60s · Pick Top 3)</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}

          {plan.morning_completed_at && (
            <button
              onClick={openMorningPlanner}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-accent/60 hover:bg-accent text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <Star className="h-3.5 w-3.5 text-amber-500" />
              Edit Top 3
            </button>
          )}

          {!plan.evening_completed_at && (isEveningWindow || todayTasks.length > 0) && (
            <button
              onClick={openEveningShutdown}
              className={cn(
                'flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs sm:text-sm font-medium transition-colors',
                isEveningWindow
                  ? 'bg-indigo-500/15 border border-indigo-500/30 text-indigo-400 hover:bg-indigo-500/20'
                  : 'bg-accent/60 text-muted-foreground hover:text-foreground hover:bg-accent'
              )}
            >
              <Moon className="h-3.5 w-3.5 shrink-0" />
              <span>Evening Shutdown</span>
            </button>
          )}

          {plan.evening_completed_at && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 text-emerald-500 text-xs">
              <Check className="h-3.5 w-3.5" /> Shutdown complete
            </span>
          )}
        </div>
      )}

      {/* Pinned Top 3 Strip */}
      {mode === 'none' && pinnedTopTasks.length > 0 && (
        <div className="bg-card border border-primary/25 rounded-xl overflow-hidden">
          <button
            onClick={() => setTopExpanded((e) => !e)}
            className="w-full flex items-center justify-between px-4 py-2.5 bg-primary/5 hover:bg-primary/10 transition-colors"
          >
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" />
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                Today&apos;s Top {pinnedTopTasks.length}
              </span>
            </div>
            {topExpanded ? (
              <ChevronUp className="h-4 w-4 text-muted-foreground" />
            ) : (
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            )}
          </button>

          {topExpanded && (
            <div className="divide-y divide-border">
              {pinnedTopTasks.map((task) => (
                <div
                  key={task.id}
                  onClick={() => selectTask(task.id)}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent/40 cursor-pointer transition-colors"
                >
                  <TaskCheckbox
                    isCompleted={!!task.is_completed}
                    priority={task.priority || 0}
                    onToggle={() => completeTask.mutate({ id: task.id, isCompleted: !task.is_completed })}
                  />
                  <span className="text-sm font-medium text-foreground flex-1 truncate">
                    {task.title}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      startTaskFocus(task.id, task.title)
                      router.push('/app/focus')
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded-md bg-primary/10 text-primary hover:bg-primary/20 text-xs font-medium shrink-0 transition-colors"
                    title="Start Pomodoro on this priority"
                  >
                    <Timer className="h-3 w-3" /> Focus
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Morning 60-Second Planning Panel */}
      {mode === 'morning' && (
        <div className="bg-card border border-primary/30 rounded-xl p-4 shadow-lg space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                <Sunrise className="h-4 w-4 text-amber-500" />
                Pick up to 3 outcomes that make today a win
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Committing to 3 priorities cuts decision fatigue and keeps your Today list calm.
              </p>
            </div>
            <span className="text-xs font-mono text-primary shrink-0">
              {selectedTopIds.length}/3
            </span>
          </div>

          <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
            {candidates.length === 0 ? (
              <p className="text-xs text-muted-foreground py-4 text-center">
                Add a few tasks first, then pick your Top 3.
              </p>
            ) : (
              candidates.map((task) => {
                const picked = selectedTopIds.includes(task.id)
                const badge = priorityToBadge(task.priority)
                return (
                  <button
                    key={task.id}
                    type="button"
                    onClick={() => togglePick(task.id)}
                    className={cn(
                      'w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-left text-sm border transition-colors',
                      picked
                        ? 'bg-primary/10 border-primary/40 text-foreground'
                        : 'bg-accent/30 border-transparent hover:bg-accent/60 text-foreground'
                    )}
                  >
                    <span
                      className={cn(
                        'w-4 h-4 rounded-full flex items-center justify-center border shrink-0',
                        picked
                          ? 'bg-primary border-primary text-white'
                          : 'border-muted-foreground/50'
                      )}
                    >
                      {picked && <Check className="h-3 w-3" strokeWidth={3} />}
                    </span>
                    <span className="flex-1 truncate">{task.title}</span>
                    {!task.due_date && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-accent text-muted-foreground">
                        Inbox → Today
                      </span>
                    )}
                    {badge && (
                      <span className={cn('text-xs font-medium', PRIORITY_COLORS[task.priority || 0])}>
                        {badge}
                      </span>
                    )}
                  </button>
                )
              })
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              onClick={() => setMode('none')}
              className="px-3 py-1.5 text-xs rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={commitMorningPlan}
              disabled={savePlan.isPending}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              Lock in Top {selectedTopIds.length || 'Plan'}
            </button>
          </div>
        </div>
      )}

      {/* Evening Shutdown Ritual Panel */}
      {mode === 'evening' && (
        <div className="bg-card border border-indigo-500/30 rounded-xl p-4 shadow-lg space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold flex items-center gap-2 text-foreground">
                <Moon className="h-4 w-4 text-indigo-400" />
                Evening Shutdown
              </h2>
              <p className="text-xs text-muted-foreground mt-0.5">
                Move unfinished tasks to tomorrow so your mind stops rehearsing them tonight.
              </p>
            </div>
            {todayTasks.length > 0 && (
              <button
                onClick={rolloverAllToTomorrow}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-500/15 text-indigo-400 hover:bg-indigo-500/25 text-xs font-medium shrink-0 transition-colors"
              >
                <CalendarArrowUp className="h-3.5 w-3.5" />
                Move all ({todayTasks.length}) to Tomorrow
              </button>
            )}
          </div>

          {todayTasks.length === 0 ? (
            <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/20 px-3 py-2.5 text-xs text-emerald-500">
              Zero open tasks left for today. Clean slate for tomorrow.
            </div>
          ) : (
            <div className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
              {todayTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-accent/40 text-sm"
                >
                  <span className="truncate flex-1">{task.title}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      onClick={() => completeTask.mutate({ id: task.id, isCompleted: true })}
                      className="px-2 py-1 text-[11px] rounded bg-emerald-600/15 text-emerald-500 hover:bg-emerald-600/25"
                    >
                      Done
                    </button>
                    <button
                      onClick={() =>
                        updateTask.mutate({
                          id: task.id,
                          due_date: addDaysLocal(new Date(), 1),
                          snooze_until: null,
                        })
                      }
                      className="px-2 py-1 text-[11px] rounded bg-accent hover:bg-accent/80 text-foreground"
                    >
                      Tomorrow
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div>
            <label className="block text-xs text-muted-foreground mb-1">
              Optional 1-line note for tomorrow morning
            </label>
            <input
              value={reflection}
              onChange={(e) => setReflection(e.target.value)}
              placeholder="e.g. Start right away on the API bug before checking email"
              className="w-full bg-accent border border-border rounded-lg px-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
            <button
              onClick={() => setMode('none')}
              className="px-3 py-1.5 text-xs rounded-lg text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
            >
              Close
            </button>
            <button
              onClick={completeEveningShutdown}
              disabled={savePlan.isPending}
              className="px-3.5 py-1.5 text-xs font-medium rounded-lg bg-indigo-600 text-white hover:bg-indigo-500 transition-colors"
            >
              Finish Day
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
