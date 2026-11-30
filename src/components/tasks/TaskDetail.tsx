'use client'

import { useState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import {
  useUpdateTask,
  useDeleteTask,
  useCompleteTask,
  useSubtasks,
  useCreateTask,
  useTaskLabels,
  useToggleTaskLabel,
  useSnoozeTask,
} from '@/hooks/useTasks'
import { useProjects } from '@/hooks/useProjects'
import { useLabels } from '@/hooks/useLabels'
import { useAuth } from '@/hooks/useAuth'
import { useTimerStore } from '@/stores/timer-store'
import { cn, PRIORITY_COLORS, PRIORITY_OPTIONS } from '@/lib/utils'
import { TaskCheckbox } from './TaskCheckbox'
import {
  X,
  Trash2,
  CalendarIcon,
  Clock,
  Flag,
  Hash,
  Tag,
  Bell,
  BellOff,
  Plus,
  AlignLeft,
  Timer,
  Check,
} from 'lucide-react'
import { RecurrencePicker } from './RecurrencePicker'
import type { Task } from '@/types/database'

interface TaskDetailProps {
  taskId: string
  onClose: () => void
}

const supabase = createClient()

export function TaskDetail({ taskId, onClose }: TaskDetailProps) {
  const [task, setTask] = useState<Task | null>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [subtaskInput, setSubtaskInput] = useState('')

  const router = useRouter()
  const updateTask = useUpdateTask()
  const deleteTask = useDeleteTask()
  const completeTask = useCompleteTask()
  const createTask = useCreateTask()
  const snoozeTask = useSnoozeTask()
  const toggleTaskLabel = useToggleTaskLabel()
  const startTaskFocus = useTimerStore((s) => s.startTaskFocus)

  const { data: projects } = useProjects()
  const { data: allLabels = [] } = useLabels()
  const { data: assignedLabels = [] } = useTaskLabels(taskId)
  const { data: subtasks } = useSubtasks(taskId)
  const { user } = useAuth()

  useEffect(() => {
    let active = true
    async function fetchTask() {
      const { data } = await supabase.from('tasks').select('*').eq('id', taskId).single()
      const taskData = data as Task | null
      if (active && taskData) {
        setTask(taskData)
        setTitle(taskData.title)
        setDescription(taskData.description || '')
      }
    }
    fetchTask()
    return () => {
      active = false
    }
  }, [taskId])

  function saveField<K extends keyof Task>(field: K, value: Task[K]) {
    updateTask.mutate({ id: taskId, [field]: value })
    setTask((prev) => (prev ? { ...prev, [field]: value } : null))
  }

  async function addSubtask() {
    if (!subtaskInput.trim() || !user) return
    await createTask.mutateAsync({
      title: subtaskInput.trim(),
      user_id: user.id,
      parent_id: taskId,
      project_id: task?.project_id || null,
    })
    setSubtaskInput('')
  }

  const assignedLabelIds = new Set(assignedLabels.map((l) => l.id))
  const isSnoozed = Boolean(task?.snooze_until && new Date(task.snooze_until) > new Date())

  const containerClasses =
    'fixed inset-0 z-50 md:static md:inset-auto md:z-auto w-full md:w-96 border-l border-border bg-card flex flex-col h-full overflow-hidden shrink-0'

  if (!task) {
    return (
      <div className={`${containerClasses} items-center justify-center`}>
        <div className="animate-pulse text-muted-foreground text-sm">Loading...</div>
      </div>
    )
  }

  return (
    <div
      className={containerClasses}
      style={{
        paddingTop: 'var(--safe-area-top)',
        paddingBottom: 'var(--safe-area-bottom)',
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border">
        <div className="flex items-center gap-2">
          <TaskCheckbox
            isCompleted={!!task.is_completed}
            priority={task.priority || 0}
            onToggle={() => {
              completeTask.mutate({ id: taskId, isCompleted: !task.is_completed })
              setTask((prev) => (prev ? { ...prev, is_completed: !prev.is_completed } : null))
            }}
          />
          <span className="text-xs text-muted-foreground">
            {task.is_completed ? 'Completed' : 'Active'}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {!task.is_completed && (
            <button
              onClick={() => {
                startTaskFocus(task.id, task.title)
                onClose()
                router.push('/app/focus')
              }}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium rounded-md bg-primary/10 text-primary hover:bg-primary/20 transition-colors"
              title="Start Pomodoro on this task"
            >
              <Timer className="h-3.5 w-3.5" /> Focus
            </button>
          )}
          <button
            onClick={() => {
              deleteTask.mutate(taskId)
              onClose()
            }}
            className="p-1.5 hover:bg-accent rounded text-muted-foreground hover:text-red-500 transition-colors"
            aria-label="Delete task"
          >
            <Trash2 className="h-4 w-4" />
          </button>
          <button
            onClick={onClose}
            className="p-1.5 hover:bg-accent rounded text-muted-foreground hover:text-foreground"
            aria-label="Close detail panel"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Title */}
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => {
            if (title.trim() && title !== task.title) saveField('title', title.trim())
          }}
          className="w-full text-lg font-medium bg-transparent focus:outline-none text-foreground"
        />

        {/* Description */}
        <div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground mb-1">
            <AlignLeft className="h-3 w-3" /> Description
          </label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onBlur={() => {
              if (description !== (task.description || '')) {
                saveField('description', description || null)
              }
            }}
            rows={3}
            placeholder="Add description..."
            className="w-full text-sm bg-accent/40 rounded-md px-3 py-2 focus:outline-none focus:ring-1 focus:ring-primary/50 resize-none text-foreground placeholder:text-muted-foreground"
          />
        </div>

        {/* Due Date & Time */}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
              <label className="text-xs text-muted-foreground block">Due date</label>
              <input
                type="date"
                value={task.due_date || ''}
                onChange={(e) => saveField('due_date', e.target.value || null)}
                className="w-full text-sm bg-transparent focus:outline-none"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-0">
              <label className="text-xs text-muted-foreground block">Due time</label>
              <input
                type="time"
                value={task.due_time?.slice(0, 5) || ''}
                onChange={(e) => saveField('due_time', e.target.value || null)}
                className="w-full text-sm bg-transparent focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Recurrence */}
        <RecurrencePicker
          value={task.recurrence_rule || null}
          recurrenceType={task.recurrence_type || null}
          onChange={(rule, type) => {
            saveField('recurrence_rule', rule)
            saveField('recurrence_type', type)
          }}
        />

        {/* Todoist-style Priority */}
        <div className="flex items-start gap-3">
          <Flag className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <div className="flex-1">
            <label className="text-xs text-muted-foreground">Priority</label>
            <div className="flex flex-wrap gap-1 mt-1">
              {PRIORITY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => saveField('priority', opt.value)}
                  className={cn(
                    'px-2.5 py-1 rounded text-xs font-medium transition-colors border',
                    (task.priority ?? 0) === opt.value
                      ? `${PRIORITY_COLORS[opt.value]} bg-accent border-primary/40`
                      : 'text-muted-foreground border-transparent hover:bg-accent'
                  )}
                >
                  {opt.code}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Project */}
        <div className="flex items-center gap-3">
          <Hash className="h-4 w-4 text-muted-foreground shrink-0" />
          <div className="flex-1">
            <label className="text-xs text-muted-foreground">Project</label>
            <select
              value={task.project_id || ''}
              onChange={(e) => saveField('project_id', e.target.value || null)}
              className="w-full text-sm bg-accent/50 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary/50 mt-0.5 [&>option]:bg-card [&>option]:text-foreground"
            >
              <option value="">Inbox</option>
              {projects?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Labels */}
        <div className="flex items-start gap-3">
          <Tag className="h-4 w-4 text-muted-foreground shrink-0 mt-1" />
          <div className="flex-1">
            <label className="text-xs text-muted-foreground block mb-1.5">Labels</label>
            {allLabels.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                No labels yet. Type <code className="bg-accent px-1 rounded">@label</code> in Quick Add or create one in the sidebar.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {allLabels.map((label) => {
                  const assigned = assignedLabelIds.has(label.id)
                  return (
                    <button
                      key={label.id}
                      type="button"
                      onClick={() =>
                        toggleTaskLabel.mutate({
                          taskId,
                          labelId: label.id,
                          assigned,
                        })
                      }
                      className={cn(
                        'inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border transition-colors',
                        assigned
                          ? 'bg-primary/15 border-primary/40 text-foreground font-medium'
                          : 'bg-accent/40 border-border text-muted-foreground hover:text-foreground'
                      )}
                    >
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: label.color || '#6366f1' }}
                      />
                      <span>{label.name}</span>
                      {assigned && <Check className="h-3 w-3 text-primary" />}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Smart Persistent Nag */}
        <div className="space-y-2.5 pt-1 border-t border-border">
          <div className="flex items-center gap-3">
            {task.nag_enabled ? (
              <Bell className="h-4 w-4 text-orange-500 shrink-0" />
            ) : (
              <BellOff className="h-4 w-4 text-muted-foreground shrink-0" />
            )}
            <div className="flex-1 flex items-center justify-between">
              <div>
                <label className="text-sm font-medium">Smart Persistent Nag</label>
                <p className="text-xs text-muted-foreground">
                  {task.nag_enabled
                    ? `Repeats every ${
                        (task.nag_interval || 60) >= 60
                          ? `${(task.nag_interval || 60) / 60}m`
                          : `${task.nag_interval || 60}s`
                      } until done`
                    : 'Off'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const next = !task.nag_enabled
                  saveField('nag_enabled', next)
                  if (next) saveField('snooze_until', null)
                }}
                className={cn(
                  'w-10 h-5 rounded-full transition-colors relative',
                  task.nag_enabled ? 'bg-orange-500' : 'bg-border'
                )}
              >
                <div
                  className={cn(
                    'w-4 h-4 rounded-full bg-white absolute top-0.5 transition-transform',
                    task.nag_enabled ? 'translate-x-5' : 'translate-x-0.5'
                  )}
                />
              </button>
            </div>
          </div>

          {task.nag_enabled && (
            <div className="ml-7 space-y-2">
              <div>
                <label className="text-xs text-muted-foreground">Nag interval</label>
                <select
                  value={task.nag_interval || 60}
                  onChange={(e) => saveField('nag_interval', parseInt(e.target.value, 10))}
                  className="w-full text-sm bg-accent/50 rounded-md px-2 py-1.5 focus:outline-none focus:ring-1 focus:ring-primary/50 mt-0.5 [&>option]:bg-card [&>option]:text-foreground"
                >
                  <option value={30}>Every 30 seconds</option>
                  <option value={60}>Every 1 minute</option>
                  <option value={120}>Every 2 minutes</option>
                  <option value={300}>Every 5 minutes</option>
                  <option value={600}>Every 10 minutes</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-muted-foreground mr-1">Snooze:</span>
                {[15, 30, 60].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      snoozeTask.mutate({ id: taskId, minutes: mins })
                      setTask((prev) =>
                        prev
                          ? { ...prev, snooze_until: new Date(Date.now() + mins * 60_000).toISOString() }
                          : null
                      )
                    }}
                    className="px-2 py-1 text-xs rounded bg-accent hover:bg-accent/80 text-foreground transition-colors"
                  >
                    {mins === 60 ? '1h' : `${mins}m`}
                  </button>
                ))}
                {isSnoozed && (
                  <button
                    type="button"
                    onClick={() => saveField('snooze_until', null)}
                    className="px-2 py-1 text-xs rounded bg-orange-500/15 text-orange-500 hover:bg-orange-500/25 transition-colors"
                  >
                    Clear snooze
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Duration */}
        <div className="flex items-center gap-3">
          <Timer className="h-4 w-4 text-muted-foreground shrink-0" />
          <div className="flex-1">
            <label className="text-xs text-muted-foreground">Duration (minutes)</label>
            <input
              type="number"
              min={0}
              value={task.duration_minutes || ''}
              onChange={(e) =>
                saveField('duration_minutes', e.target.value ? parseInt(e.target.value, 10) : null)
              }
              placeholder="Estimate"
              className="w-full text-sm bg-transparent focus:outline-none mt-0.5"
            />
          </div>
        </div>

        {/* Subtasks */}
        <div className="pt-1 border-t border-border">
          <label className="text-xs text-muted-foreground mb-2 block">Subtasks</label>
          <div className="space-y-1.5">
            {subtasks?.map((sub) => (
              <div key={sub.id} className="flex items-center gap-2 pl-1">
                <TaskCheckbox
                  isCompleted={!!sub.is_completed}
                  priority={0}
                  onToggle={() =>
                    completeTask.mutate({ id: sub.id, isCompleted: !sub.is_completed })
                  }
                />
                <span className={cn('text-sm', sub.is_completed && 'line-through text-muted-foreground')}>
                  {sub.title}
                </span>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 mt-2">
            <Plus className="h-4 w-4 text-muted-foreground" />
            <input
              value={subtaskInput}
              onChange={(e) => setSubtaskInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') addSubtask()
              }}
              placeholder="Add subtask..."
              className="flex-1 text-sm bg-transparent focus:outline-none placeholder:text-muted-foreground"
            />
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="px-4 py-2 border-t border-border text-xs text-muted-foreground">
        Created {task.created_at ? new Date(task.created_at).toLocaleDateString() : 'recently'}
      </div>
    </div>
  )
}
