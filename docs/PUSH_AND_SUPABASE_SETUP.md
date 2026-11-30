# Hybrid Push Notifications & Supabase Setup Guide

Todoer uses a hybrid notification setup so reminders stay reliable on iPhone and desktop web at $0/month:

1. **On-device local notifications (`@capacitor/local-notifications`)** work immediately with zero server setup. They fire exact Pomodoro alarms and 1-minute nag bursts (staying safely under Apple's 64-notification queue cap) even offline.
2. **Server push (`APNs` + `Web Push` via Supabase Edge Functions)** extends nagging past 20 minutes and delivers instant cross-device pings when you create a task on desktop web.

---

## Step 1: Run the Database Migrations

Run these three migrations in order in the Supabase SQL Editor for `https://fqefscjhvbijiahelryv.supabase.co` (or via `supabase link --project-ref fqefscjhvbijiahelryv && supabase db push`):

1. [20260929000000_initial_schema.sql](../supabase/migrations/20260929000000_initial_schema.sql) — base tables (`profiles`, `projects`, `sections`, `tasks`, `labels`, `task_labels`, `habits`, `habit_completions`, `shared_accounts`, `shared_projects`), sign-up trigger, and RLS policies.
2. [20260929000100_advisor_fixes.sql](../supabase/migrations/20260929000100_advisor_fixes.sql) — RLS advisor optimizations.
3. [20261129000000_persistent_reminders_and_focus.sql](../supabase/migrations/20261129000000_persistent_reminders_and_focus.sql) — adds `push_subscriptions`, `pomodoro_sessions`, `daily_plans`, nag escalation columns on `tasks` and `habits`, and cron indexes.

---

## Step 2: Create an Apple APNs `.p8` Key (Free with Apple Developer Account)

1. Open [Apple Developer Keys](https://developer.apple.com/account/resources/authkeys/list).
2. Click **+** to create a new key.
3. Enable **Apple Push Notifications service (APNs)** and save.
4. Download the `.p8` file and note:
   - **Key ID** (10 characters)
   - **Team ID** (top-right of your Apple Developer account)
   - **Bundle ID** (`com.todoer.app`)
5. In your Apple Developer Identifier (`com.todoer.app`), verify **Push Notifications** and **Time Sensitive Notifications** capabilities are enabled, then regenerate your iOS provisioning profile if needed.

---

## Step 3: Deploy the Two Supabase Edge Functions

```bash
supabase functions deploy send-nag-notifications --no-verify-jwt
supabase functions deploy nag-action --no-verify-jwt
```

Set the secrets in Supabase (`Project Settings -> Edge Functions -> Secrets` or via CLI):

```bash
# Required for cron auth + action buttons
supabase secrets set CRON_SHARED_SECRET="<random-32-char-secret>"
supabase secrets set NAG_ACTION_SECRET="<another-random-32-char-secret>"

# Required for iPhone APNs remote push
supabase secrets set APNS_KEY_ID="<your-10-char-key-id>"
supabase secrets set APNS_TEAM_ID="<your-team-id>"
supabase secrets set APNS_BUNDLE_ID="com.todoer.app"
supabase secrets set APNS_USE_SANDBOX="false" # set "true" for Xcode debug builds, "false" for TestFlight/App Store
supabase secrets set APNS_PRIVATE_KEY="$(cat AuthKey_XXXXXXXXXX.p8)"

# Optional: Desktop Web Push when browser tab is closed
npx web-push generate-vapid-keys
supabase secrets set VAPID_PUBLIC_KEY="<public-key>"
supabase secrets set VAPID_PRIVATE_KEY="<private-key>"
supabase secrets set VAPID_SUBJECT="mailto:you@example.com"
```

If you enable desktop Web Push, also add `NEXT_PUBLIC_VAPID_PUBLIC_KEY` to Vercel environment variables and GitHub Actions secrets.

---

## Step 4: Enable the 1-Minute `pg_cron` Schedule

In Supabase SQL Editor, run:

```sql
CREATE EXTENSION IF NOT EXISTS pg_cron;
CREATE EXTENSION IF NOT EXISTS pg_net;

SELECT vault.create_secret('https://fqefscjhvbijiahelryv.supabase.co', 'todoer_supabase_url');
SELECT vault.create_secret('<YOUR_CRON_SHARED_SECRET>', 'todoer_cron_secret');

SELECT cron.schedule(
  'todoer-send-nag-notifications',
  '* * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_supabase_url') || '/functions/v1/send-nag-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'todoer_cron_secret')
    ),
    body := '{}'::jsonb
  );
  $$
);
```

To verify it is firing every minute:

```sql
SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 10;
```
