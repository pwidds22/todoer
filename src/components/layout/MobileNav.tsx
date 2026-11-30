'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Sun, Inbox, Timer, Plus, Menu, X } from 'lucide-react'
import { useUIStore } from '@/stores/ui-store'
import { useTimerStore } from '@/stores/timer-store'
import { useTodayTasks } from '@/hooks/useTasks'
import { QuickAdd } from '@/components/tasks/QuickAdd'
import { hapticLight } from '@/lib/native/haptics'
import { cn, getLocalDateString } from '@/lib/utils'

export function MobileNav() {
  const pathname = usePathname()
  const { setMobileDrawerOpen, quickAddOpen, setQuickAddOpen } = useUIStore()
  const timerStatus = useTimerStore((s) => s.status)
  const { data: todayTasks } = useTodayTasks()

  const todayCount = todayTasks?.length || 0
  const isTimerRunning = timerStatus === 'running' || timerStatus === 'overtime'
  const defaultDueDate = pathname === '/app/today' ? getLocalDateString(new Date()) : null

  return (
    <>
      {/* Bottom Tab Bar (Mobile Only) */}
      <nav
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur-md border-t border-border"
        style={{ paddingBottom: 'var(--safe-area-bottom)' }}
      >
        <div className="grid grid-cols-5 items-center h-14 px-1">
          <Link
            href="/app/today"
            onClick={() => hapticLight()}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] transition-colors relative',
              pathname === '/app/today' ? 'text-primary font-medium' : 'text-muted-foreground'
            )}
          >
            <div className="relative">
              <Sun className="h-5 w-5" />
              {todayCount > 0 && (
                <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-primary text-primary-foreground text-[10px] font-semibold flex items-center justify-center">
                  {todayCount > 99 ? '99+' : todayCount}
                </span>
              )}
            </div>
            <span>Today</span>
          </Link>

          <Link
            href="/app/inbox"
            onClick={() => hapticLight()}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] transition-colors',
              pathname === '/app/inbox' ? 'text-primary font-medium' : 'text-muted-foreground'
            )}
          >
            <Inbox className="h-5 w-5" />
            <span>Inbox</span>
          </Link>

          {/* Center Floating Quick Add Button */}
          <div className="flex items-center justify-center">
            <button
              onClick={() => {
                hapticLight()
                setQuickAddOpen(true)
              }}
              aria-label="Quick add task"
              className="w-11 h-11 -mt-4 rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30 flex items-center justify-center active:scale-95 transition-transform"
            >
              <Plus className="h-6 w-6" />
            </button>
          </div>

          <Link
            href="/app/focus"
            onClick={() => hapticLight()}
            className={cn(
              'flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] transition-colors relative',
              pathname === '/app/focus' ? 'text-primary font-medium' : 'text-muted-foreground'
            )}
          >
            <div className="relative">
              <Timer className="h-5 w-5" />
              {isTimerRunning && (
                <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </div>
            <span>Focus</span>
          </Link>

          <button
            onClick={() => {
              hapticLight()
              setMobileDrawerOpen(true)
            }}
            className="flex flex-col items-center justify-center gap-0.5 py-1 text-[11px] text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
            <span>Menu</span>
          </button>
        </div>
      </nav>

      {/* Global Quick Add Sheet / Modal */}
      {quickAddOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setQuickAddOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{ paddingBottom: 'var(--safe-area-bottom)' }}
            className="w-full sm:max-w-lg bg-card border-t sm:border border-border rounded-t-2xl sm:rounded-xl p-4 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold">Quick Add Task</h2>
              <button
                onClick={() => setQuickAddOpen(false)}
                className="p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-accent"
                aria-label="Close quick add"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <QuickAdd
              autoOpen
              defaultDueDate={defaultDueDate}
              onSuccess={() => setQuickAddOpen(false)}
              onCancel={() => setQuickAddOpen(false)}
            />
          </div>
        </div>
      )}
    </>
  )
}
