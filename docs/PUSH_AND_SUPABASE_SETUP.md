# Hybrid Push Notifications & Supabase Setup Guide

Todoer uses two notification paths so reminders stay reliable on iPhone and desktop web at $0/month:

1. **On-device local notifications (`@capacitor/local-notifications`)** work immediately with no server setup. They fire exact Pomodoro alarms and 1-minute nag bursts (under Apple's 64-notification queue cap) even offline.
2. **Server push (`APNs` and `Web Push` via Supabase Edge Functions)** extends nagging past 20 minutes and delivers cross-device alerts when you add a task on desktop web.

---

## Already Configured on Supabase (`fqefscjhvbijiahelryv`)

These items are already deployed and verified on `https://fqefscjhvbijiahelryv.supabase.co`:

- **Database migrations:**
  1. [20260929000000_initial_schema.sql](../supabase/migrations/20260929000000_initial_schema.sql)
  2. [20260929000100_advisor_fixes.sql](../supabase/migrations/20260929000100_advisor_fixes.sql)
  3. [20261129000000_persistent_reminders_and_focus.sql](../supabase/migrations/20261129000000_persistent_reminders_and_focus.sql)
  4. [20261130000000_enable_nag_cron.sql](../supabase/migrations/20261130000000_enable_nag_cron.sql) (enables `pg_cron` and `pg_net`, stores the Vault cron secret, adds `verify_cron_secret`, and schedules the 1-minute job `todoer-send-nag-notifications`).
- **Edge Functions:** `send-nag-notifications` and `nag-action` are active.
- **Cron auth:** The 1-minute `pg_cron` job authenticates with the Supabase Vault secret automatically. You do not need to set `CRON_SHARED_SECRET` or `NAG_ACTION_SECRET` manually.

---

## Remaining Manual Setup: Apple Push Notifications (`APNs`)

### 1. Create an Apple `APNs` `.p8` key

1. Open [Apple Developer Keys](https://developer.apple.com/account/resources/authkeys/list).
2. Select **+** to create a key.
3. Name it `Todoer APNs`, check **Apple Push Notifications service (APNs)**, click **Continue**, then **Register**.
4. Click **Download** to save the `.p8` file (Apple lets you download it only once).
5. Note two values from the page:
   - **Key ID**: 10-character code shown next to the key.
   - **Team ID**: 10-character code in the top-right corner of Apple Developer Portal (same as your `IOS_TEAM_ID` GitHub secret).

### 2. Enable Push Capabilities on `com.todoer.app`

1. Open [Apple Developer Identifiers](https://developer.apple.com/account/resources/identifiers/list) and open `com.todoer.app`.
2. Check **Push Notifications** and **Time Sensitive Notifications**, then click **Save**.
3. Open [Apple Developer Profiles](https://developer.apple.com/account/resources/profiles/list) and edit your App Store provisioning profile for `com.todoer.app` so Apple regenerates it with the new capabilities.
4. Download the updated `.mobileprovision` file, base64-encode it, and replace the `IOS_PROVISION_PROFILE_BASE64` secret in GitHub repository settings.
5. Also confirm the GitHub secrets `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` match `fqefscjhvbijiahelryv`.

When the iOS workflow runs, [build-ios.yml](../.github/workflows/build-ios.yml) patches `AppDelegate.swift` for APNs registration and reads `aps-environment` from the provisioning profile automatically.

### 3. Add the 3 Apple Secrets in Supabase

Open **Supabase Dashboard > Edge Functions > Secrets** for project `fqefscjhvbijiahelryv` and add:

| Secret name | Value |
| --- | --- |
| `APNS_KEY_ID` | Your 10-character Apple Key ID |
| `APNS_TEAM_ID` | Your 10-character Apple Team ID |
| `APNS_PRIVATE_KEY` | Full contents of your `.p8` file, including the `BEGIN PRIVATE KEY` and `END PRIVATE KEY` lines |

Optional defaults already handled by the Edge Function:
- `APNS_BUNDLE_ID` defaults to `com.todoer.app`.
- `APNS_USE_SANDBOX` defaults to `"false"` (correct for TestFlight and App Store builds; set `"true"` only for Xcode debug builds).

---

## Optional: Desktop Web Push (Closed Browser Tab)

Generate VAPID keys once:

```bash
npx web-push generate-vapid-keys
```

Then add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`mailto:you@example.com`) to Supabase Edge Function Secrets, and add `NEXT_PUBLIC_VAPID_PUBLIC_KEY` to Vercel environment variables.

---

## Verification Queries

Run in Supabase SQL Editor to check recent 1-minute cron runs and HTTP responses:

```sql
SELECT status_code, content, error_msg, created
FROM net._http_response
ORDER BY created DESC
LIMIT 10;
```
