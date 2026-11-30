-- Enable pg_cron and pg_net and schedule the 1-minute nag notification job.
-- Generates a random shared secret inside Vault so it never appears in git or logs.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_cron;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'todoer_supabase_url') THEN
    PERFORM vault.create_secret('https://fqefscjhvbijiahelryv.supabase.co', 'todoer_supabase_url');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'todoer_cron_secret') THEN
    PERFORM vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'todoer_cron_secret');
  END IF;
END $$;

-- Service-role-only verifier so send-nag-notifications validates Vault cron secret without extra env setup
CREATE OR REPLACE FUNCTION public.verify_cron_secret(p_secret text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    p_secret IS NOT NULL
    AND p_secret = (
      SELECT decrypted_secret
      FROM vault.decrypted_secrets
      WHERE name = 'todoer_cron_secret'
      LIMIT 1
    ),
    false
  );
$$;

REVOKE EXECUTE ON FUNCTION public.verify_cron_secret(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.verify_cron_secret(text) TO service_role;

-- Replace any prior schedule cleanly and run every minute
DO $$
DECLARE
  v_job_id bigint;
BEGIN
  SELECT jobid INTO v_job_id FROM cron.job WHERE jobname = 'todoer-send-nag-notifications';
  IF v_job_id IS NOT NULL THEN
    PERFORM cron.unschedule(v_job_id);
  END IF;
END $$;

SELECT cron.schedule(
  'todoer-send-nag-notifications',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_supabase_url' LIMIT 1) || '/functions/v1/send-nag-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_cron_secret' LIMIT 1)
    ),
    body := '{}'::jsonb,
    timeout_milliseconds := 10000
  ) AS request_id;
  $$
);
