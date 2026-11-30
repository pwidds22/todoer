'use client'

import { useProjects } from '@/hooks/useProjects'
import { useLabels } from '@/hooks/useLabels'
import { useAuth } from '@/hooks/useAuth'
import { useUIStore } from '@/stores/ui-store'
import { useTodayTasks } from '@/hooks/useTasks'
import { useUserSettings, type HideableView } from '@/hooks/useUserSettings'
import { cn } from '@/lib/utils'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  Inbox,
  Sun,
  Calendar,
  CalendarDays,
  Target,
  Hash,
  BarChart3,
  Timer,
  Settings,
  Plus,
  ChevronDown,
  ChevronRight,
  LogOut,
  CircleDot,
  X,
  CheckSquare,
  Users,
  Search,
  Repeat,
} from 'lucide-react'
import { useState } from 'react'
import { ProjectForm } from '@/components/projects/ProjectForm'
import { LabelForm } from '@/components/projects/LabelForm'

interface SidebarLinkProps {
  href: string
  icon: React.ReactNode
  label: string
  count?: number
  active?: boolean
  badge?: React.ReactNode
  onNavigate?: () => void
}

function SidebarLink({ href, icon, label, count, active, badge, onNavigate }: SidebarLinkProps) {
  return (
    <Link
      href={href}
      onClick={onNavigate}
      className={cn(
        'flex items-center gap-3 px-3 py-2 md:py-1.5 rounded-md text-sm transition-colors group',
        active
          ? 'bg-primary/10 text-primary font-medium'
          : 'text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground'
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="truncate flex-1">{label}</span>
      {badge}
      {count !== undefined && count > 0 && (
        <span className="text-xs text-muted-foreground">{count}</span>
      )}
    </Link>
  )
}

export function Sidebar() {
  const pathname = usePathname()
  const { data: projects } = useProjects()
  const { data: labels } = useLabels()
  const { data: todayTasks } = useTodayTasks()
  const { signOut, user } = useAuth()
  const { settings } = useUserSettings()
  const { sidebarOpen, mobileDrawerOpen, setMobileDrawerOpen } = useUIStore()

  const [projectsExpanded, setProjectsExpanded] = useState(true)
  const [labelsExpanded, setLabelsExpanded] = useState(true)
  const [showProjectForm, setShowProjectForm] = useState(false)
  const [showLabelForm, setShowLabelForm] = useState(false)

  const todayCount = todayTasks?.length || 0
  const isHidden = (view: HideableView) => settings.hidden_views.includes(view)
  const closeMobile = () => setMobileDrawerOpen(false)

  return (
    <>
      {/* Mobile overlay */}
      {mobileDrawerOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 md:hidden"
          onClick={closeMobile}
        />
      )}

      <aside
        style={{
          paddingTop: 'var(--safe-area-top)',
          paddingBottom: 'var(--safe-area-bottom)',
        }}
        className={cn(
          'fixed md:static inset-y-0 left-0 z-50 w-72 md:w-64 bg-sidebar border-r border-border flex flex-col transition-transform duration-200',
          mobileDrawerOpen ? 'translate-x-0' : '-translate-x-full',
          sidebarOpen
            ? 'md:translate-x-0 md:w-64'
            : 'md:translate-x-0 md:w-0 md:border-0 md:overflow-hidden'
        )}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-border">
          <Link href="/app/today" onClick={closeMobile} className="flex items-center gap-2">
            <CheckSquare className="h-5 w-5 text-primary" />
            <span className="font-semibold text-lg">Todoer</span>
          </Link>
          <button
            onClick={closeMobile}
            className="md:hidden p-1.5 hover:bg-sidebar-hover rounded"
            aria-label="Close navigation"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 overflow-y-auto p-2 space-y-1">
          <SidebarLink
            href="/app/inbox"
            icon={<Inbox className="h-4 w-4" />}
            label="Inbox"
            active={pathname === '/app/inbox'}
            onNavigate={closeMobile}
          />
          <SidebarLink
            href="/app/today"
            icon={<Sun className="h-4 w-4" />}
            label="Today"
            count={todayCount}
            active={pathname === '/app/today'}
            onNavigate={closeMobile}
          />
          {!isHidden('upcoming') && (
            <SidebarLink
              href="/app/upcoming"
              icon={<Calendar className="h-4 w-4" />}
              label="Upcoming"
              active={pathname === '/app/upcoming'}
              onNavigate={closeMobile}
            />
          )}
          {!isHidden('calendar') && (
            <SidebarLink
              href="/app/calendar"
              icon={<CalendarDays className="h-4 w-4" />}
              label="Calendar"
              active={pathname === '/app/calendar'}
              onNavigate={closeMobile}
            />
          )}
          {!isHidden('matrix') && (
            <SidebarLink
              href="/app/matrix"
              icon={<Target className="h-4 w-4" />}
              label="Matrix"
              active={pathname === '/app/matrix'}
              onNavigate={closeMobile}
            />
          )}
          <SidebarLink
            href="/app/search"
            icon={<Search className="h-4 w-4" />}
            label="Search"
            active={pathname === '/app/search'}
            onNavigate={closeMobile}
          />

          <div className="h-px bg-border my-3" />

          {/* Projects (valid non-nested buttons) */}
          <div>
            <div className="flex items-center justify-between w-full px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              <button
                type="button"
                onClick={() => setProjectsExpanded(!projectsExpanded)}
                className="flex items-center gap-1 hover:text-foreground transition-colors flex-1 text-left"
              >
                {projectsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span>Projects</span>
              </button>
              <button
                type="button"
                onClick={() => setShowProjectForm(true)}
                className="p-0.5 hover:bg-sidebar-hover hover:text-foreground rounded transition-colors"
                aria-label="Add project"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {projectsExpanded && (
              <div className="space-y-0.5 mt-1">
                {projects?.map((project) => (
                  <SidebarLink
                    key={project.id}
                    href={`/app/project/${project.id}`}
                    onNavigate={closeMobile}
                    icon={
                      project.icon ? (
                        <span className="text-sm">{project.icon}</span>
                      ) : (
                        <Hash className="h-4 w-4" style={{ color: project.color || undefined }} />
                      )
                    }
                    label={project.name}
                    active={pathname === `/app/project/${project.id}`}
                    badge={
                      project.user_id !== user?.id ? (
                        <Users className="h-3 w-3 text-muted-foreground shrink-0" />
                      ) : undefined
                    }
                  />
                ))}
                {showProjectForm && <ProjectForm onClose={() => setShowProjectForm(false)} />}
              </div>
            )}
          </div>

          <div className="h-px bg-border my-3" />

          {/* Labels (valid non-nested buttons) */}
          <div>
            <div className="flex items-center justify-between w-full px-3 py-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              <button
                type="button"
                onClick={() => setLabelsExpanded(!labelsExpanded)}
                className="flex items-center gap-1 hover:text-foreground transition-colors flex-1 text-left"
              >
                {labelsExpanded ? (
                  <ChevronDown className="h-3.5 w-3.5" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5" />
                )}
                <span>Labels</span>
              </button>
              <button
                type="button"
                onClick={() => setShowLabelForm(true)}
                className="p-0.5 hover:bg-sidebar-hover hover:text-foreground rounded transition-colors"
                aria-label="Add label"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            {labelsExpanded && (
              <div className="space-y-0.5 mt-1">
                {labels?.map((label) => (
                  <SidebarLink
                    key={label.id}
                    href={`/app/label/${label.id}`}
                    onNavigate={closeMobile}
                    icon={
                      <CircleDot className="h-4 w-4" style={{ color: label.color || undefined }} />
                    }
                    label={label.name}
                    active={pathname === `/app/label/${label.id}`}
                  />
                ))}
                {showLabelForm && <LabelForm onClose={() => setShowLabelForm(false)} />}
              </div>
            )}
          </div>

          <div className="h-px bg-border my-3" />

          {/* Focus & Modular Modules */}
          <SidebarLink
            href="/app/focus"
            icon={<Timer className="h-4 w-4" />}
            label="Focus"
            active={pathname === '/app/focus'}
            onNavigate={closeMobile}
          />
          {!isHidden('habits') && (
            <SidebarLink
              href="/app/habits"
              icon={<Repeat className="h-4 w-4" />}
              label="Habits"
              active={pathname === '/app/habits'}
              onNavigate={closeMobile}
            />
          )}
          {!isHidden('stats') && (
            <SidebarLink
              href="/app/stats"
              icon={<BarChart3 className="h-4 w-4" />}
              label="Stats"
              active={pathname === '/app/stats'}
              onNavigate={closeMobile}
            />
          )}
          <SidebarLink
            href="/app/settings"
            icon={<Settings className="h-4 w-4" />}
            label="Settings"
            active={pathname === '/app/settings'}
            onNavigate={closeMobile}
          />
        </nav>

        {/* Footer */}
        <div className="p-2 border-t border-border">
          <button
            onClick={signOut}
            className="flex items-center gap-3 px-3 py-1.5 rounded-md text-sm text-sidebar-foreground hover:bg-sidebar-hover hover:text-foreground transition-colors w-full"
          >
            <LogOut className="h-4 w-4" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  )
}
