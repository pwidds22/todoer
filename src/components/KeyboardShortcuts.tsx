'use client'

import { useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { useUIStore } from '@/stores/ui-store'

export function KeyboardShortcuts() {
  const router = useRouter()
  const { toggleSidebar, setMobileDrawerOpen, setQuickAddOpen, selectTask } = useUIStore()

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const target = e.target as HTMLElement
      const isInput =
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable

      if (e.key === 'Escape') {
        selectTask(null)
        setQuickAddOpen(false)
        setMobileDrawerOpen(false)
        return
      }

      if (isInput) return

      if (e.key === '/' || (e.key === 'k' && (e.metaKey || e.ctrlKey))) {
        e.preventDefault()
        router.push('/app/search')
        return
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return

      switch (e.key) {
        case 'i':
          router.push('/app/inbox')
          break
        case 't':
          router.push('/app/today')
          break
        case 'u':
          router.push('/app/upcoming')
          break
        case 'c':
          router.push('/app/calendar')
          break
        case 'h':
          router.push('/app/habits')
          break
        case 'f':
          router.push('/app/focus')
          break
        case 'n':
          e.preventDefault()
          setQuickAddOpen(true)
          break
        case 'm':
          toggleSidebar()
          break
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [router, toggleSidebar, setMobileDrawerOpen, selectTask, setQuickAddOpen])

  return null
}
