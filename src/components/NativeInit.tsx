'use client'

import { useEffect } from 'react'
import { isNative } from '@/lib/native/platform'
import { createClient } from '@/lib/supabase/client'
import { syncPendingNativeTokenForUser } from '@/lib/native/notifications'

export function NativeInit() {
  useEffect(() => {
    if (!isNative()) return

    const listeners: { remove: () => Promise<void> }[] = []
    const supabase = createClient()

    const {
      data: { subscription: authSub },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        syncPendingNativeTokenForUser().catch(console.error)
      }
    })

    const init = async () => {
      const { StatusBar, Style } = await import('@capacitor/status-bar')
      await StatusBar.setStyle({ style: Style.Dark })
      await StatusBar.setBackgroundColor({ color: '#0a0a0a' })

      const { Keyboard } = await import('@capacitor/keyboard')
      listeners.push(
        await Keyboard.addListener('keyboardWillShow', () => {
          document.body.classList.add('keyboard-open')
        }),
        await Keyboard.addListener('keyboardWillHide', () => {
          document.body.classList.remove('keyboard-open')
        })
      )

      const { App } = await import('@capacitor/app')
      listeners.push(
        await App.addListener('appStateChange', ({ isActive }) => {
          if (isActive) {
            window.dispatchEvent(new Event('focus'))
            window.dispatchEvent(new CustomEvent('todoer:app-foreground'))
          }
        })
      )

      const { initPushNotifications } = await import('@/lib/native/notifications')
      await initPushNotifications()

      const { SplashScreen } = await import('@capacitor/splash-screen')
      await SplashScreen.hide()
    }

    init().catch(console.error)

    return () => {
      authSub.unsubscribe()
      listeners.forEach((handle) => handle.remove())
    }
  }, [])

  return null
}
