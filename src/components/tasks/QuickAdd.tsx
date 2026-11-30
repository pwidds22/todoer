'use client'

import { useState, useRef, useEffect } from 'react'
import { useCreateTask } from '@/hooks/useTasks'
import { useAuth } from '@/hooks/useAuth'
import { useProjects } from '@/hooks/useProjects'
import { useLabels, useCreateLabel } from '@/hooks/useLabels'
import { useUserSettings } from '@/hooks/useUserSettings'
import { parseTaskInput } from '@/lib/nlp'
import { describeRRule } from '@/lib/recurrence'
import { Plus, Send, Bell } from 'lucide-react'
import { PRIORITY_COLORS, priorityToBadge, formatTimeDisplay } from '@/lib/utils'

interface QuickAddProps {
  defaultProjectId?: string
  defaultSectionId?: string
  defaultDueDate?: string | null
  autoOpen?: boolean
  onSuccess?: () => void
  onCancel?: () => void
}

export function QuickAdd({
  defaultProjectId,
  defaultSectionId,
  defaultDueDate,
  autoOpen = false,
  onSuccess,
  onCancel,
}: QuickAddProps) {
  const [isOpen, setIsOpen] = useState(autoOpen)
  const [input, setInput] = useState('')
  const [nagOverride, setNagOverride] = useState<boolean | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const createTask = useCreateTask()
  const createLabel = useCreateLabel()
  const { user } = useAuth()
  const { data: projects } = useProjects()
  const { data: labels } = useLabels()
  const { settings } = useUserSettings()

  const preview = input.trim() ? parseTaskInput(input) : null
  const effectiveNag =
    nagOverride !== null
      ? nagOverride
      : Boolean(settings.default_nag && preview?.dueTime)

  useEffect(() => {
    if (autoOpen) setIsOpen(true)
  }, [autoOpen])

  useEffect(() => {
    if (isOpen) inputRef.current?.focus()
  }, [isOpen])

  // Global keyboard shortcut: Q to open inline quick add (skip if modal/autoOpen)
  useEffect(() => {
    if (autoOpen) return
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'q' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const target = e.target as HTMLElement
        if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) return
        e.preventDefault()
        setIsOpen(true)
      }
      if (e.key === 'Escape') {
        setIsOpen(false)
        setInput('')
        setNagOverride(null)
      }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [autoOpen])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!input.trim() || !user) return

    const parsed = parseTaskInput(input)

    // Match project by name
    let projectId = defaultProjectId || null
    if (parsed.projectName && projects) {
      const match = projects.find(
        (p) => p.name.toLowerCase() === parsed.projectName!.toLowerCase()
      )
      if (match) projectId = match.id
    }

    // Match or create labels referenced with @label
    const labelIds: string[] = []
    if (parsed.labelNames.length > 0) {
      const existingLabels = labels || []
      for (const rawName of parsed.labelNames) {
        const existing = existingLabels.find(
          (l) => l.name.toLowerCase() === rawName.toLowerCase()
        )
        if (existing) {
          if (!labelIds.includes(existing.id)) labelIds.push(existing.id)
        } else {
          try {
            const createdLabel = await createLabel.mutateAsync({
              name: rawName,
              user_id: user.id,
              color: '#6366f1',
            })
            labelIds.push(createdLabel.id)
          } catch {
            // Skip label if creation fails
          }
        }
      }
    }

    const shouldNag =
      nagOverride !== null
        ? nagOverride
        : Boolean(settings.default_nag && parsed.dueTime)

    await createTask.mutateAsync({
      title: parsed.title,
      user_id: user.id,
      project_id: projectId,
      section_id: defaultSectionId || null,
      due_date: parsed.dueDate ?? defaultDueDate ?? null,
      due_time: parsed.dueTime,
      priority: parsed.priority,
      recurrence_rule: parsed.recurrence,
      recurrence_type: parsed.recurrenceType,
      nag_enabled: shouldNag,
      nag_interval: shouldNag ? settings.default_nag_interval : 60,
      labelIds,
    })

    setInput('')
    setNagOverride(null)
    if (!autoOpen) setIsOpen(false)
    onSuccess?.()
  }

  if (!isOpen) {
    return (
      <button
        onClick={() => setIsOpen(true)}
        className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-primary transition-colors group w-full"
      >
        <Plus className="h-4 w-4 text-primary" />
        <span>Add task</span>
        <kbd className="hidden sm:inline ml-auto text-xs bg-accent px-1.5 py-0.5 rounded text-muted-foreground group-hover:text-foreground">
          Q
        </kbd>
      </button>
    )
  }

  const priorityBadge = preview ? priorityToBadge(preview.priority) : null

  return (
    <form onSubmit={handleSubmit} className="border border-border rounded-lg bg-card overflow-hidden">
      <div className="flex items-center gap-2 p-3">
        <input
          ref={inputRef}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder='Add task... e.g. "Pay rent tomorrow 5pm p1 #personal @bills"'
          className="flex-1 bg-transparent text-sm focus:outline-none placeholder:text-muted-foreground"
        />
        <button
          type="button"
          onClick={() => setNagOverride(!effectiveNag)}
          title={effectiveNag ? 'Constant nag enabled' : 'Enable constant nag'}
          className={`p-1.5 rounded transition-colors ${
            effectiveNag
              ? 'bg-orange-500/15 text-orange-500'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          }`}
        >
          <Bell className="h-3.5 w-3.5" />
        </button>
        <button
          type="submit"
          disabled={!input.trim() || createTask.isPending}
          className="p-1.5 rounded bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 transition-colors"
          aria-label="Add task"
        >
          <Send className="h-3.5 w-3.5" />
        </button>
      </div>

      {preview && (
        <div className="px-3 py-1.5 border-t border-border bg-accent/30 flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
          {preview.dueDate && (
            <span>
              Due: {preview.dueDate}
              {preview.dueTime ? ` ${formatTimeDisplay(preview.dueTime, settings.time_format)}` : ''}
            </span>
          )}
          {priorityBadge && (
            <span className={`font-medium ${PRIORITY_COLORS[preview.priority]}`}>
              {priorityBadge}
            </span>
          )}
          {preview.projectName && <span>#{preview.projectName}</span>}
          {preview.labelNames.map((l) => (
            <span key={l} className="text-primary">
              @{l}
            </span>
          ))}
          {preview.recurrence && (
            <span>
              {describeRRule(preview.recurrence)}
              {preview.recurrenceType === 'after_completion' ? ' (after completion)' : ''}
            </span>
          )}
          {effectiveNag && (
            <span className="text-orange-500">
              Nag every {settings.default_nag_interval >= 60 ? `${settings.default_nag_interval / 60}m` : `${settings.default_nag_interval}s`}
            </span>
          )}
        </div>
      )}

      <div className="px-3 py-1.5 border-t border-border flex justify-between items-center gap-2">
        <span className="text-xs text-muted-foreground truncate">
          #project, @label, p1–p4, &quot;every weekday&quot;, &quot;every! 3 days&quot;
        </span>
        <button
          type="button"
          onClick={() => {
            setIsOpen(false)
            setInput('')
            setNagOverride(null)
            onCancel?.()
          }}
          className="text-xs text-muted-foreground hover:text-foreground transition-colors shrink-0"
        >
          Cancel
        </button>
      </div>
    </form>
  )
}
