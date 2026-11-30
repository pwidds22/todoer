// Supabase Edge Function: nag-action
// Handles Complete, Snooze 15m, and Dismiss actions triggered directly from
// Service Worker Web Push notification buttons without opening the app.

import { createClient } from 'npm:@supabase/supabase-js@2'

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function base64UrlDecode(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (str.length % 4)) % 4)
  const binary = atob(padded)
  const buffer = new ArrayBuffer(binary.length)
  const out = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i)
  return out
}

async function verifyActionToken(
  secret: string,
  token: string
): Promise<{ kind: 'task' | 'habit'; entityId: string; userId: string; dateStr?: string } | null> {
  const [encoded, sig] = token.split('.')
  if (!encoded || !sig) return null

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify']
  )

  const valid = await crypto.subtle.verify(
    'HMAC',
    key,
    base64UrlDecode(sig),
    new TextEncoder().encode(encoded)
  )
  if (!valid) return null

  const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(encoded)))
  if (payload.exp && Date.now() > payload.exp) return null
  return payload
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS })
  }

  try {
    const { token, action, snoozeMinutes = 15 } = await req.json()
    if (!token || !['complete', 'snooze_15', 'dismiss'].includes(action)) {
      return new Response(JSON.stringify({ error: 'Invalid request' }), {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    const actionSecret = Deno.env.get('NAG_ACTION_SECRET') || serviceRoleKey
    const verified = await verifyActionToken(actionSecret, token)
    if (!verified) {
      return new Response(JSON.stringify({ error: 'Invalid or expired token' }), {
        status: 401,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
      })
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey)
    const nowIso = new Date().toISOString()

    if (verified.kind === 'task') {
      if (action === 'complete') {
        await supabase
          .from('tasks')
          .update({ is_completed: true, completed_at: nowIso, snooze_until: null })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      } else if (action === 'snooze_15') {
        const snoozeUntil = new Date(Date.now() + snoozeMinutes * 60_000).toISOString()
        await supabase
          .from('tasks')
          .update({ snooze_until: snoozeUntil, nag_count: 0 })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      } else if (action === 'dismiss') {
        await supabase
          .from('tasks')
          .update({ nag_enabled: false, snooze_until: null, nag_dismissed_at: nowIso })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      }
    } else if (verified.kind === 'habit') {
      if (action === 'complete') {
        const dateStr = verified.dateStr || nowIso.split('T')[0]
        await supabase
          .from('habit_completions')
          .insert({ habit_id: verified.entityId, date: dateStr, count: 1 })
        await supabase
          .from('habits')
          .update({ snooze_until: null, nag_count: 0 })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      } else if (action === 'snooze_15') {
        const snoozeUntil = new Date(Date.now() + snoozeMinutes * 60_000).toISOString()
        await supabase
          .from('habits')
          .update({ snooze_until: snoozeUntil, nag_count: 0 })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      } else if (action === 'dismiss') {
        // Snooze until tomorrow morning so habit nag resumes on its next scheduled day
        const tomorrow = new Date(Date.now() + 12 * 3600_000).toISOString()
        await supabase
          .from('habits')
          .update({ snooze_until: tomorrow, nag_count: 0 })
          .eq('id', verified.entityId)
          .eq('user_id', verified.userId)
      }
    }

    return new Response(JSON.stringify({ ok: true }), {
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  } catch (err) {
    console.error('[nag-action] Error:', err)
    return new Response(JSON.stringify({ error: 'Server error' }), {
      status: 500,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
    })
  }
})
