'use client'

import { useState, useMemo, useCallback } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Circle, CheckCircle2 } from 'lucide-react'
import {
  startOfMonth,
  endOfMonth,
  eachDayOfInterval,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  addMonths,
  subMonths,
  startOfWeek,
  endOfWeek,
} from 'date-fns'
import { useTasks, useCompleteTask } from '@/hooks/useTasks'
import { useUserSettings } from '@/hooks/useUserSettings'
import { useUIStore } from '@/stores/ui-store'
import { cn, PRIORITY_COLORS, PRIORITY_DOT_BG, formatTimeDisplay } from '@/lib/utils'
import type { Task, Project } from '@/types/database'

const SUNDAY_FIRST = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONDAY_FIRST = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const MAX_VISIBLE_TASKS = 3

type TaskWithProject = Task & { project?: Project | null }

export default function CalendarPage() {
  const [currentMonth, setCurrentMonth] = useState(new Date())
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)
  const { settings } = useUserSettings()

  const weekStartsOn = settings.start_of_week === 1 ? 1 : 0
  const dayNames = weekStartsOn === 1 ? MONDAY_FIRST : SUNDAY_FIRST

  const monthStart = startOfMonth(currentMonth)
  const monthEnd = endOfMonth(currentMonth)
  const calendarStart = startOfWeek(monthStart, { weekStartsOn })
  const calendarEnd = endOfWeek(monthEnd, { weekStartsOn })

  const { data: tasks, isLoading } = useTasks({
    dueDateRange: {
      from: format(calendarStart, 'yyyy-MM-dd'),
      to: format(calendarEnd, 'yyyy-MM-dd'),
    },
  })

  const tasksByDate = useMemo(() => {
    const map: Record<string, TaskWithProject[]> = {}
    if (!tasks) return map
    for (const task of tasks) {
      if (!task.due_date) continue
      const key = task.due_date
      if (!map[key]) map[key] = []
      map[key].push(task)
    }
    return map
  }, [tasks])

  const calendarDays = useMemo(
    () => eachDayOfInterval({ start: calendarStart, end: calendarEnd }),
    [calendarStart.getTime(), calendarEnd.getTime()]
  )

  const goToPrevMonth = useCallback(() => setCurrentMonth((prev) => subMonths(prev, 1)), [])
  const goToNextMonth = useCallback(() => setCurrentMonth((prev) => addMonths(prev, 1)), [])
  const goToToday = useCallback(() => {
    setCurrentMonth(new Date())
    setSelectedDate(new Date())
  }, [])

  const selectedDateStr = selectedDate ? format(selectedDate, 'yyyy-MM-dd') : null
  const selectedDayTasks = selectedDateStr ? tasksByDate[selectedDateStr] || [] : []
  const totalTasksWithDates = tasks?.filter((t) => t.due_date).length || 0

  return (
    <div className="max-w-5xl mx-auto p-4 sm:p-6">
      <div className="mb-6">
        <div className="flex items-center gap-3 mb-1">
          <CalendarDays className="h-6 w-6 text-blue-500" />
          <h1 className="text-2xl font-bold">Calendar</h1>
        </div>
        <p className="text-sm text-muted-foreground ml-9">
          {totalTasksWithDates} task{totalTasksWithDates !== 1 ? 's' : ''} scheduled
        </p>
      </div>

      <div className="bg-card border border-border rounded-lg overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <button
              onClick={goToPrevMonth}
              className="p-1.5 rounded-md hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground"
              aria-label="Previous month"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              onClick={goToNextMonth}
              className="p-1.5 rounded-md hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground"
              aria-label="Next month"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
            <h2 className="text-lg font-semibold ml-2">{format(currentMonth, 'MMMM yyyy')}</h2>
          </div>
          <button
            onClick={goToToday}
            className="px-3 py-1.5 text-sm font-medium rounded-md border border-border hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground"
          >
            Today
          </button>
        </div>

        <div className="grid grid-cols-7 border-b border-border">
          {dayNames.map((day) => (
            <div
              key={day}
              className="px-1 sm:px-2 py-2 text-center text-xs font-medium text-muted-foreground uppercase tracking-wider"
            >
              <span className="hidden sm:inline">{day}</span>
              <span className="sm:hidden">{day.charAt(0)}</span>
            </div>
          ))}
        </div>

        {isLoading ? (
          <div className="grid grid-cols-7">
            {Array.from({ length: 35 }).map((_, i) => (
              <div
                key={i}
                className="min-h-[80px] sm:min-h-[100px] border-b border-r border-border p-1 sm:p-2"
              >
                <div className="h-4 w-6 bg-accent/30 rounded animate-pulse mb-1" />
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-7">
            {calendarDays.map((day) => {
              const dateStr = format(day, 'yyyy-MM-dd')
              const dayTasks = tasksByDate[dateStr] || []
              const inCurrentMonth = isSameMonth(day, currentMonth)
              const today = isToday(day)
              const isSelected = selectedDate ? isSameDay(day, selectedDate) : false
              const overflowCount = Math.max(0, dayTasks.length - MAX_VISIBLE_TASKS)
              const visibleTasks = dayTasks.slice(0, MAX_VISIBLE_TASKS)

              return (
                <button
                  key={dateStr}
                  onClick={() => setSelectedDate(day)}
                  className={cn(
                    'min-h-[72px] sm:min-h-[100px] border-b border-r border-border p-1 sm:p-2 text-left transition-colors cursor-pointer',
                    'hover:bg-accent/30',
                    !inCurrentMonth && 'bg-accent/5',
                    isSelected && 'bg-accent/40 ring-1 ring-inset ring-blue-500/50'
                  )}
                >
                  <div className="flex items-center justify-between mb-0.5 sm:mb-1">
                    <span
                      className={cn(
                        'inline-flex items-center justify-center text-xs sm:text-sm font-medium',
                        'h-6 w-6 sm:h-7 sm:w-7 rounded-full',
                        today && 'bg-blue-500 text-white',
                        !today && inCurrentMonth && 'text-foreground',
                        !today && !inCurrentMonth && 'text-muted-foreground/50'
                      )}
                    >
                      {format(day, 'd')}
                    </span>
                    {dayTasks.length > 0 && (
                      <span className="text-[10px] text-muted-foreground hidden sm:inline">
                        {dayTasks.length}
                      </span>
                    )}
                  </div>

                  <div className="space-y-0.5">
                    {visibleTasks.map((task) => (
                      <div key={task.id} className="hidden sm:flex items-center gap-1">
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full shrink-0',
                            PRIORITY_DOT_BG[task.priority ?? 0]
                          )}
                        />
                        <span
                          className={cn(
                            'text-[11px] leading-tight truncate',
                            task.is_completed
                              ? 'line-through text-muted-foreground/60'
                              : inCurrentMonth
                                ? 'text-foreground/80'
                                : 'text-muted-foreground/50'
                          )}
                        >
                          {task.title}
                        </span>
                      </div>
                    ))}

                    {overflowCount > 0 && (
                      <span className="hidden sm:block text-[10px] text-muted-foreground pl-3">
                        +{overflowCount} more
                      </span>
                    )}

                    {dayTasks.length > 0 && (
                      <div className="flex sm:hidden gap-0.5 flex-wrap mt-0.5">
                        {dayTasks.slice(0, 5).map((task) => (
                          <span
                            key={task.id}
                            className={cn(
                              'h-1.5 w-1.5 rounded-full',
                              PRIORITY_DOT_BG[task.priority ?? 0]
                            )}
                          />
                        ))}
                        {dayTasks.length > 5 && (
                          <span className="text-[9px] text-muted-foreground">
                            +{dayTasks.length - 5}
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        )}
      </div>

      {selectedDate && (
        <SelectedDayPanel
          date={selectedDate}
          tasks={selectedDayTasks}
          timeFormat={settings.time_format}
          onClearSelection={() => setSelectedDate(null)}
        />
      )}

      {!isLoading && totalTasksWithDates === 0 && !selectedDate && (
        <div className="mt-6 text-center py-12 bg-card border border-border rounded-lg">
          <CalendarDays className="h-10 w-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground text-sm">
            No tasks with due dates yet. Add due dates to your tasks to see them here.
          </p>
        </div>
      )}
    </div>
  )
}

function SelectedDayPanel({
  date,
  tasks,
  timeFormat,
  onClearSelection,
}: {
  date: Date
  tasks: TaskWithProject[]
  timeFormat: '12h' | '24h'
  onClearSelection: () => void
}) {
  const completeTask = useCompleteTask()
  const { selectTask } = useUIStore()
  const today = isToday(date)

  const incompleteTasks = tasks.filter((t) => !t.is_completed)
  const completedTasks = tasks.filter((t) => t.is_completed)

  return (
    <div className="mt-4 bg-card border border-border rounded-lg overflow-hidden">
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-border">
        <div>
          <h3 className="font-semibold text-sm">{format(date, 'EEEE, MMMM d, yyyy')}</h3>
          <p className="text-xs text-muted-foreground">
            {today ? 'Today · ' : ''}
            {tasks.length === 0
              ? 'No tasks'
              : `${incompleteTasks.length} task${incompleteTasks.length !== 1 ? 's' : ''}`}
            {completedTasks.length > 0 && ` · ${completedTasks.length} completed`}
          </p>
        </div>
        <button
          onClick={onClearSelection}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1 rounded hover:bg-accent/50"
        >
          Close
        </button>
      </div>

      {tasks.length === 0 ? (
        <div className="px-4 sm:px-5 py-8 text-center">
          <p className="text-sm text-muted-foreground">No tasks scheduled for this day.</p>
        </div>
      ) : (
        <div className="divide-y divide-border">
          {incompleteTasks.map((task) => (
            <DayPanelTaskItem
              key={task.id}
              task={task}
              timeFormat={timeFormat}
              onOpen={() => selectTask(task.id)}
              onToggle={() => completeTask.mutate({ id: task.id, isCompleted: true })}
            />
          ))}

          {completedTasks.length > 0 && (
            <div>
              <div className="px-4 sm:px-5 py-2 bg-accent/20">
                <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Completed ({completedTasks.length})
                </span>
              </div>
              {completedTasks.map((task) => (
                <DayPanelTaskItem
                  key={task.id}
                  task={task}
                  timeFormat={timeFormat}
                  onOpen={() => selectTask(task.id)}
                  onToggle={() => completeTask.mutate({ id: task.id, isCompleted: false })}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function DayPanelTaskItem({
  task,
  timeFormat,
  onOpen,
  onToggle,
}: {
  task: TaskWithProject
  timeFormat: '12h' | '24h'
  onOpen: () => void
  onToggle: () => void
}) {
  const priorityColor = PRIORITY_COLORS[task.priority ?? 0]
  const dotBg = PRIORITY_DOT_BG[task.priority ?? 0]

  return (
    <div
      onClick={onOpen}
      className="flex items-center gap-3 px-4 sm:px-5 py-2.5 hover:bg-accent/30 transition-colors cursor-pointer"
    >
      <button
        onClick={(e) => {
          e.stopPropagation()
          onToggle()
        }}
        className={cn('shrink-0 transition-colors', priorityColor)}
        aria-label={task.is_completed ? 'Mark as incomplete' : 'Mark as complete'}
      >
        {task.is_completed ? (
          <CheckCircle2 className="h-[18px] w-[18px]" />
        ) : (
          <Circle className="h-[18px] w-[18px]" />
        )}
      </button>

      <div className="flex-1 min-w-0">
        <p className={cn('text-sm', task.is_completed && 'line-through text-muted-foreground')}>
          {task.title}
        </p>
        <div className="flex items-center gap-2 mt-0.5">
          {task.due_time && (
            <span className="text-xs text-muted-foreground">
              {formatTimeDisplay(task.due_time, timeFormat)}
            </span>
          )}
          {task.project && (
            <span className="text-xs text-muted-foreground">
              <span
                className="inline-block h-2 w-2 rounded-sm mr-1"
                style={{ backgroundColor: task.project.color || '#6b7280' }}
              />
              {task.project.name}
            </span>
          )}
        </div>
      </div>

      <span className={cn('h-2 w-2 rounded-full shrink-0', dotBg)} />
    </div>
  )
}
