'use client'

import { createClient } from '@/lib/supabase/client'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Task, TaskInsert, TaskUpdate, Project, Label } from '@/types/database'
import { calculateNextDueDate, shiftDateByDelta } from '@/lib/recurrence'
import { addDaysLocal, getLocalDateString } from '@/lib/utils'
import { hapticLight, hapticSuccess } from '@/lib/native/haptics'
import { toast } from 'sonner'

const supabase = createClient()

export type TaskWithProject = Task & {
  project?: Project | null
  section?: { id: string; name: string } | null
  labels?: Label[]
}

export function useTasks(filters?: {
  projectId?: string
  labelId?: string
  isCompleted?: boolean
  dueDateRange?: { from: string; to: string }
  parentId?: string | null
  inbox?: boolean
}) {
  return useQuery({
    queryKey: ['tasks', filters],
    queryFn: async () => {
      let labelTaskIds: string[] | null = null
      if (filters?.labelId) {
        const { data: tlRows, error: tlError } = await supabase
          .from('task_labels')
          .select('task_id')
          .eq('label_id', filters.labelId)
        if (tlError) throw tlError
        labelTaskIds = (tlRows || []).map((r) => r.task_id)
        if (labelTaskIds.length === 0) return [] as TaskWithProject[]
      }

      let query = supabase
        .from('tasks')
        .select('*, project:projects(*), section:sections(*)')
        .eq('is_deleted', false)
        .is('parent_id', null)
        .order('position', { ascending: true })

      if (labelTaskIds) {
        query = query.in('id', labelTaskIds)
      }

      if (filters?.isCompleted !== undefined) {
        query = query.eq('is_completed', filters.isCompleted)
      }

      if (filters?.projectId) {
        query = query.eq('project_id', filters.projectId)
      }

      if (filters?.inbox) {
        query = query.is('project_id', null)
      }

      if (filters?.dueDateRange) {
        query = query
          .gte('due_date', filters.dueDateRange.from)
          .lte('due_date', filters.dueDateRange.to)
      }

      const { data, error } = await query
      if (error) throw error
      return (data || []) as TaskWithProject[]
    },
  })
}

export function useTasksByDate(date: string) {
  return useQuery({
    queryKey: ['tasks', 'date', date],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*, project:projects(*)')
        .eq('is_deleted', false)
        .eq('is_completed', false)
        .is('parent_id', null)
        .eq('due_date', date)
        .order('due_time', { ascending: true, nullsFirst: false })
        .order('priority', { ascending: false })
        .order('position', { ascending: true })

      if (error) throw error
      return (data || []) as TaskWithProject[]
    },
  })
}

export function useTodayTasks() {
  const today = getLocalDateString(new Date())
  return useQuery({
    queryKey: ['tasks', 'today', today],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*, project:projects(*)')
        .eq('is_deleted', false)
        .eq('is_completed', false)
        .is('parent_id', null)
        .lte('due_date', today)
        .order('due_date', { ascending: true })
        .order('due_time', { ascending: true, nullsFirst: false })
        .order('priority', { ascending: false })

      if (error) throw error
      return (data || []) as TaskWithProject[]
    },
  })
}

export function useUpcomingTasks() {
  const now = new Date()
  const today = getLocalDateString(now)
  const nextWeek = addDaysLocal(now, 7)
  return useQuery({
    queryKey: ['tasks', 'upcoming', today, nextWeek],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*, project:projects(*)')
        .eq('is_deleted', false)
        .eq('is_completed', false)
        .is('parent_id', null)
        .gte('due_date', today)
        .lte('due_date', nextWeek)
        .order('due_date', { ascending: true })
        .order('due_time', { ascending: true, nullsFirst: false })
        .order('priority', { ascending: false })

      if (error) throw error
      return (data || []) as TaskWithProject[]
    },
  })
}

export function useSubtasks(parentId: string) {
  return useQuery({
    queryKey: ['subtasks', parentId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('tasks')
        .select('*')
        .eq('parent_id', parentId)
        .eq('is_deleted', false)
        .order('position', { ascending: true })

      if (error) throw error
      return (data || []) as Task[]
    },
    enabled: !!parentId,
  })
}

export function useCreateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: TaskInsert & { labelIds?: string[] }) => {
      const { labelIds, ...task } = input
      const { data, error } = await supabase
        .from('tasks')
        .insert(task)
        .select()
        .single()

      if (error) throw error
      const created = data as Task

      if (labelIds && labelIds.length > 0) {
        const rows = labelIds.map((labelId) => ({
          task_id: created.id,
          label_id: labelId,
        }))
        await supabase.from('task_labels').insert(rows)
      }

      return created
    },
    onSuccess: () => {
      hapticLight()
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['subtasks'] })
      queryClient.invalidateQueries({ queryKey: ['task-labels'] })
    },
  })
}

export function useUpdateTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, ...updates }: TaskUpdate & { id: string }) => {
      const { data, error } = await supabase
        .from('tasks')
        .update({ ...updates, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error
      return data as Task
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['subtasks'] })
    },
  })
}

export function useSnoozeTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, minutes }: { id: string; minutes: number }) => {
      const snoozeUntil = new Date(Date.now() + minutes * 60_000).toISOString()
      const { data, error } = await supabase
        .from('tasks')
        .update({
          snooze_until: snoozeUntil,
          nag_count: 0,
          updated_at: new Date().toISOString(),
        })
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return { task: data as Task, minutes }
    },
    onSuccess: ({ task, minutes }) => {
      hapticLight()
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast(`Snoozed for ${minutes}m`, { description: task.title })
    },
  })
}

export function useDismissTaskNag() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const nowIso = new Date().toISOString()
      const { data, error } = await supabase
        .from('tasks')
        .update({
          nag_enabled: false,
          snooze_until: null,
          nag_dismissed_at: nowIso,
          updated_at: nowIso,
        })
        .eq('id', id)
        .select()
        .single()
      if (error) throw error
      return data as Task
    },
    onSuccess: (task) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      toast('Nag dismissed', { description: task.title })
    },
  })
}

export function useCompleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ id, isCompleted }: { id: string; isCompleted: boolean }) => {
      const { data, error } = await supabase
        .from('tasks')
        .update({
          is_completed: isCompleted,
          completed_at: isCompleted ? new Date().toISOString() : null,
          snooze_until: isCompleted ? null : undefined,
        })
        .eq('id', id)
        .select()
        .single()

      if (error) throw error

      const completedTask = data as Task
      let spawnedTaskId: string | null = null

      // If completing a recurring task, create the next occurrence and copy labels
      if (isCompleted && completedTask.recurrence_rule) {
        const nextDueDate = calculateNextDueDate(
          completedTask.recurrence_rule,
          completedTask.due_date,
          completedTask.recurrence_type
        )
        const nextStartDate = shiftDateByDelta(
          completedTask.start_date,
          completedTask.due_date,
          nextDueDate
        )

        const nextTask: TaskInsert = {
          user_id: completedTask.user_id,
          title: completedTask.title,
          description: completedTask.description,
          priority: completedTask.priority,
          project_id: completedTask.project_id,
          section_id: completedTask.section_id,
          parent_id: completedTask.parent_id,
          due_date: nextDueDate,
          due_time: completedTask.due_time,
          start_date: nextStartDate,
          start_time: completedTask.start_time,
          duration_minutes: completedTask.duration_minutes,
          recurrence_rule: completedTask.recurrence_rule,
          recurrence_type: completedTask.recurrence_type,
          nag_enabled: completedTask.nag_enabled,
          nag_interval: completedTask.nag_interval,
          reminder_enabled: completedTask.reminder_enabled,
          position: completedTask.position,
          is_completed: false,
          completed_at: null,
          is_deleted: false,
          last_nag_at: null,
          snooze_until: null,
        }

        const { data: inserted, error: insertError } = await supabase
          .from('tasks')
          .insert(nextTask)
          .select('id')
          .single()

        if (insertError) throw insertError
        spawnedTaskId = inserted?.id ?? null

        if (spawnedTaskId) {
          const { data: existingLabels } = await supabase
            .from('task_labels')
            .select('label_id')
            .eq('task_id', completedTask.id)

          if (existingLabels && existingLabels.length > 0) {
            await supabase.from('task_labels').insert(
              existingLabels.map((l) => ({
                task_id: spawnedTaskId!,
                label_id: l.label_id,
              }))
            )
          }
        }
      }

      return { completedTask, spawnedTaskId }
    },
    onSuccess: ({ completedTask, spawnedTaskId }) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['subtasks'] })
      queryClient.invalidateQueries({ queryKey: ['stats'] })

      if (completedTask.is_completed) {
        hapticSuccess()
        toast('Task completed', {
          description: completedTask.title,
          action: {
            label: 'Undo',
            onClick: async () => {
              if (spawnedTaskId) {
                await supabase
                  .from('tasks')
                  .update({ is_deleted: true, deleted_at: new Date().toISOString() })
                  .eq('id', spawnedTaskId)
              }
              await supabase
                .from('tasks')
                .update({ is_completed: false, completed_at: null })
                .eq('id', completedTask.id)
              queryClient.invalidateQueries({ queryKey: ['tasks'] })
              queryClient.invalidateQueries({ queryKey: ['subtasks'] })
              queryClient.invalidateQueries({ queryKey: ['stats'] })
            },
          },
        })
      }
    },
  })
}

export function useDeleteTask() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (id: string) => {
      const { data: taskData } = await supabase
        .from('tasks')
        .select('title')
        .eq('id', id)
        .single()

      const { error } = await supabase
        .from('tasks')
        .update({ is_deleted: true, deleted_at: new Date().toISOString() })
        .eq('id', id)

      if (error) throw error
      return { id, title: taskData?.title || 'Task' }
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
      queryClient.invalidateQueries({ queryKey: ['stats'] })

      toast('Task deleted', {
        description: result.title,
        action: {
          label: 'Undo',
          onClick: async () => {
            await supabase
              .from('tasks')
              .update({ is_deleted: false, deleted_at: null })
              .eq('id', result.id)
            queryClient.invalidateQueries({ queryKey: ['tasks'] })
            queryClient.invalidateQueries({ queryKey: ['stats'] })
          },
        },
      })
    },
  })
}

export function useReorderTasks() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (tasks: { id: string; position: number }[]) => {
      await Promise.all(
        tasks.map(({ id, position }) =>
          supabase.from('tasks').update({ position }).eq('id', id)
        )
      )
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
    },
  })
}

export function useTaskLabels(taskId: string) {
  return useQuery({
    queryKey: ['task-labels', taskId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('task_labels')
        .select('label_id, labels(*)')
        .eq('task_id', taskId)

      if (error) throw error
      return (data || [])
        .map((tl) => (tl as unknown as { labels: Label | null }).labels)
        .filter((l): l is Label => l !== null)
    },
    enabled: !!taskId,
  })
}

export function useToggleTaskLabel() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({
      taskId,
      labelId,
      assigned,
    }: {
      taskId: string
      labelId: string
      assigned: boolean
    }) => {
      if (assigned) {
        const { error } = await supabase
          .from('task_labels')
          .delete()
          .eq('task_id', taskId)
          .eq('label_id', labelId)
        if (error) throw error
      } else {
        const { error } = await supabase
          .from('task_labels')
          .insert({ task_id: taskId, label_id: labelId })
        if (error) throw error
      }
    },
    onSuccess: (_data, variables) => {
      queryClient.invalidateQueries({ queryKey: ['task-labels', variables.taskId] })
      queryClient.invalidateQueries({ queryKey: ['tasks'] })
    },
  })
}
