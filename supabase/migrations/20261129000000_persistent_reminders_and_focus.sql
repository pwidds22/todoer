-- Todoer migration: Smart Persistent Nag (tasks + habits), APNs/Web Push tokens,
-- Pomodoro session tracking, and Daily Planning & Shutdown Ritual.
-- Safe to run on top of 20260929000000_initial_schema.sql (idempotent).

-- 0. Backfill profiles for any auth.users created before the sign-up trigger existed
INSERT INTO public.profiles (id, display_name)
SELECT id, COALESCE(raw_user_meta_data ->> 'full_name', split_part(email, '@', 1))
FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- 1. Extend tasks for escalation tracking and explicit nag dismissal
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS nag_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS nag_dismissed_at TIMESTAMPTZ;

-- 2. Extend habits so habit nagging matches task nagging
ALTER TABLE public.habits
  ADD COLUMN IF NOT EXISTS nag_interval INTEGER NOT NULL DEFAULT 60,
  ADD COLUMN IF NOT EXISTS last_nag_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS snooze_until TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS nag_count INTEGER NOT NULL DEFAULT 0;

-- 3. Push subscriptions table (create if not present, then ensure columns exist)
CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL DEFAULT 'web',
  token TEXT,
  subscription JSONB NOT NULL DEFAULT '{}'::jsonb,
  device_name TEXT,
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.push_subscriptions
  ADD COLUMN IF NOT EXISTS platform TEXT NOT NULL DEFAULT 'web',
  ADD COLUMN IF NOT EXISTS token TEXT,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'push_subscriptions_platform_check'
  ) THEN
    ALTER TABLE public.push_subscriptions
      ADD CONSTRAINT push_subscriptions_platform_check
      CHECK (platform IN ('web', 'ios', 'android'));
  END IF;
END $$;

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.push_subscriptions TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'push_subscriptions' AND policyname = 'push_subscriptions_select_own'
  ) THEN
    CREATE POLICY push_subscriptions_select_own
      ON public.push_subscriptions FOR SELECT
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'push_subscriptions' AND policyname = 'push_subscriptions_insert_own'
  ) THEN
    CREATE POLICY push_subscriptions_insert_own
      ON public.push_subscriptions FOR INSERT
      TO authenticated
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'push_subscriptions' AND policyname = 'push_subscriptions_update_own'
  ) THEN
    CREATE POLICY push_subscriptions_update_own
      ON public.push_subscriptions FOR UPDATE
      TO authenticated
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'push_subscriptions' AND policyname = 'push_subscriptions_delete_own'
  ) THEN
    CREATE POLICY push_subscriptions_delete_own
      ON public.push_subscriptions FOR DELETE
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS push_subscriptions_user_platform_token_uidx
  ON public.push_subscriptions (user_id, platform, token)
  WHERE token IS NOT NULL;

CREATE INDEX IF NOT EXISTS push_subscriptions_active_user_idx
  ON public.push_subscriptions (user_id)
  WHERE is_active = true;

-- 4. Pomodoro sessions table (create if not present)
CREATE TABLE IF NOT EXISTS public.pomodoro_sessions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  task_id UUID REFERENCES public.tasks(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ended_at TIMESTAMPTZ,
  duration INTEGER NOT NULL,
  actual INTEGER,
  type TEXT NOT NULL DEFAULT 'focus' CHECK (type IN ('focus', 'short_break', 'long_break')),
  completed BOOLEAN NOT NULL DEFAULT false
);

ALTER TABLE public.pomodoro_sessions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.pomodoro_sessions TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pomodoro_sessions' AND policyname = 'pomodoro_sessions_select_own'
  ) THEN
    CREATE POLICY pomodoro_sessions_select_own
      ON public.pomodoro_sessions FOR SELECT
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pomodoro_sessions' AND policyname = 'pomodoro_sessions_insert_own'
  ) THEN
    CREATE POLICY pomodoro_sessions_insert_own
      ON public.pomodoro_sessions FOR INSERT
      TO authenticated
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pomodoro_sessions' AND policyname = 'pomodoro_sessions_update_own'
  ) THEN
    CREATE POLICY pomodoro_sessions_update_own
      ON public.pomodoro_sessions FOR UPDATE
      TO authenticated
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'pomodoro_sessions' AND policyname = 'pomodoro_sessions_delete_own'
  ) THEN
    CREATE POLICY pomodoro_sessions_delete_own
      ON public.pomodoro_sessions FOR DELETE
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS pomodoro_sessions_user_started_idx
  ON public.pomodoro_sessions (user_id, started_at DESC);

CREATE INDEX IF NOT EXISTS pomodoro_sessions_task_id_idx
  ON public.pomodoro_sessions (task_id)
  WHERE task_id IS NOT NULL;

-- 5. Partial indexes to keep the 1-minute nag cron query fast on free tier
CREATE INDEX IF NOT EXISTS tasks_active_nag_idx
  ON public.tasks (user_id, due_date, due_time)
  WHERE nag_enabled = true AND is_completed = false AND is_deleted = false;

CREATE INDEX IF NOT EXISTS habits_active_nag_idx
  ON public.habits (user_id, reminder_time)
  WHERE nag_enabled = true AND is_archived = false;

-- 6. Daily Planning & Shutdown Ritual table
CREATE TABLE IF NOT EXISTS public.daily_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date DATE NOT NULL,
  top_task_ids UUID[] NOT NULL DEFAULT '{}',
  morning_completed_at TIMESTAMPTZ,
  evening_completed_at TIMESTAMPTZ,
  reflection_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, plan_date)
);

ALTER TABLE public.daily_plans ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_plans TO authenticated;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_plans' AND policyname = 'daily_plans_select_own'
  ) THEN
    CREATE POLICY daily_plans_select_own
      ON public.daily_plans FOR SELECT
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_plans' AND policyname = 'daily_plans_insert_own'
  ) THEN
    CREATE POLICY daily_plans_insert_own
      ON public.daily_plans FOR INSERT
      TO authenticated
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_plans' AND policyname = 'daily_plans_update_own'
  ) THEN
    CREATE POLICY daily_plans_update_own
      ON public.daily_plans FOR UPDATE
      TO authenticated
      USING ((select auth.uid()) = user_id)
      WITH CHECK ((select auth.uid()) = user_id);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'daily_plans' AND policyname = 'daily_plans_delete_own'
  ) THEN
    CREATE POLICY daily_plans_delete_own
      ON public.daily_plans FOR DELETE
      TO authenticated
      USING ((select auth.uid()) = user_id);
  END IF;
END $$;

-- 7. Optional pg_cron schedule (run once after deploying Edge Functions and storing Vault secrets):
--
-- CREATE EXTENSION IF NOT EXISTS pg_cron;
-- CREATE EXTENSION IF NOT EXISTS pg_net;
--
-- SELECT vault.create_secret('https://fqefscjhvbijiahelryv.supabase.co', 'todoer_supabase_url');
-- SELECT vault.create_secret('<CRON_SHARED_SECRET>', 'todoer_cron_secret');
--
-- SELECT cron.schedule(
--   'todoer-send-nag-notifications',
--   '* * * * *',
--   $$
--   SELECT net.http_post(
--     url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_supabase_url') || '/functions/v1/send-nag-notifications',
--     headers := jsonb_build_object(
--       'Content-Type', 'application/json',
--       'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_cron_secret')
--     ),
--     body := '{}'::jsonb
--   );
--   $$
-- );
