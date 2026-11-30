'use client'

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useAuth } from './useAuth'
import { getLocalDateString } from '@/lib/utils'

export interface DailyPlanState {
  plan_date: string
  top_task_ids: string[]
  morning_completed_at: string | null
  evening_completed_at: string | null
  reflection_note: string | null
}

const LOCAL_PREFIX = 'todoer-daily-plan-'

function readLocalPlan(dateStr: string): DailyPlanState {
  const empty: DailyPlanState = {
    plan_date: dateStr,
    top_task_ids: [],
    morning_completed_at: null,
    evening_completed_at: null,
    reflection_note: null,
  }
  if (typeof window === 'undefined') return empty
  try {
    const raw = localStorage.getItem(LOCAL_PREFIX + dateStr)
    if (!raw) return empty
    return { ...empty, ...JSON.parse(raw), plan_date: dateStr }
  } catch {
    return empty
  }
}

function writeLocalPlan(plan: DailyPlanState) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(LOCAL_PREFIX + plan.plan_date, JSON.stringify(plan))
  } catch {
    // Ignore storage error
  }
}

export function useDailyPlan() {
  const { user } = useAuth()
  const supabase = createClient()
  const queryClient = useQueryClient()
  const todayStr = getLocalDateString(new Date())

  const query = useQuery({
    queryKey: ['daily-plan', user?.id, todayStr],
    queryFn: async (): Promise<DailyPlanState> => {
      const local = readLocalPlan(todayStr)
      if (!user) return local

      const { data, error } = await supabase
        .from('daily_plans')
        .select('plan_date, top_task_ids, morning_completed_at, evening_completed_at, reflection_note')
        .eq('user_id', user.id)
        .eq('plan_date', todayStr)
        .maybeSingle()

      if (error || !data) {
        return local
      }

      const merged: DailyPlanState = {
        plan_date: data.plan_date,
        top_task_ids: data.top_task_ids || [],
        morning_completed_at: data.morning_completed_at,
        evening_completed_at: data.evening_completed_at,
        reflection_note: data.reflection_note,
      }
      writeLocalPlan(merged)
      return merged
    },
    enabled: !!user,
  })

  const savePlan = useMutation({
    mutationFn: async (patch: Partial<DailyPlanState>) => {
      const current = query.data || readLocalPlan(todayStr)
      const next: DailyPlanState = {
        ...current,
        ...patch,
        plan_date: todayStr,
      }
      writeLocalPlan(next)

      if (user) {
        const { error } = await supabase.from('daily_plans').upsert(
          {
            user_id: user.id,
            plan_date: todayStr,
            top_task_ids: next.top_task_ids,
            morning_completed_at: next.morning_completed_at,
            evening_completed_at: next.evening_completed_at,
            reflection_note: next.reflection_note,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'user_id,plan_date' }
        )
        if (error) {
          // Table may not exist yet before migration runs — keep local fallback working silently
          console.warn('[DailyPlan] Remote sync skipped:', error.message)
        }
      }

      return next
    },
    onSuccess: (next) => {
      queryClient.setQueryData(['daily-plan', user?.id, todayStr], next)
    },
  })

  return {
    plan: query.data || readLocalPlan(todayStr),
    isLoading: query.isLoading,
    savePlan,
  }
}
