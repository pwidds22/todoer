'use client'

import {
  cn,
  formatDueDate,
  isOverdue,
  PRIORITY_COLORS,
  priorityToBadge,
  addDaysLocal,
} from '@/lib/utils'
import { describeRRule } from '@/lib/recurrence'
import { TaskCheckbox } from './TaskCheckbox'
import { useCompleteTask, useSnoozeTask, useUpdateTask } from '@/hooks/useTasks'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useUIStore } from '@/stores/ui-store'
import { useTimerStore } from '@/stores/timer-store'
import { useRouter } from 'next/navigation'
import type { Task, Project } from '@/types/database'
import {
  Bell,
  CalendarIcon,
  Hash,
  Repeat,
  GripVertical,
  Timer,
  Check,
  Clock,
} from 'lucide-react'
import { forwardRef, useRef, useState } from 'react'

interface TaskItemProps {
  task: Task & { project?: Project | null }
  selectable?: boolean
  selected?: boolean
  onToggleSelect?: () => void
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>
  style?: React.CSSProperties
}

const SWIPE_THRESHOLD = 72

export const TaskItem = forwardRef<HTMLDivElement, TaskItemProps>(function TaskItem(
  { task, selectable, selected, onToggleSelect, dragHandleProps, style },
  ref
) {
  const completeTask = useCompleteTask()
  const snoozeTask = useSnoozeTask()
  const updateTask = useUpdateTask()
  const { settings } = useUserSettings()
  const { selectTask } = useUIStore()
  const startTaskFocus = useTimerStore((s) => s.startTaskFocus)
  const router = useRouter()

  const overdue = isOverdue(task.due_date, task.due_time)
  const dueDateStr = formatDueDate(task.due_date, task.due_time, settings.time_format)
  const priorityBadge = priorityToBadge(task.priority)
  const isSnoozed = Boolean(task.snooze_until && new Date(task.snooze_until) > new Date())

  // Touch swipe state (mobile: swipe right -> complete, swipe left -> snooze/tomorrow)
  const [swipeX, setSwipeX] = useState(0)
  const touchStartRef = useRef<{ x: number; y: number; locked: 'h' | 'v' | null } | null>(null)
  const didSwipeRef = useRef(false)

  function handleTouchStart(e: React.TouchEvent) {
    if (e.touches.length !== 1) return
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      locked: null,
    }
    didSwipeRef.current = false
  }

  function handleTouchMove(e: React.TouchEvent) {
    const start = touchStartRef.current
    if (!start || e.touches.length !== 1) return
    const dx = e.touches[0].clientX - start.x
    const dy = e.touches[0].clientY - start.y

    if (!start.locked) {
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        start.locked = 'h'
      } else if (Math.abs(dy) > 12) {
        start.locked = 'v'
      }
    }

    if (start.locked === 'h') {
      const clamped = Math.max(-110, Math.min(110, dx))
      setSwipeX(clamped)
      if (Math.abs(clamped) > 20) didSwipeRef.current = true
    }
  }

  function handleTouchEnd() {
    if (swipeX >= SWIPE_THRESHOLD) {
      completeTask.mutate({ id: task.id, isCompleted: !task.is_completed })
    } else if (swipeX <= -SWIPE_THRESHOLD) {
      if (task.nag_enabled || task.due_time) {
        snoozeTask.mutate({ id: task.id, minutes: 15 })
      } else {
        updateTask.mutate({ id: task.id, due_date: addDaysLocal(new Date(), 1) })
      }
    }
    setSwipeX(0)
    touchStartRef.current = null
  }

  function handleClick(e: React.MouseEvent) {
    if (didSwipeRef.current) {
      didSwipeRef.current = false
      return
    }
    if (e.shiftKey && selectable && onToggleSelect) {
      e.preventDefault()
      onToggleSelect()
      return
    }
    selectTask(task.id)
  }

  return (
    <div ref={ref} style={style} className="relative overflow-hidden rounded-md">
      {/* Swipe reveal backgrounds */}
      {swipeX > 0 && (
        <div className="absolute inset-0 bg-emerald-600/20 flex items-center pl-4 text-emerald-500 text-xs font-medium gap-1.5 pointer-events-none">
          <Check className="h-4 w-4" />
          <span>{task.is_completed ? 'Reopen' : 'Complete'}</span>
        </div>
      )}
      {swipeX < 0 && (
        <div className="absolute inset-0 bg-amber-500/20 flex items-center justify-end pr-4 text-amber-500 text-xs font-medium gap-1.5 pointer-events-none">
          <span>{task.nag_enabled || task.due_time ? 'Snooze 15m' : 'Tomorrow'}</span>
          <Clock className="h-4 w-4" />
        </div>
      )}

      <div
        onClick={handleClick}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: swipeX !== 0 ? `translateX(${swipeX}px)` : undefined,
          transition: swipeX === 0 ? 'transform 0.18s ease-out' : undefined,
        }}
        className={cn(
          'group relative bg-background flex items-start gap-2 px-3 py-2.5 rounded-md cursor-pointer transition-colors hover:bg-accent/50',
          task.is_completed && 'opacity-50',
          selected && 'bg-primary/10 ring-1 ring-primary/30'
        )}
      >
        {dragHandleProps && (
          <div
            {...dragHandleProps}
            onClick={(e) => e.stopPropagation()}
            className="hidden sm:block pt-1 cursor-grab active:cursor-grabbing opacity-0 group-hover:opacity-100 transition-opacity touch-none"
          >
            <GripVertical className="h-3.5 w-3.5 text-muted-foreground" />
          </div>
        )}

        <div className="pt-0.5">
          <TaskCheckbox
            isCompleted={!!task.is_completed}
            priority={task.priority || 0}
            onToggle={() => completeTask.mutate({ id: task.id, isCompleted: !task.is_completed })}
          />
        </div>

        <div className="flex-1 min-w-0">
          <p
            className={cn(
              'text-sm leading-tight',
              task.is_completed && 'line-through text-muted-foreground'
            )}
          >
            {task.title}
          </p>

          <div className="flex items-center gap-2 mt-1 flex-wrap">
            {dueDateStr && (
              <span
                className={cn(
                  'flex items-center gap-1 text-xs',
                  overdue ? 'text-red-500' : 'text-muted-foreground'
                )}
              >
                <CalendarIcon className="h-3 w-3" />
                {dueDateStr}
              </span>
            )}

            {task.project && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Hash className="h-3 w-3" style={{ color: task.project.color || undefined }} />
                {task.project.name}
              </span>
            )}

            {task.nag_enabled && (
              <span
                className={cn(
                  'flex items-center gap-1 text-xs',
                  isSnoozed ? 'text-muted-foreground' : 'text-orange-500'
                )}
              >
                <Bell className="h-3 w-3" />
                {isSnoozed ? 'Snoozed' : 'Nag'}
              </span>
            )}

            {task.recurrence_rule && (
              <span className="flex items-center gap-1 text-xs text-blue-500">
                <Repeat className="h-3 w-3" />
                {describeRRule(task.recurrence_rule)}
              </span>
            )}

            {priorityBadge && (
              <span className={cn('text-xs font-medium', PRIORITY_COLORS[task.priority || 0])}>
                {priorityBadge}
              </span>
            )}
          </div>
        </div>

        {/* Quick Focus trigger */}
        {!task.is_completed && (
          <button
            onClick={(e) => {
              e.stopPropagation()
              startTaskFocus(task.id, task.title)
              router.push('/app/focus')
            }}
            className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100 p-1.5 rounded-md text-muted-foreground hover:text-primary hover:bg-primary/10 transition-all shrink-0"
            title="Start Pomodoro on this task"
            aria-label={`Focus on ${task.title}`}
          >
            <Timer className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  )
})
