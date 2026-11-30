import { isNative, getPlatform } from './platform'
import { createClient } from '@/lib/supabase/client'
import { isWithinQuietHours, getLocalDateString } from '@/lib/utils'
import { isHabitScheduledForDate } from '@/lib/habits'
import type { Task, Habit, Json } from '@/types/database'
import type { UserSettings } from '@/hooks/useUserSettings'

export const NAG_ACTION_TYPE_ID = 'TODOER_NAG'
export const POMO_ACTION_TYPE_ID = 'TODOER_POMODORO'
export const POMO_NOTIFICATION_ID = 90001
const NAG_ID_MIN = 10000
const NAG_ID_MAX = 59999
const MAX_IOS_NAG_QUEUE = 54 // Stay safely below Apple's 64 pending local notification limit

let nativeInitialized = false
let lastRegisteredToken: string | null = null

function hashToNotificationId(seed: string, offset: number): number {
  let hash = 0
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0
  }
  const span = NAG_ID_MAX - NAG_ID_MIN
  return NAG_ID_MIN + (Math.abs(hash + offset * 997) % span)
}

async function persistPushToken(token: string) {
  lastRegisteredToken = token
  const supabase = createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return

  const platform = getPlatform() // 'ios' | 'android'
  const deviceName = platform === 'ios' ? 'iPhone (Todoer)' : 'Android (Todoer)'

  // Try modern upsert using platform + token columns; fall back gracefully if migration hasn't run yet
  const { error } = await supabase.from('push_subscriptions').upsert(
    {
      user_id: user.id,
      platform,
      token,
      device_name: deviceName,
      is_active: true,
      subscription: { token, platform },
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,platform,token' }
  )

  if (error) {
    console.warn('[Push] Upsert with platform/token failed, retrying legacy insert:', error.message)
    await supabase.from('push_subscriptions').insert({
      user_id: user.id,
      device_name: deviceName,
      is_active: true,
      subscription: { token, platform },
    })
  }
}

export async function syncPendingNativeTokenForUser() {
  if (lastRegisteredToken) {
    await persistPushToken(lastRegisteredToken)
  }
}

async function handleNagAction(
  actionId: string,
  extra?: { kind?: 'task' | 'habit'; entityId?: string; url?: string }
) {
  if (!extra?.entityId) return

  const supabase = createClient()
  const nowIso = new Date().toISOString()

  if (extra.kind === 'habit') {
    if (actionId === 'complete') {
      const todayStr = getLocalDateString(new Date())
      await supabase
        .from('habit_completions')
        .insert({ habit_id: extra.entityId, date: todayStr, count: 1 })
      await supabase
        .from('habits')
        .update({ snooze_until: null, nag_count: 0 })
        .eq('id', extra.entityId)
    } else if (actionId === 'snooze_15') {
      const until = new Date(Date.now() + 15 * 60_000).toISOString()
      await supabase
        .from('habits')
        .update({ snooze_until: until, nag_count: 0 })
        .eq('id', extra.entityId)
    } else if (actionId === 'dismiss') {
      const tomorrow = new Date(Date.now() + 12 * 3600_000).toISOString()
      await supabase
        .from('habits')
        .update({ snooze_until: tomorrow, nag_count: 0 })
        .eq('id', extra.entityId)
    }
  } else {
    if (actionId === 'complete') {
      await supabase
        .from('tasks')
        .update({ is_completed: true, completed_at: nowIso, snooze_until: null })
        .eq('id', extra.entityId)
    } else if (actionId === 'snooze_15') {
      const until = new Date(Date.now() + 15 * 60_000).toISOString()
      await supabase
        .from('tasks')
        .update({ snooze_until: until, nag_count: 0 })
        .eq('id', extra.entityId)
    } else if (actionId === 'dismiss') {
      await supabase
        .from('tasks')
        .update({ nag_enabled: false, snooze_until: null, nag_dismissed_at: nowIso })
        .eq('id', extra.entityId)
    }
  }

  window.dispatchEvent(new CustomEvent('todoer:nag-action-completed', { detail: extra }))

  if (actionId === 'tap' && extra.url && extra.url.startsWith('/app/')) {
    window.location.href = extra.url
  }
}

export async function initPushNotifications() {
  if (!isNative() || nativeInitialized) return
  nativeInitialized = true

  // 1. Local Notifications (for offline nag bursts + exact Pomodoro completion alarms)
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    let localPerm = await LocalNotifications.checkPermissions()
    if (localPerm.display === 'prompt') {
      localPerm = await LocalNotifications.requestPermissions()
    }

    if (localPerm.display === 'granted') {
      await LocalNotifications.registerActionTypes({
        types: [
          {
            id: NAG_ACTION_TYPE_ID,
            actions: [
              { id: 'complete', title: 'Complete' },
              { id: 'snooze_15', title: 'Snooze 15m' },
              { id: 'dismiss', title: 'Dismiss', destructive: true },
            ],
          },
          {
            id: POMO_ACTION_TYPE_ID,
            actions: [{ id: 'open_focus', title: 'Open Focus' }],
          },
        ],
      })

      await LocalNotifications.addListener('localNotificationActionPerformed', (event) => {
        const extra = event.notification.extra as
          | { kind?: 'task' | 'habit'; entityId?: string; url?: string }
          | undefined
        if (event.actionId === 'open_focus') {
          window.location.href = '/app/focus'
          return
        }
        handleNagAction(event.actionId, extra).catch(console.error)
      })
    }
  } catch (err) {
    console.warn('[LocalNotifications] Init warning:', err)
  }

  // 2. Remote Push Notifications (APNs on iOS / FCM on Android)
  try {
    const { PushNotifications } = await import('@capacitor/push-notifications')
    let permStatus = await PushNotifications.checkPermissions()
    if (permStatus.receive === 'prompt') {
      permStatus = await PushNotifications.requestPermissions()
    }
    if (permStatus.receive !== 'granted') {
      console.warn('[Push] Permission denied')
      return
    }

    await PushNotifications.addListener('registration', (token) => {
      persistPushToken(token.value).catch((err) =>
        console.error('[Push] Failed to persist token:', err)
      )
    })

    await PushNotifications.addListener('registrationError', (error) => {
      console.error('[Push] Registration error:', error.error)
    })

    await PushNotifications.addListener('pushNotificationReceived', () => {
      window.dispatchEvent(new CustomEvent('todoer:nag-action-completed'))
    })

    await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
      const data = action.notification.data as
        | { kind?: 'task' | 'habit'; entityId?: string; url?: string }
        | undefined
      handleNagAction(action.actionId, data).catch(console.error)
    })

    await PushNotifications.register()
  } catch (err) {
    console.warn('[Push] Remote push init warning:', err)
  }
}

/**
 * Schedule on-device local notification bursts for active nagging tasks & habits.
 * Keeps total pending nag notifications <= 54 to stay below Apple's 64-notification limit.
 */
export async function syncLocalNagNotifications(
  tasks: Task[],
  habits: Habit[],
  completedHabitIdsToday: Set<string>,
  settings: UserSettings
) {
  if (!isNative()) return

  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return

    // Clear previously scheduled Todoer nag notifications (keep Pomodoro alarm intact)
    const pending = await LocalNotifications.getPending()
    const toCancel = pending.notifications.filter(
      (n) => n.id >= NAG_ID_MIN && n.id <= NAG_ID_MAX
    )
    if (toCancel.length > 0) {
      await LocalNotifications.cancel({
        notifications: toCancel.map((n) => ({ id: n.id })),
      })
    }

    const now = new Date()
    const todayStr = getLocalDateString(now)

    interface Candidate {
      kind: 'task' | 'habit'
      id: string
      title: string
      startAtMs: number
      intervalMs: number
      baseNagCount: number
      url: string
    }

    const candidates: Candidate[] = []

    // Active nagging tasks due today, overdue, or due within next 12 hours
    for (const task of tasks) {
      if (!task.nag_enabled || task.is_completed || task.is_deleted) continue
      const snoozeMs = task.snooze_until ? new Date(task.snooze_until).getTime() : 0
      let dueMs = now.getTime()

      if (task.due_date) {
        if (task.due_time) {
          dueMs = new Date(`${task.due_date}T${task.due_time}`).getTime()
        } else {
          dueMs = new Date(`${task.due_date}T09:00:00`).getTime()
        }
      }

      const startAtMs = Math.max(now.getTime() + 5_000, dueMs, snoozeMs)
      if (startAtMs - now.getTime() > 12 * 3600_000) continue

      candidates.push({
        kind: 'task',
        id: task.id,
        title: task.title,
        startAtMs,
        intervalMs: Math.max(30, task.nag_interval || settings.default_nag_interval || 60) * 1000,
        baseNagCount: task.nag_count || 0,
        url: '/app/today',
      })
    }

    // Active nagging habits scheduled today and not completed yet
    for (const habit of habits) {
      if (!habit.nag_enabled || habit.is_archived || !habit.reminder_time) continue
      if (completedHabitIdsToday.has(habit.id)) continue
      if (!isHabitScheduledForDate(habit, now)) continue

      const snoozeMs = habit.snooze_until ? new Date(habit.snooze_until).getTime() : 0
      const dueMs = new Date(`${todayStr}T${habit.reminder_time}`).getTime()
      const startAtMs = Math.max(now.getTime() + 5_000, dueMs, snoozeMs)
      if (startAtMs - now.getTime() > 12 * 3600_000) continue

      candidates.push({
        kind: 'habit',
        id: habit.id,
        title: habit.name,
        startAtMs,
        intervalMs: Math.max(30, habit.nag_interval || settings.default_nag_interval || 60) * 1000,
        baseNagCount: habit.nag_count || 0,
        url: '/app/habits',
      })
    }

    if (candidates.length === 0) return

    candidates.sort((a, b) => a.startAtMs - b.startAtMs)
    const perItemSlots = Math.max(2, Math.min(15, Math.floor(MAX_IOS_NAG_QUEUE / candidates.length)))

    const notifications: {
      id: number
      title: string
      body: string
      schedule: { at: Date; allowWhileIdle: boolean }
      actionTypeId: string
      extra: { kind: 'task' | 'habit'; entityId: string; url: string }
    }[] = []

    for (const item of candidates) {
      for (let i = 0; i < perItemSlots; i++) {
        if (notifications.length >= MAX_IOS_NAG_QUEUE) break
        const fireAt = new Date(item.startAtMs + i * item.intervalMs)

        if (
          settings.quiet_hours_enabled &&
          isWithinQuietHours(fireAt, settings.quiet_hours_start, settings.quiet_hours_end)
        ) {
          continue
        }

        const pingNum = item.baseNagCount + i + 1
        const escalatedTitle =
          !settings.nag_escalation_enabled || pingNum <= 2
            ? `Reminder: ${item.title}`
            : pingNum <= 5
              ? `Still due (#${pingNum}): ${item.title}`
              : `Action needed (#${pingNum}): ${item.title}`

        const body =
          pingNum >= 6
            ? 'Tap to complete, snooze 15m, or reschedule.'
            : 'Hold notification to Complete, Snooze 15m, or Dismiss.'

        notifications.push({
          id: hashToNotificationId(`${item.kind}-${item.id}`, i),
          title: escalatedTitle,
          body,
          schedule: { at: fireAt, allowWhileIdle: true },
          actionTypeId: NAG_ACTION_TYPE_ID,
          extra: { kind: item.kind, entityId: item.id, url: item.url },
        })
      }
    }

    if (notifications.length > 0) {
      await LocalNotifications.schedule({ notifications })
    }
  } catch (err) {
    console.warn('[LocalNotifications] Sync nag burst error:', err)
  }
}

export async function schedulePomodoroNotification(
  endTimestampMs: number,
  sessionLabel: string,
  taskTitle?: string | null
) {
  if (!isNative()) return
  if (endTimestampMs <= Date.now() + 1000) return

  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return

    await LocalNotifications.cancel({ notifications: [{ id: POMO_NOTIFICATION_ID }] })
    await LocalNotifications.schedule({
      notifications: [
        {
          id: POMO_NOTIFICATION_ID,
          title: `${sessionLabel} complete`,
          body: taskTitle
            ? `Finished focusing on "${taskTitle}". Keep flowing or take a break.`
            : 'Timer complete — open Todoer to log or start your break.',
          schedule: { at: new Date(endTimestampMs), allowWhileIdle: true },
          actionTypeId: POMO_ACTION_TYPE_ID,
          extra: { url: '/app/focus' },
        },
      ],
    })
  } catch (err) {
    console.warn('[LocalNotifications] Schedule Pomodoro alarm error:', err)
  }
}

export async function cancelPomodoroNotification() {
  if (!isNative()) return
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications')
    await LocalNotifications.cancel({ notifications: [{ id: POMO_NOTIFICATION_ID }] })
  } catch {
    // Ignore
  }
}

/**
 * Subscribe a desktop browser to Web Push (when NEXT_PUBLIC_VAPID_PUBLIC_KEY is configured).
 */
export async function subscribeWebPush(): Promise<boolean> {
  if (isNative() || typeof window === 'undefined') return false
  const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!vapidPublicKey || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return false
  }

  try {
    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()

    if (!sub) {
      const padding = '='.repeat((4 - (vapidPublicKey.length % 4)) % 4)
      const base64 = (vapidPublicKey + padding).replace(/-/g, '+').replace(/_/g, '/')
      const rawData = atob(base64)
      const outputArray = new Uint8Array(rawData.length)
      for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i)

      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: outputArray,
      })
    }

    const supabase = createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) return false

    const jsonSub = sub.toJSON()
    const token = sub.endpoint

    await supabase.from('push_subscriptions').upsert(
      {
        user_id: user.id,
        platform: 'web',
        token,
        device_name: navigator.userAgent.slice(0, 60),
        is_active: true,
        subscription: jsonSub as unknown as Json,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id,platform,token' }
    )
    return true
  } catch (err) {
    console.warn('[WebPush] Subscribe error:', err)
    return false
  }
}
