'use client'

import { useEffect, useState } from 'react'
import { Sidebar } from '@/components/layout/Sidebar'
import { MobileNav } from '@/components/layout/MobileNav'
import { useUIStore } from '@/stores/ui-store'
import { TaskDetail } from '@/components/tasks/TaskDetail'
import { NagReminder } from '@/components/NagReminder'
import { GlobalTimerBar } from '@/components/focus/GlobalTimerBar'
import { Toaster } from 'sonner'
import { KeyboardShortcuts } from '@/components/KeyboardShortcuts'
import { AuthGuard } from '@/components/AuthGuard'

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { taskDetailOpen, selectedTaskId, selectTask, theme } = useUIStore()
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>('dark')

  // Apply theme class to <html> and keep Toaster theme in sync
  useEffect(() => {
    const root = document.documentElement
    root.classList.remove('dark', 'light')
    if (theme === 'system') {
      const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      const apply = (isDark: boolean) => {
        root.classList.remove('dark', 'light')
        const next = isDark ? 'dark' : 'light'
        root.classList.add(next)
        setResolvedTheme(next)
      }
      apply(mediaQuery.matches)
      const handler = (e: MediaQueryListEvent) => apply(e.matches)
      mediaQuery.addEventListener('change', handler)
      return () => mediaQuery.removeEventListener('change', handler)
    } else {
      root.classList.add(theme)
      setResolvedTheme(theme)
    }
  }, [theme])

  return (
    <AuthGuard>
      <div
        className="flex h-screen overflow-hidden"
        style={{
          paddingTop: 'var(--safe-area-top)',
        }}
      >
        <Sidebar />

        <main className="flex-1 flex flex-col overflow-hidden min-w-0">
          {/* Escalating Smart Persistent Nag Banner */}
          <NagReminder />

          {/* Main scrollable view (bottom padding leaves room for mobile tab bar) */}
          <div className="flex-1 overflow-y-auto pb-24 md:pb-6">{children}</div>
        </main>

        {/* Task detail panel (full-screen sheet on mobile, right panel on desktop) */}
        {taskDetailOpen && selectedTaskId && (
          <TaskDetail taskId={selectedTaskId} onClose={() => selectTask(null)} />
        )}

        {/* Global Pomodoro / Flowtime runner + floating mini-bar */}
        <GlobalTimerBar />

        {/* Mobile bottom tab bar + Quick Add sheet */}
        <MobileNav />

        {/* Global keyboard shortcuts */}
        <KeyboardShortcuts />

        {/* Theme-synced Toast notifications */}
        <Toaster
          theme={resolvedTheme}
          position="bottom-center"
          toastOptions={{
            className: 'bg-card border-border text-foreground',
            duration: 5000,
          }}
        />
      </div>
    </AuthGuard>
  )
}
