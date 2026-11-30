// Supabase Edge Function: send-nag-notifications
// Runs every 1 minute via pg_cron to send escalating APNs (iPhone) and Web Push
// notifications for overdue nagging tasks and habits.

import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

interface ProfileRow {
  id: string
  timezone: string | null
  settings: {
    quiet_hours_enabled?: boolean
    quiet_hours_start?: string
    quiet_hours_end?: string
    nag_escalation_enabled?: boolean
  } | null
}

interface PushSubRow {
  id: string
  user_id: string
  platform: string | null
  token: string | null
  subscription: Record<string, unknown>
}

interface NagPayload {
  kind: 'task' | 'habit'
  entityId: string
  title: string
  body: string
  tier: 1 | 2 | 3
  url: string
  actionToken: string
}

// --- Helpers ---

function base64UrlEncode(input: Uint8Array | string): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '')
  const binary = atob(clean)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes.buffer
}

async function createApnsJwt(keyPem: string, keyId: string, teamId: string): Promise<string> {
  const header = base64UrlEncode(JSON.stringify({ alg: 'ES256', kid: keyId }))
  const claims = base64UrlEncode(
    JSON.stringify({ iss: teamId, iat: Math.floor(Date.now() / 1000) })
  )
  const signingInput = `${header}.${claims}`

  const cryptoKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(keyPem),
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign']
  )

  const signature = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    cryptoKey,
    new TextEncoder().encode(signingInput)
  )

  return `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`
}

async function signActionToken(secret: string, payload: Record<string, unknown>): Promise<string> {
  const encoded = base64UrlEncode(JSON.stringify(payload))
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  )
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(encoded))
  return `${encoded}.${base64UrlEncode(new Uint8Array(sig))}`
}

function getLocalClock(now: Date, timeZone: string): {
  dateStr: string
  timeMinutes: number
  dayOfWeek: number
} {
  let tz = timeZone
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(now)
  } catch {
    tz = 'America/New_York'
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now)

  const get = (type: string) => parts.find((p) => p.type === type)?.value || '00'
  const dateStr = `${get('year')}-${get('month')}-${get('day')}`
  const hour = Number(get('hour')) % 24
  const minute = Number(get('minute'))
  const weekdayMap: Record<string, number> = {
    Sun: 0,
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
  }
  return {
    dateStr,
    timeMinutes: hour * 60 + minute,
    dayOfWeek: weekdayMap[get('weekday')] ?? 0,
  }
}

function isQuietNow(
  timeMinutes: number,
  enabled?: boolean,
  start?: string,
  end?: string
): boolean {
  if (!enabled || !start || !end) return false
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  if ([sh, sm, eh, em].some((n) => Number.isNaN(n))) return false
  const s = sh * 60 + sm
  const e = eh * 60 + em
  if (s === e) return false
  return s < e ? timeMinutes >= s && timeMinutes < e : timeMinutes >= s || timeMinutes < e
}

function isHabitScheduled(
  habit: { frequency_type: string | null; frequency_days: number[] | null; created_at: string | null },
  dayOfWeek: number,
  dateStr: string
): boolean {
  switch (habit.frequency_type) {
    case 'daily':
    case null:
      return true
    case 'weekdays':
      return dayOfWeek >= 1 && dayOfWeek <= 5
    case 'custom':
      return !habit.frequency_days?.length || habit.frequency_days.includes(dayOfWeek)
    case 'monthly': {
      const anchorDay = habit.created_at ? new Date(habit.created_at).getUTCDate() : 1
      return Number(dateStr.split('-')[2]) === anchorDay
    }
    default:
      return true
  }
}

function buildEscalatedCopy(
  name: string,
  overdueMinutes: number,
  nagCount: number,
  escalationEnabled: boolean
): { title: string; body: string; tier: 1 | 2 | 3 } {
  const overdueText =
    overdueMinutes < 1
      ? 'Due now'
      : overdueMinutes < 60
        ? `${overdueMinutes}m overdue`
        : `${Math.floor(overdueMinutes / 60)}h ${overdueMinutes % 60}m overdue`

  if (!escalationEnabled || nagCount < 2) {
    return {
      tier: 1,
      title: `Reminder: ${name}`,
      body: `${overdueText} — Hold to Complete or Snooze.`,
    }
  }
  if (nagCount < 5) {
    return {
      tier: 2,
      title: `Still waiting: ${name}`,
      body: `${overdueText} (ping #${nagCount + 1}) — Complete, Snooze 15m, or Dismiss.`,
    }
  }
  return {
    tier: 3,
    title: `Action needed: ${name}`,
    body: `${overdueText} (ping #${nagCount + 1}) — Tap to finish or reschedule.`,
  }
}

async function sendApnsPush(
  deviceToken: string,
  payload: NagPayload,
  jwt: string,
  bundleId: string,
  useSandbox: boolean
): Promise<{ ok: boolean; gone: boolean }> {
  const host = useSandbox ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'
  const apnsBody = {
    aps: {
      alert: {
        title: payload.title,
        body: payload.body,
      },
      sound: 'default',
      category: 'TODOER_NAG',
      'thread-id': `nag-${payload.kind}-${payload.entityId}`,
      'interruption-level': payload.tier === 3 ? 'time-sensitive' : 'active',
    },
    kind: payload.kind,
    entityId: payload.entityId,
    url: payload.url,
    tier: payload.tier,
  }

  const res = await fetch(`${host}/3/device/${deviceToken}`, {
    method: 'POST',
    headers: {
      authorization: `bearer ${jwt}`,
      'apns-topic': bundleId,
      'apns-push-type': 'alert',
      'apns-priority': payload.tier === 3 ? '10' : '5',
      'apns-collapse-id': `nag-${payload.kind}-${payload.entityId}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(apnsBody),
  })

  if (res.ok) return { ok: true, gone: false }
  const text = await res.text()
  const gone = res.status === 410 || text.includes('BadDeviceToken') || text.includes('Unregistered')
  console.error('[APNs] Error', res.status, text)
  return { ok: false, gone }
}

// --- Main Handler ---

Deno.serve(async (req) => {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')!
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const expectedSecret = Deno.env.get('CRON_SHARED_SECRET')
  const supabase = createClient(supabaseUrl, serviceRoleKey)

  // Fail-closed auth: accept matching env CRON_SHARED_SECRET, Vault todoer_cron_secret, or service-role bearer
  const providedCronSecret = req.headers.get('x-cron-secret')
  const authHeader = req.headers.get('authorization')
  let authorized =
    Boolean(expectedSecret && providedCronSecret === expectedSecret) ||
    Boolean(authHeader && authHeader === `Bearer ${serviceRoleKey}`)

  if (!authorized && providedCronSecret) {
    const { data: vaultValid } = await supabase.rpc('verify_cron_secret', {
      p_secret: providedCronSecret,
    })
    if (vaultValid === true) authorized = true
  }

  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  // APNs config (optional until Apple .p8 key is added)
  const apnsKeyPem = Deno.env.get('APNS_PRIVATE_KEY')
  const apnsKeyId = Deno.env.get('APNS_KEY_ID')
  const apnsTeamId = Deno.env.get('APNS_TEAM_ID')
  const apnsBundleId = Deno.env.get('APNS_BUNDLE_ID') || 'com.todoer.app'
  const apnsSandbox = Deno.env.get('APNS_USE_SANDBOX') === 'true'

  let apnsJwt: string | null = null
  if (apnsKeyPem && apnsKeyId && apnsTeamId) {
    apnsJwt = await createApnsJwt(apnsKeyPem, apnsKeyId, apnsTeamId)
  }

  // Web Push config (optional until VAPID keys are added)
  const vapidPublic = Deno.env.get('VAPID_PUBLIC_KEY')
  const vapidPrivate = Deno.env.get('VAPID_PRIVATE_KEY')
  const vapidSubject = Deno.env.get('VAPID_SUBJECT') || 'mailto:support@todoer.app'
  const webPushReady = Boolean(vapidPublic && vapidPrivate)
  if (webPushReady) {
    webpush.setVapidDetails(vapidSubject, vapidPublic!, vapidPrivate!)
  }

  const actionSecret = Deno.env.get('NAG_ACTION_SECRET') || serviceRoleKey
  const actionUrl = `${supabaseUrl}/functions/v1/nag-action`
  const now = new Date()

  // Fetch nagging tasks, nagging habits, active subscriptions, and profiles in parallel
  const [{ data: tasks }, { data: habits }, { data: subs }, { data: profiles }] =
    await Promise.all([
      supabase
        .from('tasks')
        .select('id, user_id, title, due_date, due_time, nag_interval, last_nag_at, snooze_until, nag_count')
        .eq('nag_enabled', true)
        .eq('is_completed', false)
        .eq('is_deleted', false),
      supabase
        .from('habits')
        .select('id, user_id, name, reminder_time, frequency_type, frequency_days, nag_interval, last_nag_at, snooze_until, nag_count, created_at')
        .eq('nag_enabled', true)
        .eq('is_archived', false),
      supabase
        .from('push_subscriptions')
        .select('id, user_id, platform, token, subscription')
        .eq('is_active', true),
      supabase.from('profiles').select('id, timezone, settings'),
    ])

  const profileMap = new Map<string, ProfileRow>()
  for (const p of (profiles || []) as ProfileRow[]) {
    profileMap.set(p.id, p)
  }

  const subsByUser = new Map<string, PushSubRow[]>()
  for (const s of (subs || []) as PushSubRow[]) {
    const list = subsByUser.get(s.user_id) || []
    list.push(s)
    subsByUser.set(s.user_id, list)
  }

  // Gather today's habit completions to avoid nagging already-done habits
  const habitIds = (habits || []).map((h: { id: string }) => h.id)
  const completedHabitsKey = new Set<string>()
  if (habitIds.length > 0) {
    const yesterdayIso = new Date(now.getTime() - 48 * 3600_000).toISOString().split('T')[0]
    const { data: hcRows } = await supabase
      .from('habit_completions')
      .select('habit_id, date')
      .in('habit_id', habitIds)
      .gte('date', yesterdayIso)
    for (const row of hcRows || []) {
      if (row.date) completedHabitsKey.add(`${row.habit_id}:${row.date}`)
    }
  }

  let sentCount = 0
  const staleSubIds: string[] = []

  async function deliver(userId: string, payload: NagPayload): Promise<boolean> {
    const userSubs = subsByUser.get(userId) || []
    if (userSubs.length === 0) return false
    let anySent = false

    for (const sub of userSubs) {
      if (sub.platform === 'ios' && sub.token && apnsJwt) {
        const res = await sendApnsPush(sub.token, payload, apnsJwt, apnsBundleId, apnsSandbox)
        if (res.ok) {
          anySent = true
          sentCount++
        } else if (res.gone) {
          staleSubIds.push(sub.id)
        }
      } else if ((sub.platform === 'web' || !sub.platform) && webPushReady && sub.subscription?.endpoint) {
        try {
          await webpush.sendNotification(
            sub.subscription as unknown as webpush.PushSubscription,
            JSON.stringify({
              title: payload.title,
              body: payload.body,
              tag: `nag-${payload.kind}-${payload.entityId}`,
              data: {
                url: payload.url,
                kind: payload.kind,
                entityId: payload.entityId,
                actionUrl,
                actionToken: payload.actionToken,
              },
            })
          )
          anySent = true
          sentCount++
        } catch (err: unknown) {
          const statusCode = (err as { statusCode?: number })?.statusCode
          if (statusCode === 404 || statusCode === 410) {
            staleSubIds.push(sub.id)
          }
        }
      }
    }

    return anySent
  }

  // 1. Evaluate tasks
  for (const task of tasks || []) {
    const profile = profileMap.get(task.user_id)
    const tz = profile?.timezone || 'America/New_York'
    const settings = profile?.settings || {}
    const clock = getLocalClock(now, tz)

    if (
      isQuietNow(
        clock.timeMinutes,
        settings.quiet_hours_enabled,
        settings.quiet_hours_start,
        settings.quiet_hours_end
      )
    ) {
      continue
    }

    if (task.snooze_until && new Date(task.snooze_until) > now) continue

    const intervalMs = Math.max(30, task.nag_interval || 60) * 1000
    if (task.last_nag_at && now.getTime() - new Date(task.last_nag_at).getTime() < intervalMs - 5000) {
      continue
    }

    // Check due_date & due_time in user's local timezone
    let overdueMins = 0
    if (task.due_date) {
      if (task.due_date > clock.dateStr) continue
      if (task.due_date === clock.dateStr && task.due_time) {
        const [dh, dm] = task.due_time.split(':').map(Number)
        const dueMins = dh * 60 + dm
        if (clock.timeMinutes < dueMins) continue
        overdueMins = clock.timeMinutes - dueMins
      } else if (task.due_date < clock.dateStr) {
        overdueMins = 1440
      }
    }

    const nagCount = task.nag_count || 0
    const copy = buildEscalatedCopy(
      task.title,
      overdueMins,
      nagCount,
      settings.nag_escalation_enabled !== false
    )
    const actionToken = await signActionToken(actionSecret, {
      kind: 'task',
      entityId: task.id,
      userId: task.user_id,
      exp: Date.now() + 24 * 3600_000,
    })

    const delivered = await deliver(task.user_id, {
      kind: 'task',
      entityId: task.id,
      title: copy.title,
      body: copy.body,
      tier: copy.tier,
      url: '/app/today',
      actionToken,
    })

    if (delivered) {
      await supabase
        .from('tasks')
        .update({ last_nag_at: now.toISOString(), nag_count: nagCount + 1 })
        .eq('id', task.id)
    }
  }

  // 2. Evaluate habits
  for (const habit of habits || []) {
    if (!habit.reminder_time) continue
    const profile = profileMap.get(habit.user_id)
    const tz = profile?.timezone || 'America/New_York'
    const settings = profile?.settings || {}
    const clock = getLocalClock(now, tz)

    if (
      isQuietNow(
        clock.timeMinutes,
        settings.quiet_hours_enabled,
        settings.quiet_hours_start,
        settings.quiet_hours_end
      )
    ) {
      continue
    }

    if (!isHabitScheduled(habit, clock.dayOfWeek, clock.dateStr)) continue
    if (completedHabitsKey.has(`${habit.id}:${clock.dateStr}`)) continue
    if (habit.snooze_until && new Date(habit.snooze_until) > now) continue

    const [rh, rm] = habit.reminder_time.split(':').map(Number)
    const reminderMins = rh * 60 + rm
    if (clock.timeMinutes < reminderMins) continue

    const intervalMs = Math.max(30, habit.nag_interval || 60) * 1000
    if (habit.last_nag_at && now.getTime() - new Date(habit.last_nag_at).getTime() < intervalMs - 5000) {
      continue
    }

    const nagCount = habit.nag_count || 0
    const copy = buildEscalatedCopy(
      habit.name,
      clock.timeMinutes - reminderMins,
      nagCount,
      settings.nag_escalation_enabled !== false
    )
    const actionToken = await signActionToken(actionSecret, {
      kind: 'habit',
      entityId: habit.id,
      userId: habit.user_id,
      dateStr: clock.dateStr,
      exp: Date.now() + 24 * 3600_000,
    })

    const delivered = await deliver(habit.user_id, {
      kind: 'habit',
      entityId: habit.id,
      title: copy.title,
      body: copy.body,
      tier: copy.tier,
      url: '/app/habits',
      actionToken,
    })

    if (delivered) {
      await supabase
        .from('habits')
        .update({ last_nag_at: now.toISOString(), nag_count: nagCount + 1 })
        .eq('id', habit.id)
    }
  }

  // Deactivate dead tokens
  if (staleSubIds.length > 0) {
    await supabase
      .from('push_subscriptions')
      .update({ is_active: false })
      .in('id', staleSubIds)
  }

  return new Response(
    JSON.stringify({ ok: true, sent: sentCount, deactivated: staleSubIds.length }),
    { headers: { 'Content-Type': 'application/json' } }
  )
})
