'use client'

import { useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from './useAuth'
import type { Json } from '@/types/database'

export type HideableView = 'upcoming' | 'calendar' | 'matrix' | 'habits' | 'stats'

export interface UserSettings {
  default_nag: boolean
  default_nag_interval: number
  quiet_hours_enabled: boolean
  quiet_hours_start: string
  quiet_hours_end: string
  nag_escalation_enabled: boolean
  time_format: '12h' | '24h'
  start_of_week: 0 | 1
  hidden_views: HideableView[]
  daily_ritual_enabled: boolean
  evening_ritual_hour: number
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  default_nag: true,
  default_nag_interval: 60,
  quiet_hours_enabled: true,
  quiet_hours_start: '22:00',
  quiet_hours_end: '07:00',
  nag_escalation_enabled: true,
  time_format: '12h',
  start_of_week: 0,
  hidden_views: [],
  daily_ritual_enabled: true,
  evening_ritual_hour: 17,
}

const LOCAL_CACHE_KEY = 'todoer-user-settings-cache'

function readLocalSettings(): Partial<UserSettings> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(LOCAL_CACHE_KEY)
    return raw ? JSON.parse(raw) : {}
  } catch {
    return {}
  }
}

function writeLocalSettings(settings: UserSettings) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LOCAL_CACHE_KEY, JSON.stringify(settings))
  } catch {
    // ignore storage errors
  }
}

export function useUserSettings() {
  const { user } = useAuth()
  const supabase = createClient()
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: ['profile', user?.id],
    queryFn: async () => {
      if (!user) return null
      const { data } = await supabase
        .from('profiles')
        .select('id, display_name, settings, timezone')
        .eq('id', user.id)
        .single()
      return data
    },
    enabled: !!user,
    staleTime: 1000 * 60 * 5,
  })

  const settings = useMemo<UserSettings>(() => {
    const local = readLocalSettings()
    const remote = (query.data?.settings as Partial<UserSettings> | null) || {}
    return {
      ...DEFAULT_USER_SETTINGS,
      ...local,
      ...remote,
      hidden_views: Array.isArray(remote.hidden_views)
        ? remote.hidden_views
        : Array.isArray(local.hidden_views)
          ? local.hidden_views
          : [],
    }
  }, [query.data?.settings])

  const updateSettings = useMutation({
    mutationFn: async (patch: Partial<UserSettings>) => {
      const merged: UserSettings = { ...settings, ...patch }
      writeLocalSettings(merged)

      if (!user) return merged

      const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone
      const { error } = await supabase
        .from('profiles')
        .update({
          settings: merged as unknown as Json,
          timezone: query.data?.timezone || browserTz || 'America/New_York',
          updated_at: new Date().toISOString(),
        })
        .eq('id', user.id)

      if (error) throw error
      return merged
    },
    onMutate: async (patch) => {
      const merged: UserSettings = { ...settings, ...patch }
      writeLocalSettings(merged)
      if (user) {
        await queryClient.cancelQueries({ queryKey: ['profile', user.id] })
        const previous = queryClient.getQueryData(['profile', user.id])
        queryClient.setQueryData(['profile', user.id], (old: Record<string, unknown> | null) => ({
          ...(old || { id: user.id }),
          settings: merged,
        }))
        return { previous }
      }
      return { previous: null }
    },
    onError: (_err, _patch, context) => {
      if (user && context?.previous) {
        queryClient.setQueryData(['profile', user.id], context.previous)
      }
    },
    onSettled: () => {
      if (user) {
        queryClient.invalidateQueries({ queryKey: ['profile', user.id] })
      }
    },
  })

  const updateSetting = <K extends keyof UserSettings>(key: K, value: UserSettings[K]) => {
    updateSettings.mutate({ [key]: value } as Partial<UserSettings>)
  }

  return {
    profile: query.data,
    settings,
    isLoading: query.isLoading,
    updateSetting,
    updateSettings,
  }
}
